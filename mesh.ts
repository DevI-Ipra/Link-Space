// A small software 3D renderer for environments with or without WebGL.
// Each fragment has its own indexed surface, vertex normals and motion.
// Screen coordinates use positive Y down, and positive Z toward the viewer.
type Vec = [number, number, number];
const normal = (x: number, y: number, z: number): Vec => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
export function stone(rand: () => number, detail: number) {
  const vertices: Vec[] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  let faces: Vec[] = [
    [0, 2, 4],
    [2, 1, 4],
    [1, 3, 4],
    [3, 0, 4],
    [2, 0, 5],
    [1, 2, 5],
    [3, 1, 5],
    [0, 3, 5],
  ];
  for (let n = 0; n < detail; n++) {
    const cache = new Map<number, number>();
    const midpoint = (a: number, b: number) => {
      const key = Math.min(a, b) * 4096 + Math.max(a, b),
        saved = cache.get(key);
      if (saved !== undefined) return saved;
      const [x, y, z] = vertices[a],
        [u, v, w] = vertices[b];
      vertices.push(normal(x + u, y + v, z + w));
      cache.set(key, vertices.length - 1);
      return vertices.length - 1;
    };
    const finer: Vec[] = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b),
        bc = midpoint(b, c),
        ca = midpoint(c, a);
      finer.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    faces = finer;
  }
  // Fracture a rounded block along irregular, slightly concave cuts.
  const planes = Array.from({ length: 14 }, () => ({
    n: normal(rand() - 0.5, rand() - 0.5, rand() - 0.5),
    d: 0.6 + rand() * 0.42,
    bowl: rand() * 0.27,
  }));
  const sx = 0.86 + rand() * 0.3,
    sy = 0.76 + rand() * 0.38,
    sz = 0.83 + rand() * 0.29,
    seed = rand() * 33;
  const normals: Vec[] = vertices.map(() => [0, 0, 0]);
  const points = vertices.map(([a, b, c]) => {
    const r =
      (1 +
        0.09 * Math.sin(a * 5 + seed) * Math.cos(c * 3 - b * 4 + seed) +
        0.055 * Math.cos(c * 5 + seed + b * 4)) /
      Math.pow(a ** 4 + b ** 4 + c ** 4, 0.25);
    let x = a * r,
      y = b * r,
      z = c * r;
    for (const {
      n: [u, v, w],
      d,
      bowl,
    } of planes) {
      const dot = x * u + y * v + z * w;
      const cut = Math.max(
        0,
        dot - d - bowl * (x * x + y * y + z * z - dot * dot),
      );
      x -= cut * u;
      y -= cut * v;
      z -= cut * w;
    }
    const noise = 0.98 + 0.044 * rand();
    return [x * noise * sx, y * noise * sy, z * noise * sz] as Vec;
  });
  for (const [a, b, c] of faces) {
    const [x, y, z] = points[a],
      v = points[b],
      w = points[c];
    const u = v[0] - x,
      k = v[1] - y,
      l = v[2] - z,
      i = w[0] - x,
      j = w[1] - y,
      m = w[2] - z;
    const [nx, ny, nz] = normal(k * m - l * j, l * i - u * m, u * j - k * i);
    for (const p of [a, b, c]) {
      normals[p][0] += nx;
      normals[p][1] += ny;
      normals[p][2] += nz;
    }
  }
  const data = new Float32Array(vertices.length * 6);
  for (let i = 0; i < points.length; i++) {
    data.set(points[i], i * 6);
    data.set(normal(...normals[i]), i * 6 + 3);
  }
  return {
    data,
    faces: new Uint16Array(faces.flat().map((x) => x * 6)),
    screen: new Float32Array(data.length),
  };
}
export type Mesh = ReturnType<typeof stone>;
export function project(
  mesh: Mesh,
  rx: number,
  ry: number,
  rz: number,
  size: number,
  depth: number,
) {
  const { data, screen } = mesh;
  const a = Math.cos(rx),
    b = Math.sin(rx),
    c = Math.cos(ry),
    d = Math.sin(ry),
    e = Math.cos(rz),
    f = Math.sin(rz);
  // Rz Ry Rx rotates the positions and normals together.
  const xx = c * e,
    xy = b * d * e - a * f,
    xz = a * d * e + b * f,
    yx = c * f,
    yy = b * d * f + a * e,
    yz = a * d * f - b * e,
    zx = -d,
    zy = c * b,
    zz = c * a;
  for (let i = 0; i < data.length; i += 3) {
    const x = data[i],
      y = data[i + 1],
      z = data[i + 2];
    const px = x * xx + y * xy + z * xz,
      py = x * yx + y * yy + z * yz,
      pz = x * zx + y * zy + z * zz;
    const vertex = i % 6 === 0,
      shift = vertex ? size * 0.5 : 0,
      scale = vertex ? (size * 0.322) / (1 - pz * depth) : 1;
    screen[i] = px * scale + shift;
    screen[i + 1] = py * scale + shift;
    screen[i + 2] = pz;
  }
}

// Pack the surfaces once, in size order. Each mesh owns a square with a
// one-pixel gutter so linear sampling never picks up its neighbour.
export type Painter =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;
export function allocateSurfaces(capacities: number[], width = 448) {
  let x = 0,
    y = 0,
    rowHeight = 0;
  const cells = capacities.map((capacity) => {
    if (x + capacity > width) {
      y += rowHeight;
      x = rowHeight = 0;
    }
    const cell = {
      x: x + 1,
      y: y + 1,
      limit: capacity - 2,
      size: 0,
      peak: 0,
      shineX: 0,
      shineY: 0,
    };
    x += capacity;
    rowHeight = Math.max(rowHeight, capacity);
    return cell;
  });
  return { cells, width, height: y + rowHeight };
}
export function makeRenderer(capacities: number[]) {
  const { cells, width, height } = allocateSurfaces(capacities);
  const sheet =
    typeof OffscreenCanvas === "function"
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement("canvas"), { width, height });
  const ctx = sheet.getContext("2d", { willReadFrequently: true }) as Painter;
  const pixels = ctx.createImageData(width, height);
  const buf = pixels.data;
  const rgba = new Uint32Array(buf.buffer);
  const zbuf = new Float32Array(Math.max(...capacities) ** 2);
  let dirty = false;
  function update(
    index: number,
    mesh: Mesh,
    r: number,
    rx: number,
    ry: number,
    rz: number,
    depth: number,
    lx: number,
    ly: number,
    lz: number,
    warm: boolean,
    blur: number,
    strength: number,
    quality: number,
  ) {
    const cell = cells[index];
    // A soft-focus rock has little high-frequency detail. Sample it at
    // a lower resolution and interpolate when compositing the scene.
    const size = Math.min(
      cell.limit,
      Math.max(8, Math.round((r * 3.1 * quality) / (1 + blur * 0.83))),
    );
    const offset = cell.y * width + cell.x;
    for (let row = -1; row <= size; row++) {
      const start = offset + row * width;
      rgba.fill(0, start - 1, start + size + 1);
    }
    dirty = true;
    zbuf.fill(-10, 0, size * size);
    project(mesh, rx, ry, rz, size, depth);
    const { screen: p, faces } = mesh;
    const [u, v, w] = normal(lx, ly, lz);
    const [hx, hy, hz] = normal(u, v, w + 1);
    const patchX = size * (0.5 + lx * 0.226);
    const patchY = size * (0.5 + ly * 0.226);
    const patchScale = 47 / (size * size);
    let peak = 0,
      shineX = 0,
      shineY = 0;
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2];
      const ax = p[a],
        ay = p[a + 1],
        bx = p[b],
        by = p[b + 1],
        cx = p[c],
        cy = p[c + 1];
      const ux = bx - ax,
        uy = by - ay,
        vx = cx - ax,
        vy = cy - ay;
      const det = ux * vy - uy * vx;
      if (det <= 0.0001) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
        x1 = Math.min(size - 1, Math.max(ax, bx, cx));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
        y1 = Math.min(size - 1, Math.max(ay, by, cy));
      const dz1 = p[b + 2] - p[a + 2],
        dz2 = p[c + 2] - p[a + 2];
      const fx = (uy * dz2 - vy * dz1) * 0.322 * size,
        fy = (vx * dz1 - ux * dz2) * 0.322 * size;
      const flat = 0.34 / Math.sqrt(fx * fx + fy * fy + det * det);
      const fnx = fx * flat,
        fny = fy * flat,
        fnz = det * flat;
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const s = ((px - ax) * vy - (py - ay) * vx) / det,
            t = ((py - ay) * ux - (px - ax) * uy) / det;
          if (s < -0.0001 || t < -0.0001 || s + t > 1.0001) continue;
          const z = p[a + 2] + s * dz1 + t * dz2,
            k = py * size + px;
          if (z < zbuf[k]) continue;
          zbuf[k] = z;
          const q = 1 - s - t;
          const nx = fnx + 0.66 * (p[a + 3] * q + p[b + 3] * s + p[c + 3] * t);
          const ny = fny + 0.66 * (p[a + 4] * q + p[b + 4] * s + p[c + 4] * t);
          const nz = fnz + 0.66 * (p[a + 5] * q + p[b + 5] * s + p[c + 5] * t);
          const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 0.000001);
          const diff = Math.max(0, (nx * u + ny * v + nz * w) * inv);
          const edge = 1 - Math.max(0, nz * inv);
          const grain = (((px * 73856093) ^ (py * 19349663)) & 255) / 255;
          // A matte, charcoal face for every fragment. Only mineral-bearing
          // patches do the additional work of calculating specular light.
          const base =
            3 + grain * 2.6 + 4 * edge * edge + diff * (5 + grain * 3);
          let val = 0;
          if (strength > 0) {
            const mask =
              1 - ((px - patchX) ** 2 + (py - patchY) ** 2) * patchScale;
            if (mask > 0) {
              const spec = Math.max(0, (nx * hx + ny * hy + nz * hz) * inv);
              const a2 = spec * spec,
                a4 = a2 * a2,
                a8 = a4 * a4,
                a16 = a8 * a8;
              val =
                mask *
                mask *
                strength *
                (16 + 110 * diff + a8 * 80 + a16 * a16 * (181 + 195 * grain)) *
                (0.58 + grain * 0.67);
              if (val > peak) {
                peak = val;
                shineX = px;
                shineY = py;
              }
            }
          }
          const j = (offset + py * width + px) * 4;
          buf[j] = base + val * (warm ? 1 : 0.62);
          buf[j + 1] = base * 1.13 + val * (warm ? 0.63 : 0.85);
          buf[j + 2] = base * 1.35 + val * (warm ? 0.31 : 1);
          buf[j + 3] = 255;
        }
      }
    }

    // Smooth subpixel edges in the tile, without a separate canvas filter
    // pass per object. Average four packed samples, two channels at a time.
    if (blur > 0 && size >= 12) {
      const mask = 0x00ff00ff;
      for (let row = 0; row < size; row++) {
        const end = offset + row * width + size;
        for (let i = end - size; i < end; i++) {
          const a = rgba[i],
            b = rgba[i + 1],
            c = rgba[i + width],
            d = rgba[i + width + 1];
          if (!(a | b | c | d)) continue;
          const rb = (a & mask) + (b & mask) + (c & mask) + (d & mask);
          const ga =
            ((a >>> 8) & mask) +
            ((b >>> 8) & mask) +
            ((c >>> 8) & mask) +
            ((d >>> 8) & mask);
          rgba[i] =
            (((rb + 0x20002) >>> 2) & mask) |
            ((((ga + 0x20002) >>> 2) & mask) << 8);
        }
      }
    }
    cell.size = size;
    cell.peak = peak;
    cell.shineX = shineX;
    cell.shineY = shineY;
  }
  function upload() {
    if (dirty) ctx.putImageData(pixels, 0, 0);
    dirty = false;
  }
  function draw(
    g: Painter,
    index: number,
    x: number,
    y: number,
    r: number,
    warm: boolean,
    shine: (
      x: number,
      y: number,
      r: number,
      warm: boolean,
      opacity: number,
    ) => void,
  ) {
    const cell = cells[index];
    const { size, peak, shineX, shineY } = cell;
    const span = r * 3.1;
    g.drawImage(
      sheet,
      cell.x,
      cell.y,
      size,
      size,
      x - span / 2,
      y - span / 2,
      span,
      span,
    );
    if (peak > 38 && r > 3) {
      const px = x + span * (shineX / size - 0.5),
        py = y + span * (shineY / size - 0.5);
      const opacity = g.globalAlpha;
      const brightness = Math.min(0.64, (peak - 38) / 405) * opacity;
      g.globalCompositeOperation = "lighter";
      shine(px, py, Math.max(6, r * 0.68), warm, brightness * 0.59);
      shine(px, py, Math.max(1.8, r * 0.18), warm, brightness);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = opacity;
    }
  }
  return { update, upload, draw };
}
