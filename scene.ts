import { clamp, createPhysics, contain, fling, scatter } from "./physics";
import { backdrop, lighting, makeMarks, makeLabels } from "./lighting";
import { makeRenderer, stone, type Painter } from "./mesh";
// x, y, apparent radius, depth, warm material
const wide = [
  [0.265, 0.34, 0.054, 0.17, 0],
  [0.45, 0.209, 0.055, 0.11, 1],
  [0.646, 0.287, 0.052, 0.06, 0],
  [0.758, 0.514, 0.058, 0.14, 1],
  [0.597, 0.736, 0.053, 0.09, 0],
  [0.415, 0.785, 0.047, 0.16, 0],
  [0.294, 0.646, 0.051, 0.11, 1],
  [0.556, 0.375, 0.043, 0.06, 1],
];
const tall = [
  [0.225, 0.276, 0.081, 0.18, 0],
  [0.56, 0.185, 0.077, 0.14, 1],
  [0.796, 0.334, 0.075, 0.06, 0],
  [0.812, 0.646, 0.081, 0.16, 1],
  [0.576, 0.802, 0.076, 0.092, 0],
  [0.25, 0.742, 0.073, 0.13, 0],
  [0.17, 0.605, 0.071, 0.105, 1],
  [0.467, 0.401, 0.064, 0.075, 1],
];
const foreground = [
  [0.852, 0.812, 0.081, 0.49, 1],
  [0.29, 0.922, 0.061, 0.43, 0],
  [0.64, 0.09, 0.042, 0.39, 0],
  [0.193, 0.823, 0.043, 0.43, 0],
  [0.371, 0.299, 0.026, 0.04, 0],
  [0.465, 0.58, 0.024, -0.024, 0],
  [0.617, 0.408, 0.018, 0.04, 0],
  [0.183, 0.48, 0.014, 0.08, 0],
  [0.605, 0.64, 0.017, 0.04, 0],
];
const MIN_ZOOM = 0.9;
const MAX_ZOOM = 1.48;
const tau = Math.PI * 2;
// An HTML canvas can only be transferred once, including across React effect restarts.
const surfaces = new WeakMap<HTMLCanvasElement, OffscreenCanvas>();
function surface(canvas: HTMLCanvasElement) {
  const existing = surfaces.get(canvas);
  if (existing) return existing;
  if (typeof canvas.transferControlToOffscreen === "function") {
    try {
      const target = canvas.transferControlToOffscreen();
      surfaces.set(canvas, target);
      return target;
    } catch {
      /* Already initialized as a regular 2D canvas. */
    }
  }
  return canvas;
}
export function animateRoom(
  el: HTMLElement,
  sound: (pulling: boolean, power: number) => void,
  onEnter: () => void,
  chime: () => void,
) {
  const cv = surface(el.querySelector("canvas")!),
    g = cv.getContext("2d", { alpha: false }) as Painter;
  const sky = backdrop(),
    lights = lighting(g),
    drawMark = makeMarks(g),
    drawLabel = makeLabels(g);
  let seed = 93821;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  let entered = false,
    touch = false,
    focused: HTMLAnchorElement | null = null;
  const anchors = Array.from(el.querySelectorAll("a"));
  const links = Array.from({ length: 185 }, (_, id) => {
    const a = anchors[id];
    const other = foreground[id - anchors.length];
    const small = id >= anchors.length + foreground.length;
    const pose = other || [
      random() * 0.96 + 0.02,
      random() * 0.96 + 0.02,
      id < 95 ? 0.003 + random() ** 3 * 0.016 : 0.0024 + random() ** 2 * 0.007,
      random() * 0.48 - 0.32,
      random() < 0.67 ? 1 : 0,
    ];
    const rate = () => (random() > 0.5 ? 1 : -1) * (0.13 + random() * 0.33);
    return {
      id,
      a,
      pose,
      linked: !!a,
      // Three marked rocks catch a small reflection. Most faces stay unlit.
      mineral: !!a ? [1, 2, 6].includes(id) : id % 7 === 1 || id % 13 === 3,
      stray: id === 8 || id === 10 || (small && id % 6 === 0),
      spin: 0,
      heat: 0,
      contact: 0,
      cooldown: 0,
      small,
      mesh: stone(random, small ? 1 : 3),
      rx: random() * tau,
      ry: random() * tau,
      rz: random() * tau,
      sx: rate(),
      sy: rate(),
      sz: rate(),
      x: 0,
      y: 0,
      z: 0,
      warm: false,
      size: 1,
      scale: 1,
      px: 0,
      py: 0,
      pz: 0,
      r: 0,
      viewX: 0,
      viewY: 0,
      vx: 0,
      vy: 0,
      initialized: false,
      shaded: false,
      hit: 0,
      visible: false,
    };
  });
  type Rock = (typeof links)[number];
  let picked: Rock | null = null,
    offsetX = 0,
    offsetY = 0,
    lastMove = 0,
    throwX = 0,
    throwY = 0;
  const sim = createPhysics(links, (x, y, warm, energy) => {
    if (!reduced.matches) lights.hit(x, y, warm, energy);
  });
  const renderer = makeRenderer(
    links.map((l) => (l.a ? 112 : l.id >= 95 ? 12 : l.small ? 20 : 56)),
  );
  // Membership is seeded and immutable. Only projected distance and visibility
  // need checking as the stones move.
  const threads = links.flatMap((a, i) =>
    links.slice(i + 1).flatMap((b) => {
      const key = a.id * 831 + b.id * 31;
      const main = !!a.a && !!b.a;
      return main || (b.id < 95 ? key % 19 <= 1 : key % 71 === 0)
        ? [{ a, b, main, key }]
        : [];
    }),
  );
  let tick = 0;
  // Most dust floats freely at different depths. Finer grains follow a
  // nearby stone's motion with a short lag and a slowly changing offset.
  const particles = Array.from({ length: 880 }, (_, i) => ({
    side: random() * 1.16 - 0.58,
    top: random() * 1.16 - 0.58,
    z: random() * 0.95 - 0.52,
    phase: random() * tau,
    rate: 0.12 + random() * 0.38,
    alpha: 0.15 + random() ** 3 * 0.61,
    r: 0.81 + random() ** 4 * 1.05,
    host: i < 340 ? links[i % links.length] : null,
    px: 0,
    py: 0,
  }));
  const rays = Array.from({ length: 160 }, () => {
    const a = random() * tau;
    return {
      dx: Math.cos(a),
      dy: Math.sin(a),
      speed: 0.24 + random() * 1.11,
      delay: random() * 0.09,
      size: random() ** 3,
    };
  });
  let age = 5,
    power = 0,
    originX = 0,
    originY = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let width = 0,
    height = 0,
    dpr = 1,
    unit = 1,
    portrait = false,
    now = 0,
    frame = 0,
    alive = true,
    paused = false,
    prev = 0;
  let pull = 0,
    holding = false,
    timer = 0,
    goalX = 0,
    goalY = 0,
    flash = 0;
  let yaw = 0,
    pitch = 0,
    zoom = 1,
    targetZoom = 1,
    rot = 0,
    tilt = 0,
    driftX = 0,
    driftY = 0,
    mouseX = 0,
    mouseY = 0;
  let startX = 0,
    startY = 0,
    moved = false,
    multi = false,
    rotating = false,
    distance = 1,
    lastMid = [0, 0],
    ignore = false;
  let hover: HTMLAnchorElement | null = null;
  let lastPointer = -Infinity,
    pointerX = 0,
    pointerY = 0;
  const fingers = new Map<number, number[]>();
  const abort = new AbortController(),
    opts = { signal: abort.signal };
  let lastInput = performance.now();
  function noteInput() {
    lastInput = performance.now();
  }
  function wake() {
    if (alive && !frame && !document.hidden)
      frame = requestAnimationFrame(draw);
  }
  // Stay responsive during interaction. Quiet scenes need fewer updates,
  // and a hidden tab has no visual work at all.
  for (const event of [
    "pointermove",
    "pointerdown",
    "pointerup",
    "wheel",
    "focusin",
  ]) {
    el.addEventListener(event, noteInput, { ...opts, passive: true });
  }
  document.addEventListener(
    "visibilitychange",
    () => {
      cancelAnimationFrame(frame);
      frame = prev = 0;
      if (document.hidden) cancelGesture();
      if (!document.hidden) {
        noteInput();
        wake();
      }
    },
    opts,
  );
  function reset() {
    goalX = width / 2;
    goalY = height / 2;
    rot = tilt = yaw = pitch = driftX = driftY = mouseX = mouseY = 0;
    targetZoom = zoom = 1;
    age = 5;
    power = flash = pull = 0;
    cancelGesture();
    sim.reset();
    lights.clear();
    lastPointer = -Infinity;
    for (const p of particles) p.px = p.py = 0;
    for (const b of links) {
      b.vx = b.vy = b.heat = b.spin = b.cooldown = b.contact = 0;
      b.initialized = b.shaded = false;
      b.scale = 1;
    }
    wake();
  }
  // Put a ceiling on high-DPI fill rate without reducing text resolution.
  function setResolution(scale: number) {
    dpr = scale;
    cv.width = Math.ceil(width * scale);
    cv.height = Math.ceil(height * scale);
  }
  let sampleCount = 0,
    sampleDuration = 0,
    scaleStep = 0;
  function layout() {
    width = el.clientWidth;
    height = el.clientHeight;
    portrait = height > width * 1.12;
    sampleCount = sampleDuration = scaleStep = 0;
    setResolution(
      Math.min(
        devicePixelRatio,
        1.5,
        Math.sqrt(1600000 / Math.max(1, width * height)),
      ),
    );

    unit = portrait ? width : Math.min(height, width * 0.76);
    for (const l of links) {
      const [x, y, r, z, warm] = l.a ? (portrait ? tall : wide)[l.id] : l.pose;
      l.x = x;
      l.y = y;
      l.size = l.a ? clamp(r * unit, Math.min(22, unit * 0.09), 74) : r * unit;
      l.z = z;
      l.warm = !!warm;

      l.shaded = false;
    }
    reset();
  }
  function enter() {
    if (entered) return;
    entered = true;
    onEnter();
    wake();
  }
  function highlight(a: HTMLAnchorElement | null) {
    if (a === hover) return;

    hover = a;
    if (a && entered && !picked) chime();

    wake();
  }
  function grab(x: number, y: number, anchor: HTMLAnchorElement | null) {
    if (anchor) return links.find((b) => b.a === anchor) ?? null;
    let selected: Rock | null = null;
    for (const b of links) {
      if (!b.visible || b.a || b.r < 3) continue;
      if (
        (b.px - x) ** 2 + (b.py - y) ** 2 <
          Math.max(b.r * 1.08, touch ? 13 : 7) ** 2 &&
        (!selected || selected.pz < b.pz)
      )
        selected = b;
    }
    return selected;
  }
  function cancelGesture() {
    clearTimeout(timer);
    if (holding) sound(false, 0);
    if (picked) picked.vx = picked.vy = 0;
    picked = null;
    holding = multi = rotating = false;
    el.classList.remove("flinging");
    fingers.clear();
    highlight(null);
  }
  function explode(x: number, y: number, force: number) {
    if (reduced.matches) force *= 0.15;
    age = 0;
    power = flash = force;
    originX = x;
    originY = y;
    sound(false, force);
    scatter(links, x, y, Math.min(width, height), force, random);
    wake();
  }
  function pair() {
    const [[x, y], [u, v]] = Array.from(fingers.values());
    return [(x + u) * 0.5, (y + v) * 0.5, Math.hypot(x - u, y - v)];
  }
  el.addEventListener("contextmenu", (e) => e.preventDefault(), opts);
  el.addEventListener(
    "pointerdown",
    (e) => {
      touch = e.pointerType !== "mouse";
      if (e.button !== 0 && e.button !== 2) return;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      const a = (e.target as Element).closest("a");
      (a || el).setPointerCapture(e.pointerId);
      clearTimeout(timer);
      if (holding) sound(false, 0);
      holding = false;
      if (fingers.size > 1) {
        if (picked) picked.vx = picked.vy = 0;
        picked = null;
        el.classList.remove("flinging");
        multi = true;
        lastMid = pair();
        distance = lastMid[2];
        return;
      }
      startX = e.clientX;
      startY = e.clientY;
      rotating = e.button === 2;
      moved = multi = ignore = false;
      if (!entered || rotating) return;
      picked = grab(startX, startY, a);
      if (picked) {
        offsetX = picked.px - startX;
        offsetY = picked.py - startY;
        lastMove = e.timeStamp;
        throwX = throwY = 0;
        picked.vx = picked.vy = 0;
      } else if (!paused) {
        highlight(null);
        goalX = startX;
        goalY = startY;
        timer = window.setTimeout(() => {
          holding = ignore = true;
          sound(true, 0);
          wake();
        }, 255);
      }
    },
    opts,
  );
  el.addEventListener(
    "pointermove",
    (e) => {
      const x = e.clientX,
        y = e.clientY;
      if (e.pointerType === "mouse") lastPointer = performance.now();
      pointerX = x;
      pointerY = y;
      if (!fingers.has(e.pointerId)) {
        if (e.pointerType === "mouse" && !paused) {
          mouseX = x / width - 0.5;
          mouseY = y / height - 0.5;
        }
        if (e.pointerType === "mouse" && !fingers.size && entered)
          highlight((e.target as Element).closest("a"));
        return;
      }
      const [px, py] = fingers.get(e.pointerId)!;
      fingers.set(e.pointerId, [x, y]);
      if (Math.hypot(x - startX, y - startY) > 6) moved = ignore = true;
      if (multi && fingers.size > 1) {
        const p = pair();
        rot += (p[0] - lastMid[0]) * 0.005;
        tilt += (p[1] - lastMid[1]) * 0.005;
        targetZoom = clamp(
          (targetZoom * p[2]) / Math.max(1, distance),
          MIN_ZOOM,
          MAX_ZOOM,
        );
        distance = p[2];
        lastMid = p;
      } else if (!multi) {
        if (rotating) {
          rot += (x - px) * 0.005;
          tilt += (y - py) * 0.005;
        } else if (moved && entered) {
          if (picked) {
            el.classList.add("flinging");
            const elapsed = clamp(e.timeStamp - lastMove, 4, 100);
            const mix = 1 - Math.exp(-elapsed / 34);
            throwX += (((x - px) * 1000) / elapsed - throwX) * mix;
            throwY += (((y - py) * 1000) / elapsed - throwY) * mix;
            lastMove = e.timeStamp;
            picked.px = x + offsetX;
            picked.py = y + offsetY;
            contain(picked, width, height);
            picked.vx = clamp(throwX, -2 * unit, 2 * unit);
            picked.vy = clamp(throwY, -2 * unit, 2 * unit);
            picked.spin = clamp((throwX / unit) * 3, -6, 6);
          } else {
            goalX = clamp(x, 0, width);
            goalY = clamp(y, 0, height);
          }
          highlight(null);
        }
      }
      wake();
    },
    opts,
  );
  function release(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    clearTimeout(timer);
    ignore = multi || holding || moved || rotating;
    if (picked) {
      const speed =
        moved && e.type === "pointerup" && !paused
          ? Math.exp(-Math.max(0, e.timeStamp - lastMove - 35) / 52)
          : 0;
      fling(picked, throwX * speed, throwY * speed, unit);
      picked = null;
      el.classList.remove("flinging");
    }
    if (holding) sound(false, 0);
    holding = false;
    if (moved) highlight(null);
    moved = rotating = false;
    wake();
  }
  el.addEventListener("pointerup", release, opts);
  el.addEventListener("pointercancel", release, opts);
  window.addEventListener(
    "blur",
    () => {
      cancelGesture();
      wake();
    },
    opts,
  );
  el.addEventListener(
    "pointerleave",
    () => {
      lastPointer = -Infinity;
      if (!touch) highlight(null);
    },
    opts,
  );

  el.addEventListener(
    "click",
    (e) => {
      if (e.detail && ignore) {
        e.preventDefault();
        return;
      }
      if (!entered) {
        e.preventDefault();
        enter();
        return;
      }
      const a = (e.target as Element).closest("a");
      if (touch && a && a !== hover && e.detail) {
        e.preventDefault();
        highlight(a);
      }
      if (!a) highlight(null);
    },
    opts,
  );
  el.addEventListener(
    "focusin",
    (e) => {
      focused = (e.target as Element).closest("a:focus-visible");
      if (focused && focused !== hover) chime();
      wake();
    },
    opts,
  );
  el.addEventListener(
    "focusout",
    () => {
      focused = null;
      wake();
    },
    opts,
  );
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (Math.abs(e.deltaX) > 1 && !e.ctrlKey) {
        rot += e.deltaX * 0.003;
        tilt += e.deltaY * 0.003;
      } else
        targetZoom = clamp(
          targetZoom * Math.exp(-e.deltaY * 0.001),
          MIN_ZOOM,
          MAX_ZOOM,
        );
      wake();
    },
    { passive: false, ...opts },
  );
  function draw(ms: number) {
    frame = 0;
    const idle = ms - lastInput > 20000 && !holding && !fingers.size && age > 2;
    if (!paused && prev && ms - prev < (idle ? 31 : 10.7)) {
      wake();
      return;
    }
    // Adapt only to sustained missed frames, never to idle pacing, a single
    // long task or a return from the background. At most two steps per layout.
    if (!paused && !idle && prev && scaleStep < 2 && ms - prev < 150) {
      sampleCount++;
      sampleDuration += ms - prev;
      if (sampleCount >= 90) {
        if (sampleDuration / sampleCount > 24) {
          setResolution(dpr * 0.84);
          scaleStep++;
        }
        sampleCount = sampleDuration = 0;
      }
    }
    const dt = prev ? Math.min(0.05, (ms - prev) * 0.001 || 0.016) : 1 / 60;
    prev = ms;
    if (!paused) now += dt;
    const ease = 1 - Math.exp(-dt * 9);

    driftX += (mouseX - driftX) * ease * 0.55;
    driftY += (mouseY - driftY) * ease * 0.55;
    yaw += (rot - yaw) * ease;
    pitch += (tilt - pitch) * ease;
    const previousZoom = zoom;
    zoom += (targetZoom - zoom) * ease;
    pull += ((holding ? 1 : 0) - pull) * ease * (holding ? 0.27 : 0.55);
    age += dt;
    flash *= Math.exp(-dt * 7);
    const blast = age < 2 ? power * 6.5 * age * Math.exp(-age * 4.4) : 0;

    const shake = age < 0.45 ? power * 12 * Math.exp(-age * 10) : 0;
    // Keep the composited page still. Only the camera and the corresponding
    // hit targets recoil, so a burst never re-rasterizes the whole page.
    const recoilX = Math.sin(age * 110) * shake,
      recoilY = Math.cos(age * 85) * shake;
    g.setTransform(dpr, 0, 0, dpr, recoilX * dpr, recoilY * dpr);
    const w = width,
      h = height,
      M = Math.max(w, h),
      S = Math.min(w, h),
      cx = w * 0.5,
      cy = h * 0.5;
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw),
      ct = Math.cos(pitch),
      st = Math.sin(pitch);
    g.drawImage(sky, -14, -14, w + 28, h + 28);
    g.globalCompositeOperation = "lighter";
    if (age < 1.35) {
      g.save();
      g.translate(originX, originY);
      for (let k = 0; k < 2; k++) {
        const t = age - k * 0.082;
        if (t < 0) continue;
        g.beginPath();
        g.arc(0, 0, (1 - Math.exp(-3 * t)) * S * (0.58 + 0.23 * power), 0, tau);
        g.lineWidth = 1 + 4 * Math.exp(-t * 8);
        g.strokeStyle =
          "rgba(177,231,255," + 0.84 * power * Math.exp(-4 * t) + ")";
        g.stroke();
      }
      g.lineCap = "round";
      for (const r of rays) {
        const t = age - r.delay;
        if (t < 0) continue;
        const d =
          (1 - Math.exp(-3.2 * t)) * r.speed * S * (0.62 + 0.55 * power);
        const tail = d * (0.64 + Math.min(0.355, t * 0.61));
        g.globalAlpha = power * Math.exp(-t * 3.2);
        g.lineWidth = 0.5 + r.size * 2;
        g.strokeStyle = r.size > 0.67 ? "#ffd8a6" : "#bdefff";
        g.beginPath();
        g.moveTo(tail * r.dx, tail * r.dy);
        g.lineTo(d * r.dx, d * r.dy);
        g.stroke();
      }
      g.restore();
    }

    g.globalCompositeOperation = "source-over";
    let moving = false;
    for (const l of links) {
      const ph = l.id * 2.31 + now * (0.18 + (l.id % 5) * 0.024);
      const ax = (l.x - 0.5) * w * (1 - l.z),
        ay = (l.y - 0.5) * h * (1 - l.z);
      const az = l.z * M * 0.76 + Math.sin(ph) * unit * 0.025;
      const depthZ = az * cs - ax * sn;
      l.pz = (depthZ * ct + ay * st) / (M * 0.76);
      const factor = zoom / Math.max(0.5, 1 - l.pz);
      const u =
        (ax * cs + az * sn) * factor +
        Math.cos(ph) * unit * 0.019 +
        driftX * unit * 0.19 * l.pz;
      const v =
        (ay * ct - depthZ * st) * factor +
        Math.sin(ph * 1.14) * unit * 0.022 +
        driftY * unit * 0.19 * l.pz;
      const active = l.a && (hover === l.a || focused === l.a);
      const scale =
        (active ? 1.095 : 1) *
        clamp((1 - l.z) * factor, l.a ? 0.78 : 0.5, 1.42) *
        (1 + 0.1 * blast);
      l.scale += (scale - l.scale) * ease;
      if (Math.abs(l.scale - scale) > 0.002) moving = true;
      l.r = l.size * l.scale;
      if (!l.initialized) {
        l.px = cx + u;
        l.py = cy + v;
        l.initialized = true;
      } else if (l !== picked) {
        // Scale the current position about the centre, not the original layout.
        const ratio = zoom / previousZoom;
        l.px = cx + (l.px - cx - l.viewX) * ratio + u;
        l.py = cy + (l.py - cy - l.viewY) * ratio + v;
      }
      l.viewX = u;
      l.viewY = v;
      if (!entered || paused) contain(l, w, h);
    }
    if (entered && !paused) {
      if (picked && ms - lastMove > 65) picked.vx = picked.vy = 0;
      // A passing cursor gives nearby rocks a very soft tug. Let a parked
      // cursor fade out so a stationary mouse cannot prevent convergence.
      const passive =
        !fingers.size && !hover && ms - lastPointer < 1800
          ? 0.16 * clamp((1800 - (ms - lastPointer)) / 1300, 0, 1)
          : 0;
      const pointer = pull > 0.002;
      const burst = sim.step(
        dt,
        w,
        h,
        age,
        picked,
        pointer ? goalX : pointerX,
        pointer ? goalY : pointerY,
        pointer ? pull : passive,
        !pointer,
      );
      if (burst) explode(cx, cy, 1);
    }
    for (const l of links) {
      const x = l.px,
        y = l.py,
        half = l.r;
      if (l.a) {
        const hit = Math.max(44, Math.round(half * 2));
        if (l.hit !== hit) {
          l.a.style.width = l.a.style.height = hit + "px";
          l.hit = hit;
        }
        l.a.style.transform =
          "translate3d(" +
          (x + recoilX - hit / 2) +
          "px," +
          (y + recoilY - hit / 2) +
          "px,0)";
        if (
          !touch &&
          l.a === hover &&
          (x - pointerX) ** 2 + (y - pointerY) ** 2 > (hit * 0.55) ** 2
        )
          highlight(null);
      }

      l.visible =
        x > -2 * half && x < w + 2 * half && y > -2 * half && y < h + 2 * half;
      if (!paused || blast > 0.001) {
        const dtSpin = dt * ((paused ? 0 : 1) + blast * 6);
        l.rx += l.sx * dtSpin + l.spin * dt * 0.67;
        l.ry += l.sy * dtSpin - l.spin * dt * 0.81;
        l.rz += l.sz * dtSpin + l.spin * dt;
      }
    }
    g.fillStyle = "#f6faff";
    const trail = 1 - Math.exp(-dt * 8);
    for (const p of particles) {
      const q = p.phase + now * p.rate;
      const dx = Math.sin(q),
        dy = Math.cos(q * 0.77);
      const f = zoom * (1 + p.z * 0.55);
      let x, y;
      if (p.host) {
        const spread = (p.host.r * 2.8 + unit * 0.09) * f;
        if (!p.px || paused) {
          p.px = p.host.px;
          p.py = p.host.py;
        }
        p.px += (p.host.px - p.px) * trail;
        p.py += (p.host.py - p.py) * trail;
        x = p.px + (p.side + dx * 0.44) * spread;
        y = p.py + (p.top + dy * 0.44) * spread;
      } else {
        const u = p.side * w + dx * S * 0.039;
        const v = p.top * h + dy * S * 0.045;
        const z = p.z * M * 0.62;
        const k = f * (1 + blast * 2.5);
        x = cx + (u * cs + z * sn) * k + driftX * 39 * p.z;
        y = cy + (v * ct - (z * cs - u * sn) * st) * k + driftY * 39 * p.z;
      }
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const radius = Math.max(0.65, p.r * f);
      g.globalAlpha = Math.min(
        0.76,
        p.alpha * (0.68 + dx * 0.28 + flash) * (p.host ? 0.7 : 1),
      );
      g.fillRect(x, y, radius, radius);
    }
    if (pull > 0.005) {
      g.globalCompositeOperation = "lighter";
      lights.aura(goalX, goalY, 97 * pull, true, pull * 0.34);
      lights.aura(goalX, goalY, 23 * pull, true, pull * 0.8);
      g.globalCompositeOperation = "source-over";
    }
    g.globalAlpha = 1;
    // All marked nodes remain visible above the decorative field.
    // Nearby small fragments form faint, intermittent filaments. Main nodes
    // share secondary threads, with the hovered stone bringing its links forward.
    const objects = links.filter((l) => l.visible);
    g.lineWidth = 0.88;
    g.strokeStyle = "#d6edf6";
    const maxD = S * (portrait ? 0.34 : 0.275);
    for (const { a, b, key, main } of threads) {
      if (!a.visible || !b.visible) continue;
      // Fade any connecting thread into the surfaces before the impact.
      // The contact itself is drawn only with small sparks and a soft flash.
      const d2 = (a.px - b.px) ** 2 + (a.py - b.py) ** 2;
      const touching = (a.r + b.r) ** 2;
      if (d2 <= touching) continue;
      let opacity;
      if (main) {
        opacity = a.a === hover || b.a === hover ? 0.34 : 0.127;
      } else {
        if (Math.abs(a.pz - b.pz) > 0.44) continue;
        if (d2 > maxD * maxD) continue;
        // As the field collapses, avoid drawing hundreds of nearly invisible
        // edges on top of one another in the cluster.
        const density = Math.min(1, d2 / (S * S * 0.008));
        opacity = (0.045 + 0.115 * (1 - Math.sqrt(d2) / maxD)) * density;
      }
      const clearance = Math.min(1, (d2 - touching) / Math.max(1, touching));
      const alpha = opacity * clearance * (0.7 + 0.3 * Math.sin(key + now * 0.62));
      if (!main && alpha < 0.012) continue;
      g.globalAlpha = alpha;
      g.beginPath();
      g.moveTo(a.px, a.py);
      g.lineTo(b.px, b.py);
      g.stroke();
    }
    g.globalAlpha = 1;
    objects.sort((a, b) => Number(a.linked) - Number(b.linked) || a.pz - b.pz);
    // Update every position at display rate. Stagger the cost of relighting
    // slow-spinning surfaces, but keep interactions and the burst responsive.
    tick++;
    for (const l of objects) {
      const active =
        l === picked || (l.a && (hover === l.a || focused === l.a));
      const period = l.id >= 95 ? 10 : l.small ? 6 : l.a ? 2 : 3;
      const speed = Math.abs(l.spin);
      const rapid = l.a && (speed > 1.6 || l.heat > 0.5);
      // Fine detail is least visible on a fast-tumbling, illuminated face.
      // Spend that budget on keeping the angle and position current.
      const quality =
        l.a && !active ? Math.min(1.06, 0.73 + 0.33 / (1 + speed)) : 1.15;
      if (l.shaded && !active && !paused && !rapid && (tick + l.id) % period)
        continue;
      l.shaded = true;
      const intensity =
        (l.mineral ? (l.small ? 0.93 : 1.22) : 0) + l.heat * 0.76;
      const blur = l.a
        ? active
          ? 0.18
          : 0.49
        : Math.min(
            6,
            0.81 +
              Math.abs(l.pz) * 6 +
              Math.max(0, Math.abs(l.px - cx) / w - 0.23) * 7,
          );
      // The highlight is restricted to one patch on a subset of surfaces.
      const direction = l.id * 2.39 + Math.sin(l.ry) * 0.71;
      renderer.update(
        l.id,
        l.mesh,
        l.r,
        l.rx,
        l.ry,
        l.rz,
        Math.min(0.19, l.r / M),
        Math.cos(direction),
        Math.sin(direction),
        l.a ? -0.35 : -0.22,
        l.warm,
        blur,
        intensity,
        Math.min(1.32, dpr * quality),
      );
    }
    renderer.upload();
    for (const l of objects) {
      g.globalAlpha = l.a ? 1 : clamp(0.86 + Math.min(0, l.pz) * 1.1, 0.45, 1);
      renderer.draw(g, l.id, l.px, l.py, l.r, l.warm, lights.aura);
    }
    g.globalAlpha = 1;
    lights.flashes(dt, unit);
    for (let i = 0; i < anchors.length; i++) {
      const l = links[i];
      drawMark(i, l.px, l.py, l.r);
    }
    const label = focused || hover;
    if (label && !moved && !holding && !rotating) {
      const l = links[anchors.indexOf(label)];
      if (l) drawLabel(l.id, l.px, l.py, l.r, w);
    }
    if (
      age < 1.8 ||
      !paused ||
      moving ||
      holding ||
      pull > 0.001 ||
      flash > 0.001 ||
      Math.abs(yaw - rot) +
        Math.abs(pitch - tilt) +
        Math.abs(zoom - targetZoom) >
        0.001
    )
      wake();
  }
  window.addEventListener("resize", layout, opts);
  layout();
  el.dataset.ready = "true";
  return {
    pause(v: boolean) {
      paused = v;
      if (paused) {
        cancelGesture();
        pull = 0;
      }
      prev = 0;
      wake();
    },
    enter,
    reset,
    stop() {
      alive = false;
      delete el.dataset.ready;
      abort.abort();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      highlight(null);
    },
  };
}
