import { test } from "node:test";
import assert from "node:assert/strict";
import { project, stone, makeRenderer, allocateSurfaces } from "../app/mesh.ts";

for (const detail of [1, 3]) {
  test(`3D geometry and rotation at detail ${detail}`, () => {
    let seed = 3141;
    const mesh = stone(
      () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296,
      detail,
    );
    assert.equal(mesh.faces.length, 24 * 4 ** detail);
    assert.ok(mesh.faces.every((i) => i % 6 === 0 && i < mesh.data.length));
    const capture = (x, y, z) => {
      project(mesh, x, y, z, 140, 0.07);
      const p = mesh.screen;
      assert.ok(p.every(Number.isFinite));
      for (let i = 3; i < p.length; i += 6)
        assert.ok(Math.abs(1 - Math.hypot(p[i], p[i + 1], p[i + 2])) < 1e-5);
      return {
        xy: p.filter((_, i) => i % 6 < 2),
        z: p.filter((_, i) => i % 6 === 2),
        normals: p.filter((_, i) => i % 6 > 2),
      };
    };
    const base = capture(0, 0, 0);
    assert.ok(Math.min(...base.z) < -0.25 && Math.max(...base.z) > 0.25);
    for (const axis of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]) {
      const moved = capture(...axis);
      assert.notDeepEqual(moved.xy, base.xy);
      assert.notDeepEqual(moved.normals, base.normals);
      if (!axis[2]) assert.notDeepEqual(moved.z, base.z);
      else assert.deepEqual(moved.z, base.z);
    }
  });
}

test("all 185 surfaces fit with independent sampling borders", () => {
  const capacities = [
    ...Array(8).fill(112),
    ...Array(9).fill(56),
    ...Array(78).fill(20),
    ...Array(90).fill(12),
  ];
  const { cells, width, height } = allocateSurfaces(capacities);
  assert.ok(width * height * 4 < 1024 * 1024);
  const occupied = new Uint8Array(width * height);
  for (const [id, cell] of cells.entries()) {
    assert.equal(cell.limit + 2, capacities[id]);
    assert.ok(
      cell.x >= 1 &&
        cell.y >= 1 &&
        cell.x + cell.limit < width &&
        cell.y + cell.limit < height,
    );
    for (let y = cell.y - 1; y <= cell.y + cell.limit; y++) {
      for (let x = cell.x - 1; x <= cell.x + cell.limit; x++)
        assert.equal(occupied[y * width + x]++, 0);
    }
  }
});

test("batch once per dirty frame and preserve unmodified rocks", (t) => {
  let uploads = 0,
    snapshot;
  const initial = globalThis.OffscreenCanvas;
  t.after(() => {
    if (initial) globalThis.OffscreenCanvas = initial;
    else delete globalThis.OffscreenCanvas;
  });
  globalThis.OffscreenCanvas = class {
    getContext() {
      return {
        createImageData(w, h) {
          return { data: new Uint8ClampedArray(w * h * 4) };
        },
        putImageData(pixels) {
          uploads++;
          snapshot = pixels.data.slice();
        },
      };
    }
  };
  const render = makeRenderer([112, 112]);
  const mesh = stone(() => 0.42, 3);
  const paint = (i, r, angle) =>
    render.update(i, mesh, r, angle, 1, 2, 0.08, 1, 2, 3, false, 0.8, 1, 1.25);
  paint(0, 130, 0);
  paint(1, 130, 0.23);
  assert.equal(uploads, 0);
  render.upload();
  render.upload();
  assert.equal(uploads, 1);
  const first = snapshot;
  assert.ok(first.some((x) => x > 0));
  paint(0, 19, 0.9);
  render.upload();
  assert.equal(uploads, 2);
  assert.notDeepEqual(first, snapshot);
  for (let row = 0; row < 112; row++) {
    const i = (row * 448 + 112) * 4;
    assert.deepEqual(first.subarray(i, i + 448), snapshot.subarray(i, i + 448));
  }
});
