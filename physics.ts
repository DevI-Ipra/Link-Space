// Contacts use projected radii, so bodies collide where the user sees them touch.
export type Body = {
  id: number;
  linked: boolean;
  small: boolean;
  stray?: boolean;
  warm: boolean;
  px: number;
  py: number;
  vx: number;
  vy: number;
  r: number;
  pz: number;
  heat: number;
  spin: number;
  contact: number;
  cooldown: number;
};
export function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}
export function fling(b: Body, vx: number, vy: number, unit: number) {
  const speed = Math.hypot(vx, vy);
  const gain = Math.min(1.25, (unit * 3.25) / Math.max(1, speed));
  b.vx = vx * gain;
  b.vy = vy * gain;
  const sign = (Math.abs(vx) > Math.abs(vy) ? vx : -vy) < 0 ? -1 : 1;
  b.spin = sign * Math.min(15, (speed * 9) / unit);
  b.heat = Math.max(b.heat, Math.min(0.48, speed / (unit * 5)));
}
export function contain(b: Body, w: number, h: number, bounce = 0.64) {
  const pad = b.r * (b.linked ? 1.06 : 0.72);
  const left = Math.min(w / 2, pad + 3),
    right = w - left;
  const top = Math.min(h / 2, pad + (b.linked ? Math.min(62, h * 0.105) : 3)),
    bottom = Math.max(top, h - pad - 4);
  if (b.px < left || b.px > right) {
    b.px = clamp(b.px, left, right);
    if ((b.px === left) === b.vx < 0) b.vx *= -bounce;
  }
  if (b.py < top || b.py > bottom) {
    b.py = clamp(b.py, top, bottom);
    if ((b.py === top) === b.vy < 0) b.vy *= -bounce;
  }
}
export function scatter(
  bodies: Body[],
  cx: number,
  cy: number,
  unit: number,
  power: number,
  random: () => number,
) {
  for (const b of bodies) {
    const angle = Math.atan2(b.py - cy, b.px - cx) + (random() - 0.5) * 0.64;
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    // Scale the impulse to the distance to the edge along this ray. A horizontal
    // launch on a wide monitor should travel as far across as a vertical one.
    const edge = Math.min(
      (cx - b.r) / Math.max(0.001, Math.abs(dx)),
      (cy - b.r) / Math.max(0.001, Math.abs(dy)),
    );
    const distance = Math.hypot(b.px - cx, b.py - cy);
    const impulse = b.stray
      ? 6.4 + random() * 1.9
      : b.small
        ? 3.42 + random() * 2.1
        : 3.76 + random() * 1.18;
    const kick = Math.max(unit * 0.36, edge - distance) * impulse * power;
    b.vx = dx * kick;
    b.vy = dy * kick;
    b.spin = (random() < 0.5 ? -1 : 1) * (5 + random() * 9) * power;
    b.heat = power * (b.small ? 0.12 : 0.29);
    b.contact = 0;
  }
}
type Impact = (x: number, y: number, warm: boolean, energy: number) => void;
export function createPhysics(bodies: Body[], impact: Impact) {
  const main = bodies.filter((b) => b.linked);
  const sorted = bodies.slice();
  const radius = (b: Body) => b.r * (b.linked ? 0.96 : 0.8);
  const order = (a: Body, b: Body) => a.px - radius(a) - (b.px - radius(b));
  // Low-speed contacts bind into a single clump. Project a shorter separation
  // over time so adjacent silhouettes actually overlap. Keep each link usable.
  const stride = Math.max(...bodies.map((b) => b.id)) + 1;
  const joined = new Uint8Array(stride * stride);
  const degree = new Uint8Array(stride);
  type Joint = { a: Body; b: Body; age: number; next: number };
  const joints: Joint[] = [];
  function reset() {
    joints.length = 0;
    joined.fill(0);
    degree.fill(0);
  }
  function join(a: Body, b: Body) {
    joined[a.id * stride + b.id] = joined[b.id * stride + a.id] = 1;
    degree[a.id]++;
    degree[b.id]++;
    joints.push({
      a,
      b,
      age: 0,
      next: 0.8 + ((a.id * 31 + b.id * 7) % 79) * 0.054,
    });
  }
  function detach(i: number) {
    const { a, b } = joints[i];
    joined[a.id * stride + b.id] = joined[b.id * stride + a.id] = 0;
    degree[a.id]--;
    degree[b.id]--;
    joints[i] = joints[joints.length - 1];
    joints.pop();
  }
  const inverseMass = (b: Body) => 1 / (b.r * b.r * (b.linked ? 2 : 1));
  let glintDelay = 0;
  function bind(dt: number, grabbed: Body | null) {
    glintDelay -= dt;
    const pull = 1 - Math.exp(-dt * 14);
    for (let i = joints.length - 1; i >= 0; i--) {
      const j = joints[i],
        { a, b } = j;
      const dx = b.px - a.px,
        dy = b.py - a.py;
      const distance = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const reach = radius(a) + radius(b);
      if (a === grabbed || b === grabbed || distance > reach * 1.65) {
        detach(i);
        continue;
      }
      j.age += dt;
      const both = a.linked && b.linked;
      const fraction = both ? 0.66 : 0.68;
      const rest =
        reach * (fraction + (1 - fraction) * Math.exp(-j.age * 1.27));
      const correction = ((distance - rest) * pull) / distance;
      const invA = inverseMass(a),
        wa = invA / (invA + inverseMass(b)),
        wb = 1 - wa;
      a.px += dx * correction * wa;
      a.py += dy * correction * wa;
      b.px -= dx * correction * wb;
      b.py -= dy * correction * wb;
      const vx = (b.vx - a.vx) * pull,
        vy = (b.vy - a.vy) * pull;
      a.vx += vx * wa;
      a.vy += vy * wa;
      b.vx -= vx * wb;
      b.vy -= vy * wb;
      if (both) a.contact = b.contact = 1.55;
      // Shimmer along seams while fragments settle. Stagger these pinpoints
      // and put a ceiling on their combined frequency in dense clusters.
      if (j.age >= j.next && glintDelay <= 0) {
        const k = a.r / (a.r + b.r);
        const energy = both ? 0.53 : a.small && b.small ? 0.2 : 0.32;
        impact(a.px + dx * k, a.py + dy * k, a.warm || b.warm, energy);
        j.next += (both ? 2.7 : 7.1) + ((a.id * 17 + b.id * 11) % 37) * 0.17;
        glintDelay = 0.29;
      }
    }
  }
  function collisions(unit: number, grabbed: Body | null, age: number) {
    sorted.sort(order);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i],
        ra = radius(a);
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j],
          rb = radius(b);
        const dx = b.px - a.px,
          dy = b.py - a.py,
          reach = ra + rb;
        if (dx >= reach) break;
        if (Math.abs(dy) >= reach || joined[a.id * stride + b.id]) continue;
        const both = a.linked && b.linked;
        if (!both && (Math.abs(a.pz - b.pz) > 0.24 || age < 0.48)) continue;
        // Let loose grit slip behind the merging faces instead of wedging them apart.
        if (a.linked !== b.linked && gathered > 0.25) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach) continue;
        const distance = Math.sqrt(d2),
          nx = distance ? dx / distance : 1,
          ny = distance ? dy / distance : 0;
        const approach = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const slow =
          age > 1.6 &&
          Math.abs(approach) < unit * 0.062 &&
          a !== grabbed &&
          b !== grabbed &&
          !a.stray &&
          !b.stray;
        const merge =
          slow &&
          (both || (!a.linked && !b.linked && !degree[a.id] && !degree[b.id]));
        if (merge) join(a, b);
        if (both) a.contact = b.contact = 1.55;
        const invA = a === grabbed ? 0 : inverseMass(a);
        const invB = b === grabbed ? 0 : inverseMass(b);
        const wa = invA / (invA + invB),
          wb = 1 - wa;
        if (!merge) {
          const overlap = reach - distance;
          a.px -= nx * overlap * wa;
          a.py -= ny * overlap * wa;
          b.px += nx * overlap * wb;
          b.py += ny * overlap * wb;
          if (approach <= 0) continue;
          const impulse =
            Math.min(approach, unit * 3) *
            (approach > unit * 0.12 ? 1.75 : 1.18);
          a.vx -= nx * impulse * wa;
          a.vy -= ny * impulse * wa;
          b.vx += nx * impulse * wb;
          b.vy += ny * impulse * wb;
        }
        if (
          (!merge && approach < unit * 0.004) ||
          a.cooldown > 0 ||
          b.cooldown > 0
        )
          continue;
        const energy =
          Math.min(1, 0.59 + Math.max(0, approach / unit) * 1.25) *
          (both ? 1 : a.small && b.small ? 0.32 : 0.63);
        a.heat = Math.max(a.heat, energy);
        b.heat = Math.max(b.heat, energy);
        a.spin -= wa * energy * 2;
        b.spin += wb * energy * 2;
        a.cooldown = b.cooldown = merge ? 0.57 : 0.38;
        impact(a.px + nx * ra, a.py + ny * ra, a.warm || b.warm, energy);
      }
    }
  }
  // An automatic burst needs a recent physical contact for a majority of the
  // marked rocks, within one compact central region. No timed fake explosions.
  function clustered(w: number, h: number) {
    let count = 0;
    const unit = Math.min(w, h);
    const range = Math.max(
      unit * 0.153,
      Math.sqrt(main.reduce((area, b) => area + b.r * b.r, 0)) * 1.23,
    );
    for (const b of main) {
      if (
        b.contact > 0 &&
        (b.px - w / 2) ** 2 + (b.py - h / 2) ** 2 < range * range
      )
        count++;
    }
    return main.length > 1 && count >= Math.ceil(main.length * 0.72);
  }
  // Separate pairs alone are insufficient. Count connected, settled cores.
  const seen = new Uint8Array(stride);
  const stack = new Uint16Array(stride);
  function fused() {
    seen.fill(0);
    for (const first of main) {
      if (seen[first.id]) continue;
      let top = 0,
        count = 0;
      stack[top++] = first.id;
      seen[first.id] = 1;
      while (top) {
        const id = stack[--top];
        count++;
        for (const b of main) {
          if (seen[b.id] || !joined[id * stride + b.id]) continue;
          seen[b.id] = 1;
          stack[top++] = b.id;
        }
      }
      if (count >= Math.ceil(main.length * 0.72)) return true;
    }
    return false;
  }
  let returning = false,
    gathered = 0,
    settled = 0;
  function step(
    dt: number,
    w: number,
    h: number,
    age: number,
    grabbed: Body | null,
    targetX: number,
    targetY: number,
    pull: number,
    local = false,
  ) {
    const unit = Math.min(w, h);
    if (age <= dt + 1e-6 && joints.length) reset();
    let fast = age < 1;
    const cooling = Math.exp(-dt * 4.6),
      dragSpin = Math.exp(-dt * 1.8);
    for (const b of bodies) {
      b.heat *= cooling;
      b.spin *= dragSpin;
      b.contact = Math.max(0, b.contact - dt);
      b.cooldown = Math.max(0, b.cooldown - dt);
      if (Math.abs(b.vx) + Math.abs(b.vy) > unit * 0.18) fast = true;
    }
    // Substep fast throws and shock waves. A slow drift only needs one sweep.
    const steps = Math.max(1, Math.ceil(dt * (fast ? 128 : 26)));
    const delta = dt / steps;
    const damping = Math.exp(-delta * (age < 0.92 ? 3.8 : 1.55));
    const attraction = clamp((age - 0.96) * 0.82, 0, 1);
    const bounce = age < 1.2 ? 0.19 : 0.64;
    const compression = Math.min(0.034, gathered * 0.013);
    // Scale with the viewport to keep the outward trip on a wide screen or
    // tall phone from making the next gathering excessively long.
    const reach = Math.max(unit, Math.max(w,h) * 0.67);
    // The first arrangement starts much closer than the post-burst field.
    // Preserve a slow first gathering while accounting for the longer return.
    const pace = returning ? 1.20 : h > w * 1.12 ? 0.91 : 0.69;
    const inverseReach2 = 1 / Math.max(1, reach * reach);
    const inverseUnit2 = 1 / Math.max(1, unit * unit);
    for (let k = 0; k < steps; k++) {
      for (const b of bodies) {
        if (b === grabbed) continue;
        if (!b.stray) {
          const dx = w / 2 - b.px,
            dy = h / 2 - b.py;
          // Normalize the direction first. A linear spring would pull far
          // stones hardest. Ease the force to zero only inside the soft core,
          // where a direction flip could otherwise cause jitter.
          const d2 = (dx * dx + dy * dy) * inverseReach2;
          const inward = pace * (0.0072 + 0.016 / (1 + 28 * d2));
          const force =
            ((inward + (b.linked ? compression : 0)) * attraction) /
            Math.max(0.055, Math.sqrt(d2));
          const twist = (b.id % 2 ? -0.085 : 0.21) * force;
          b.vx += (dx * force - dy * twist) * delta;
          b.vy += (dy * force + dx * twist) * delta;

          if (pull > 0) {
            const mx = targetX - b.px, my = targetY - b.py;
            const pointerD2 = (mx * mx + my * my) * inverseUnit2;
            const envelope = local ? Math.max(0, 1 - pointerD2 / 0.21) : 1;
            const cursor =
              (0.012 + 0.035 / (1 + 28 * pointerD2)) * pull * attraction *
              envelope / Math.max(0.048, Math.sqrt(pointerD2));
            b.vx += mx * cursor * delta;
            b.vy += my * cursor * delta;
          }
        }
        b.vx *= damping;
        b.vy *= damping;
        b.px += b.vx * delta;
        b.py += b.vy * delta;
        contain(b, w, h, b.stray ? 0.86 : b.small ? 0.52 : bounce);
      }
      bind(delta, grabbed);
      collisions(unit, grabbed, age);
    }
    for (const b of bodies)
      contain(b, w, h, b.stray ? 0.86 : b.small ? 0.52 : bounce);
    // Explosions come from the cluster alone. Releasing a pointer never
    // changes velocities or launches a shock wave.
    if (age < 2 || grabbed || (pull > 0.01 && !local) || !clustered(w, h)) {
      gathered = settled = 0;
      return false;
    }
    gathered += dt;
    settled = fused() ? settled + dt : 0;
    if (gathered < 4.5 || settled < 1.65) return false;
    for (const { a, b } of joints) {
      if (a.linked && b.linked)
        impact(
          (a.px + b.px) * 0.5,
          (a.py + b.py) * 0.5,
          a.warm || b.warm,
          0.95,
        );
    }
    gathered = settled = 0;
    reset();
    returning = true;
    return true;
  }
  return {
    step,
    clustered,
    reset: () => {
      reset();
      returning = false;
      gathered = settled = glintDelay = 0;
    },
  };
}
