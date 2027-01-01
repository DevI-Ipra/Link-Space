import { test } from "node:test";
import assert from "node:assert/strict";
import { createSound } from "../app/audio.ts";

test("hover ticks respect mute, rapid re-entry, and tab visibility", async (t) => {
  const tones = [], modulations = [], filters = [], loops = [];
  let context;
  const param = () => ({
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const node = () => ({
    connect(target) {
      return target;
    },
    start() {},
    stop() {},
    frequency: param(),
    gain: param(),
    Q: {},
  });
  class Context {
    currentTime = 0;
    sampleRate = 8000;
    constructor() {
      context = this;
    }
    resume() {
      this.state = "running";
    }
    close() {
      this.state = "closed";
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(8) };
    }
    createBufferSource() {
      return {
        ...node(),
        start() { if (this.loop) loops.push(this); },
      };
    }
    createGain = node;
    createBiquadFilter() {
      const filter = node();
      filters.push(filter);
      return filter;
    }
    decodeAudioData() {
      return {};
    }
    createOscillator() {
      return {
        ...node(),
        start(at) {
          if (this.frequency.value < 1) modulations.push(this);
          else tones.push(at);
        },
      };
    }
  }
  const globals = {
    document: new EventTarget(),
    window: globalThis,
    AudioContext: Context,
    fetch: async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(1),
    }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = value;
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const audio = createSound(() => {});
  t.after(() => audio.stop());
  audio.hover();
  assert.equal(tones.length, 0);
  audio.toggle();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loops.length, 2, "static and the recorded bed start without holding");
  assert.ok(filters.some((f) => f.type === "bandpass" && f.frequency.value > 500));
  assert.equal(modulations.length, 1);
  audio.hover();
  audio.hover();
  assert.deepEqual(tones, [0, 0]);
  context.currentTime = 0.5;
  document.hidden = true;
  audio.hover();
  assert.equal(tones.length, 2);
  document.hidden = false;
  audio.hover();
  assert.equal(tones.length, 4);
  context.currentTime = 1;
  audio.gravity(true, 0);
  audio.gravity(false, 0);
  assert.equal(tones.length, 4);
  audio.toggle();
  audio.hover();
  assert.equal(tones.length, 4);
  audio.toggle();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loops.length, 2, "no new static or ambience loops on unmute");
  assert.equal(modulations.length, 1);
});
