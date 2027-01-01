import { test } from "node:test";
import assert from "node:assert/strict";
import { createPhysics, fling, scatter } from "../app/physics.ts";

function rock(id, px, py, r = 30) {
  return {
    id,
    px,
    py,
    r,
    vx: 0,
    vy: 0,
    linked: id < 8,
    small: id >= 17,
    warm: !!(id % 2),
    pz: 0,
    heat: 0,
    spin: 0,
    cooldown: 0,
    contact: 0,
  };
}
test("throwing a single rock transfers momentum and spin without moving its neighbours", () => {
  const a = rock(0, 150, 200),
    b = rock(1, 720, 200);
  fling(a, -2400, 1200, 800);
  assert.ok(a.spin < 0 && a.vx < 0 && a.vy > 0);
  assert.ok(Math.hypot(a.vx, a.vy) <= 800 * 3.25 + 1e-6);
  assert.equal(b.spin, 0);
  assert.equal(b.vx, 0);
  const sim = createPhysics([a, b], () => {});
  const initial = Math.abs(a.spin);
  sim.step(1 / 60, 900, 600, 5, null, 450, 300, 0);
  assert.ok(Math.abs(a.spin) < initial);
  assert.ok(a.px < 150);
});
test("impact light originates at contact, expands on both faces then fades", () => {
  const a = rock(0, 350, 310),
    b = rock(1, 409, 310);
  a.vx = 180;
  b.vx = -180;
  const hits = [];
  const sim = createPhysics([a, b], (...h) => hits.push(h));
  sim.step(1 / 60, 800, 620, 5, null, 400, 310, 0);
  assert.equal(hits.length, 1);
  assert.ok(hits[0][0] > 350 && hits[0][0] < 409);
  assert.ok(a.heat > 0.5 && b.heat > 0.5);
  assert.ok(a.vx < 0 && b.vx > 0);
  const heat = a.heat;
  sim.step(1 / 60, 800, 620, 5, null, 400, 310, 0);
  assert.ok(a.heat < heat);
});
test("the automatic burst needs six recent contacts near the centre", () => {
  const bodies = Array.from({ length: 8 }, (_, i) => rock(i, 390 + i * 4, 280));
  const sim = createPhysics(bodies, () => {});
  assert.equal(sim.clustered(800, 600), false);
  for (let i = 0; i < 5; i++) bodies[i].contact = 1;
  assert.equal(sim.clustered(800, 600), false);
  bodies[5].contact = 1;
  bodies[5].px = 50;
  assert.equal(sim.clustered(800, 600), false);
  bodies[5].px = 400;
  assert.equal(sim.clustered(800, 600), true);
  scatter(bodies, 400, 300, 600, 1, () => 0.5);
  assert.equal(sim.clustered(800, 600), false);
  for (const b of bodies) {
    assert.ok((b.px - 400) * b.vx + (b.py - 300) * b.vy > 0);
    assert.ok(Math.hypot(b.vx, b.vy) > 1000);
  }
});
for (const [w, h, hz] of [
  [1363, 936, 60],
  [390, 820, 30],
  [320, 568, 60],
  [1920, 1080, 30],
]) {
  test(`repeated convergence and separation at ${w} × ${h} and ${hz} Hz`, () => {
    let seed = 83;
    const random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const unit = Math.min(w, h);
    const bodies = Array.from({ length: 185 }, (_, id) => {
      const a = (id * Math.PI) / 4;
      return {
        ...rock(
          id,
          w * (id < 8 ? 0.5 + Math.sin(a) * 0.28 : random()),
          h * (id < 8 ? 0.5 + Math.cos(a) * 0.31 : random()),
          id < 8
            ? Math.max(22, unit * 0.049)
            : unit * (id < 17 ? 0.038 : 0.003 + random() * 0.012),
        ),
        stray: id === 8 || id === 10 || (id >= 17 && id % 6 === 0),
        pz: random() * 0.52 - 0.2,
      };
    });
    let hits = 0,
      age = 5,
      bursts = 0;
    const sim = createPhysics(bodies, () => hits++);
    for (let tick = 0; tick < 235 * hz; tick++) {
      age += 1 / hz;
      if (sim.step(1 / hz, w, h, age, null, w / 2, h / 2, 0)) {
        assert.ok(age > 30);
        scatter(bodies, w / 2, h / 2, unit, 1, random);
        age = 0;
        bursts++;
      }
      for (const b of bodies) {
        assert.ok(b.px > 0 && b.px < w && b.py > 0 && b.py < h);
      }
    }
    assert.ok(bursts >= 2);
    assert.ok(hits > bursts);
  });
}
test("slow contacts bond and flicker until a drag separates them", () => {
  const a = rock(0, 375, 300),
    b = rock(1, 430, 300);
  const hits = [];
  const sim = createPhysics([a, b], (...h) => hits.push(h));
  for (let i = 0; i < 3 * 60; i++)
    sim.step(1 / 60, 800, 600, 4 + i / 60, null, 0, 0, 0);
  assert.ok(Math.hypot(a.px - b.px, a.py - b.py) < 42);
  assert.ok(hits.length >= 2);
  b.px = 600;
  sim.step(1 / 60, 800, 600, 8, b, 0, 0, 0);
  assert.equal(b.px, 600);
  assert.ok(a.px < 400);
});
test("held gravity takes about five seconds to halve distance and never kicks on release", () => {
  const b = rock(1, 260, 500);
  const sim = createPhysics([b], () => {});
  let pull = 0,
    elapsed = 0;
  while (b.px < 380 && elapsed < 12) {
    pull += (1 - pull) * (1 - Math.exp(-9 / 60)) * 0.27;
    assert.equal(
      sim.step(1 / 60, 1000, 1000, 5 + elapsed, null, 500, 500, pull),
      false,
    );
    elapsed += 1 / 60;
  }
  assert.ok(elapsed > 4.13 && elapsed < 6.2);
  const incoming = b.vx;
  assert.equal(sim.step(1 / 60, 1000, 1000, 11, null, 500, 500, 0), false);
  assert.ok(b.vx > 0 && b.vx <= incoming);
});
test("gravity-free strays ignore both pulls but still fly on an automatic burst", () => {
  const b = { ...rock(18, 260, 250, 5), stray: true };
  const sim = createPhysics([b], () => {});
  for (let i = 0; i < 300; i++)
    sim.step(1 / 60, 900, 600, 5 + i / 60, null, 800, 300, i < 150 ? 1 : 0);
  assert.deepEqual([b.px, b.py], [260, 250]);
  scatter([b], 450, 300, 600, 1, () => 0.5);
  assert.ok(b.vx < 0 && b.vy < 0);
});
test("the blast travels to the outside on both long and short axes", () => {
  const a = rock(0, 940, 450),
    b = rock(1, 800, 350);
  const sim = createPhysics([a, b], () => {});
  scatter([a, b], 800, 450, 900, 1, () => 0.5);
  let right = 0,
    top = 450;
  for (let i = 1; i <= 60; i++) {
    sim.step(1 / 60, 1600, 900, i / 60, null, 0, 0, 0);
    right = Math.max(right, a.px);
    top = Math.min(top, b.py);
  }
  assert.ok(right > 1500 && top < 130);
});

test("holding and releasing at the centre cannot trigger a manual burst", () => {
  const all = Array.from({ length: 8 }, (_, i) =>
    rock(
      i,
      400 + 48 * Math.cos((i * Math.PI) / 4),
      300 + 48 * Math.sin((i * Math.PI) / 4),
    ),
  );
  const sim = createPhysics(all, () => {});
  for (let i = 0; i < 60 * 10; i++) {
    const pulling = i < 60 * 8;
    assert.equal(
      sim.step(1 / 60, 800, 600, 5 + i / 60, null, 400, 300, pulling ? 1 : 0),
      false,
    );
  }
  assert.ok(sim.clustered(800, 600));
});

test("a nearer rock gains more inward speed and accelerates on approach", () => {
  const run = (distance) => {
    const b = rock(0, 500 - distance, 500, 16);
    const sim = createPhysics([b], () => {});
    const speeds = [];
    for (let tick = 1; tick <= 16 * 60; tick++) {
      sim.step(1/60, 1000, 1000, 5 + tick/60, null, 500, 500, 0);
      if (tick % 240 === 0) speeds.push(b.vx);
    }
    return speeds;
  };
  const near = run(140), far = run(410);
  assert.ok(near[0] > far[0] * 1.5);
  assert.ok(far.every((v, i) => v > 0 && (i === 0 || v > far[i - 1])));
});

test("the cursor accelerates nearby rocks more than distant ones and stays finite at contact", () => {
  function speed(distance, local) {
    const b = rock(1, 500, 500);
    createPhysics([b], () => {}).step(1/60, 1000, 1000, 5, null, 500 + distance, 500, 1, local);
    return b.vx;
  }
  for (const local of [true, false]) {
    assert.equal(speed(0, local), 0);
    assert.ok(speed(115, local) > speed(350, local) * 1.5);
    assert.ok(speed(350, local) > 0);
  }
  assert.equal(speed(490, true), 0);
});
