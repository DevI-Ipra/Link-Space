// One user-activated Web Audio graph with a continuous ambience loop,
// drifting radio static, filtered wind during attraction and a short burst effect.
export function createSound(
  report: (active: boolean, failed?: boolean) => void,
) {
  let ctx: AudioContext | undefined,
    master: GainNode,
    bed: GainNode,
    air: GainNode;
  let wind: BiquadFilterNode,
    clip: AudioBuffer | undefined,
    started = false;
  let enabled = false,
    muted = false,
    disposed = false;
  try {
    muted = localStorage.getItem("dev-mute") === "1";
  } catch {}
  const clean = new AbortController();
  let suspendTimer = 0;
  function level(node: GainNode, value: number, time = 0.05) {
    if (ctx) node.gain.setTargetAtTime(value, ctx.currentTime, time);
  }
  async function start() {
    if (enabled || disposed) return;
    clearTimeout(suspendTimer);
    try {
      if (!ctx) {
        ctx = new AudioContext();
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        bed = ctx.createGain();
        bed.gain.value = 0.65;
        bed.connect(master);
        air = ctx.createGain();
        air.gain.value = 0;
        air.connect(master);
        const length = ctx.sampleRate * 7;
        clip = ctx.createBuffer(1, length, ctx.sampleRate);
        const samples = clip.getChannelData(0);
        for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
        const hiss = ctx.createBufferSource();
        hiss.loop = true;
        hiss.buffer = clip;
        wind = ctx.createBiquadFilter();
        wind.type = "bandpass";
        wind.frequency.value = 90;
        wind.Q.value = 0.8;
        hiss.connect(wind).connect(air);

        // A separate branch keeps soft space static audible between gestures.
        // Reuse the noise buffer and modulate the filter at sub-audio speed
        // so the texture changes even after the noise loop repeats.
        const radio = ctx.createBiquadFilter();
        radio.type = "bandpass";
        radio.frequency.value = 810;
        radio.Q.value = 0.62;
        const radioLevel = ctx.createGain();
        radioLevel.gain.value = 0.062;
        hiss.connect(radio).connect(radioLevel).connect(master);

        const drift = ctx.createOscillator();
        drift.frequency.value = 0.043;
        const sweep = ctx.createGain();
        sweep.gain.value = 510;
        drift.connect(sweep).connect(radio.frequency);
        drift.start();

        const wash = ctx.createBiquadFilter();
        wash.type = "lowpass";
        wash.frequency.value = 155;
        wash.Q.value = -3;
        const washLevel = ctx.createGain();
        washLevel.gain.value = 0.18;
        hiss.connect(wash).connect(washLevel).connect(master);
        hiss.start();
      }
      enabled = true;
      await ctx.resume();
      if (disposed || !enabled) return;
      report(true);
      level(master, 0.86, 0.2);
      if (!started) {
        started = true;
        try {
          const data = await fetch("/atmosphere.mp3", { signal: clean.signal });
          if (!data.ok) throw new Error("Ambience unavailable");
          const buf = await ctx.decodeAudioData(await data.arrayBuffer());
          if (disposed) return;
          const source = ctx.createBufferSource();
          source.buffer = buf;
          source.loop = true;
          source.connect(bed);
          source.start();
        } catch {
          // Static and hover sounds work without the optional recorded layer.
          // Retry on the next explicit unmute.
          started = false;
        }
      }
    } catch {
      if (!disposed) {
        started = false;
        enabled = false;
        if (ctx) {
          level(master, 0);
          void ctx.suspend();
        }
        report(false, true);
      }
    }
  }
  function toggle() {
    muted = enabled;
    if (enabled) {
      enabled = false;
      level(master, 0, 0.025);
      level(air, 0, 0.01);
      level(bed, 0.65);
      // Allow the short fade to finish, then stop processing the loop and noise.
      suspendTimer = window.setTimeout(() => {
        if (!enabled && !disposed && ctx) void ctx.suspend();
      }, 160);
      report(false);
    } else void start();
    try {
      localStorage.setItem("dev-mute", muted ? "1" : "0");
    } catch {}
  }
  function unlock(e: Event) {
    if (
      muted ||
      enabled ||
      !(e.target instanceof Element) ||
      !e.target.closest(".scene")
    )
      return;
    void start();
  }
  document.addEventListener("pointerdown", unlock, { signal: clean.signal });
  document.addEventListener("keydown", unlock, { signal: clean.signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!ctx) return;
      if (document.hidden) void ctx.suspend();
      else if (enabled) void ctx.resume();
    },
    { signal: clean.signal },
  );
  function gravity(on: boolean, energy: number) {
    if (!ctx || !clip || !enabled) return;
    const t = ctx.currentTime;
    level(air, on ? 0.09 : 0, on ? 0.35 : 0.04);
    level(bed, on ? 0.32 : 0.65, 0.35);
    wind.frequency.cancelScheduledValues(t);
    wind.frequency.setValueAtTime(on ? 85 : wind.frequency.value, t);
    wind.frequency.exponentialRampToValueAtTime(
      on ? 460 : 85,
      t + (on ? 1.6 : 0.35),
    );
    if (on || !energy || !enabled) return;
    const amount = 0.35 + 0.65 * energy;
    const rumble = ctx.createOscillator(),
      amp = ctx.createGain();
    rumble.frequency.setValueAtTime(136, t);
    rumble.frequency.exponentialRampToValueAtTime(31, t + 0.45);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.31 * amount, t + 0.009);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    rumble.connect(amp).connect(master);
    rumble.start();
    rumble.stop(t + 1.3);
    const crack = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      volume = ctx.createGain();
    crack.buffer = clip;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(3400, t);
    filter.frequency.exponentialRampToValueAtTime(140, t + 0.42);
    volume.gain.setValueAtTime(0.42 * amount, t);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    crack.connect(filter).connect(volume).connect(master);
    crack.start();
    crack.stop(t + 2);
  }
  // A soft, short glass tick. Reuse the live audio graph, including mute
  // and visibility state. Only the leading edge of a hover can trigger it.
  let lastTick = -Infinity;
  function hover() {
    if (!enabled || !ctx || ctx.state !== "running" || document.hidden) return;
    const t = ctx.currentTime;
    if (t - lastTick < 0.14) return;
    lastTick = t;
    for (const hz of [680, 1680]) {
      const ping = ctx.createOscillator(),
        gain = ctx.createGain();
      ping.frequency.setValueAtTime(hz * 1.12, t);
      ping.frequency.exponentialRampToValueAtTime(hz, t + 0.064);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(hz === 680 ? 0.064 : 0.015, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        t + (hz === 680 ? 0.36 : 0.21),
      );
      ping.connect(gain).connect(master);
      ping.start(t);
      ping.stop(t + 0.39);
    }
  }
  return {
    hover,
    toggle,
    gravity,
    stop() {
      disposed = true;
      clearTimeout(suspendTimer);
      clean.abort();
      void ctx?.close();
    },
  };
}
