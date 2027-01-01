import marks from "./logos.json";
import { links } from "./data";
import type { Painter } from "./mesh";

function texture(w: number, h: number) {
  const canvas =
    typeof OffscreenCanvas === "function"
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement("canvas"), {
          width: w,
          height: h,
        });
  return { canvas, brush: canvas.getContext("2d") as Painter };
}

// A separable Gaussian is applied once to the far field. The live rocks,
// marks, filaments and impact sparks never go through this filter.
export function backdrop() {
  const w = 400,
    h = 300,
    { canvas, brush } = texture(w, h);
  let seed = 1221;
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const density = new Float32Array(w * h);
  for (let i = 0; i < 680; i++) {
    const x = rand() * w,
      y = rand() * h;
    const radius = i < 49 ? 9 + rand() * 45 : rand() * 2.25;
    const opacity = i < 49 ? rand() * 0.22 : rand() * 1.5;
    for (
      let j = Math.max(0, Math.floor(y - radius));
      j < Math.min(h, y + radius);
      j++
    )
      for (
        let k = Math.max(0, Math.floor(x - radius));
        k < Math.min(w, x + radius);
        k++
      ) {
        const dist = ((j - y) ** 2 + (k - x) ** 2) / (radius * radius);
        if (dist < 1) density[j * w + k] += opacity * (1 - dist);
      }
  }
  const sigma = 2.7,
    reach = Math.ceil(3 * sigma);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - reach) / sigma) ** 2),
  );
  const sum = weights.reduce((s, v) => s + v);
  const temp = new Float32Array(w * h);
  for (const axis of [0, 1]) {
    const src = axis ? temp : density,
      dst = axis ? density : temp;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let n = -reach; n <= reach; n++) {
          const i = axis ? y + n : x + n;
          if (i >= 0 && i < (axis ? h : w))
            v += src[axis ? i * w + x : y * w + i] * weights[n + reach];
        }
        dst[y * w + x] = v / sum;
      }
  }
  const pixels = brush.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const x = (i % w) / w - 0.5,
      y = Math.floor(i / w) / h - 0.5;
    const haze =
      Math.exp(-6 * x * x - 4.8 * y * y) * (0.82 + 1.48 * density[i]);
    const warm = Math.exp(-11 * (x - 0.19) ** 2 - 7 * (y - 0.12) ** 2);
    const j = i * 4;
    pixels.data[j] = 2 + (15 + warm * 19) * haze;
    pixels.data[j + 1] = 3 + (25 + warm * 3) * haze;
    pixels.data[j + 2] = 4 + (31 - warm * 13) * haze;
    pixels.data[j + 3] = 255;
  }
  brush.putImageData(pixels, 0, 0);
  return canvas;
}

function glowMap(warm: boolean) {
  const { canvas, brush } = texture(160, 160);
  const gradient = brush.createRadialGradient(80, 80, 0, 80, 80, 80);
  const color = warm ? "255,142,47" : "60,155,255";
  gradient.addColorStop(0, warm ? "#ffedbf" : "#cbf5ff");
  gradient.addColorStop(0.18, "rgba(" + color + ",.82)");
  gradient.addColorStop(0.36, "rgba(" + color + ",.40)");
  gradient.addColorStop(0.62, "rgba(" + color + ",.095)");
  gradient.addColorStop(1, "rgba(" + color + ",0)");
  brush.fillStyle = gradient;
  brush.fillRect(0, 0, 160, 160);
  return canvas;
}

// Render each mark only once at 3x. The cached sheet stays in the same
// compositing pass as the faces while the accessible links stay in the DOM.
export function makeMarks(g: Painter) {
  const { canvas, brush } = texture(96 * links.length, 96);
  links.forEach((link, i) => {
    const shape = new Path2D(marks[link.icon]);
    brush.setTransform(3, 0, 0, 3, i * 96 + 12, 12);
    brush.fillStyle = "#e1e4e5";
    brush.shadowColor = "rgba(255,255,255,0.27)";
    brush.shadowBlur = 9;
    brush.fill(shape);
  });
  return (id: number, x: number, y: number, r: number) => {
    const size = (Math.max(13, Math.min(23, r * 0.407)) * 4) / 3;
    g.drawImage(
      canvas,
      id * 96,
      0,
      96,
      96,
      x - size / 2,
      y - size / 2,
      size,
      size,
    );
  };
}
// Keep labels legible during motion without laying out a moving HTML subtree.
export function makeLabels(g: Painter) {
  const { canvas, brush } = texture(368, 116);
  let last = -1;
  function prepare(id: number) {
    const info = links[id];
    brush.setTransform(2, 0, 0, 2, 0, 0);
    brush.clearRect(0, 0, 184, 58);
    brush.shadowColor = "#000";
    brush.shadowBlur = 8;
    brush.font = "bold 15px monospace";
    brush.fillStyle = "#f5fbff";
    brush.fillText(info.name.toUpperCase(), 49, 21);
    brush.font = "13px monospace";
    brush.fillStyle = "#b4c5d4";
    brush.fillText("// " + info.type.toUpperCase(), 26, 41);
    brush.save();
    brush.translate(4, 29);
    brush.scale(0.72, 0.72);
    brush.fill(new Path2D(marks[info.icon]));
    brush.restore();
    last = id;
  }
  return (id: number, x: number, y: number, r: number, w: number) => {
    if (last !== id) prepare(id);
    const below = y < r + 119;
    const dir = below ? 1 : -1;
    const edge = y + dir * (r + 24);
    const left = Math.max(5, Math.min(w - 181, x - 49));
    g.strokeStyle = "#d6ecff90";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y + dir * Math.max(14, r * 0.63));
    g.lineTo(x, edge);
    g.stroke();
    g.drawImage(
      canvas,
      Math.round(left),
      Math.round(edge - (below ? 0 : 58)),
      184,
      58,
    );
  };
}
export function lighting(g: Painter) {
  const blue = glowMap(false),
    amber = glowMap(true);
  function aura(
    x: number,
    y: number,
    rad: number,
    warm: boolean,
    opacity: number,
  ) {
    g.globalAlpha = Math.min(1, opacity);
    g.drawImage(warm ? amber : blue, x - rad, y - rad, rad * 2, rad * 2);
  }
  // Pool a small, bounded number of short contact flares. No per-frame allocations.
  const sparks = Array.from({ length: 24 }, () => ({
    x: 0,
    y: 0,
    energy: 0,
    warm: false,
    age: 1,
    motes: Array.from({ length: 7 }, () => ({
      dx: 0, dy: 0, radius: 0, lifetime: 0,
    })),
  }));
  let cursor = 0;
  function hit(x: number, y: number, warm: boolean, energy: number) {
    const s = sparks[cursor++ % sparks.length];
    s.x = x;
    s.y = y;
    s.energy = energy;
    s.warm = warm;
    s.age = 0;
    if (energy < 0.32) return;
    // Independent, short-lived embers. Vary their speeds and direction at
    // impact so a collision never draws a regular starburst or a line.
    for (const mote of s.motes) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = 0.27 + Math.random() * 0.71;
      mote.dx = Math.cos(angle) * velocity;
      mote.dy = Math.sin(angle) * velocity;
      mote.radius = 0.55 + Math.random() * 0.92;
      mote.lifetime = 0.13 + Math.random() * 0.27;
    }
  }
  function flashes(dt: number, unit: number) {
    g.globalCompositeOperation = "lighter";
    for (const s of sparks) {
      if (s.age > 0.43) continue;
      s.age += dt;
      const fade = Math.exp(-s.age * 9),
        distance = (1 - fade) * Math.min(unit * 0.095, 92) * s.energy;
      const radius = Math.max(28, unit * 0.093) * s.energy;
      aura(s.x, s.y, radius * (1.1 + fade), s.warm, fade * 1.9 * s.energy);
      aura(s.x, s.y, Math.max(3.8, radius * 0.27), s.warm, fade * 3.2);
      g.globalAlpha = Math.min(1, fade * 3.7);
      g.fillStyle = s.warm ? "#fff6db" : "#edfaff";
      g.beginPath();
      g.arc(
        s.x,
        s.y,
        Math.max(0.7, 4 * s.energy) * Math.sqrt(fade),
        0,
        Math.PI * 2,
      );
      g.fill();
      if (s.energy < 0.32) continue;
      const count = 2 + Math.floor(s.energy * 5);
      for (let j = 0; j < count; j++) {
        const mote = s.motes[j];
        const remaining = 1 - s.age / mote.lifetime;
        if (remaining <= 0) continue;
        const x = s.x + mote.dx * distance, y = s.y + mote.dy * distance;
        const size = mote.radius * (0.52 + remaining * 0.64);
        aura(x, y, size * 4.2, s.warm, remaining * 0.61);
        g.globalAlpha = remaining * remaining;
        g.beginPath();
        g.arc(x, y, size, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }
  return {
    aura,
    hit,
    flashes,
    clear: () => {
      for (const s of sparks) s.age = 1;
    },
  };
}
