/* The wall behind the video: a circuit that grows outwards from one point (the head).
   layout() finds the wires, mask() draws them as an SVG that is used as a CSS mask, so the
   colour stays a token, and Signals runs light along the same wires on a canvas. */

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** A small seeded random generator, so the wall looks the same on every visit. */
function seeded(n) {
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wires on a grid of `g` px that never touch or cross, each starting at the centre or on another wire. */
export function layout(w, h, cx, cy, g, seed = 7) {
  const rand = seeded(seed);
  const x0 = Math.ceil(-cx / g) - 1, x1 = Math.floor((w - cx) / g) + 1;
  const y0 = Math.ceil(-cy / g) - 1, y1 = Math.floor((h - cy) / g) + 1;
  const key = (x, y) => (y - y0) * (x1 - x0 + 1) + (x - x0);
  const used = new Set();
  const diagonals = new Set();
  const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const wires = [];

  const free = (x, y, d) => {
    const [dx, dy] = DIRS[d];
    const nx = x + dx, ny = y + dy;
    if (!inside(nx, ny) || used.has(key(nx, ny))) return false;
    return !(dx && dy && diagonals.has(`${Math.min(x, nx)},${Math.min(y, ny)}`));
  };
  const grow = (x, y, d, before, length) => {
    const own = [[x, y]];
    let straight = 0;
    while (own.length < length) {
      const out = Math.round(Math.atan2(y, x) / (Math.PI / 4)) & 7;
      let next = d;
      if ((straight > 2 && rand() < 0.24) || !free(x, y, d)) {
        const side = rand() < 0.5 ? 1 : 7;
        const turns = [(d + side) & 7, (d + 8 - side) & 7]
          .filter((t) => free(x, y, t) && Math.min((t - out) & 7, (out - t) & 7) <= 2);
        if (turns.length) next = turns[0];
        else if (!free(x, y, d)) break;
      }
      straight = next === d ? straight + 1 : 0;
      d = next;
      const [dx, dy] = DIRS[d];
      if (dx && dy) diagonals.add(`${Math.min(x, x + dx)},${Math.min(y, y + dy)}`);
      x += dx; y += dy;
      used.add(key(x, y));
      own.push([x, y]);
    }
    if (own.length < 4) return false;
    wires.push({ own, route: [...before, ...own], branch: before.length > 0 });
    return true;
  };

  // Trunks leave a ring that sits behind the head
  const starts = [];
  for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) {
    used.add(key(x, y));
    if (Math.max(Math.abs(x), Math.abs(y)) === 2) starts.push([x, y]);
  }
  for (const [x, y] of starts) grow(x, y, Math.round(Math.atan2(y, x) / (Math.PI / 4)) & 7, [], 14 + rand() * 60);

  // Branches fill the empty wall
  const tries = (x1 - x0) * (y1 - y0) * 1.6;
  for (let i = 0; i < tries; i++) {
    const from = wires[Math.floor(rand() * wires.length)];
    const at = 2 + Math.floor(rand() * (from.own.length - 3));
    const [x, y] = from.own[at];
    const d = Math.floor(rand() * 8);
    if (!free(x, y, d)) continue;
    const cut = from.route.length - from.own.length + at;
    grow(x, y, d, from.route.slice(0, cut), 5 + rand() * 26);
  }
  const place = ([x, y]) => [cx + x * g, cy + y * g];
  return wires.map(({ own, route, branch }) => ({ own: own.map(place), route: route.map(place), branch }));
}

/** The wires as a CSS mask image. */
export function mask(wires, w, h, g) {
  const f = (n) => Math.round(n * 10) / 10;
  const line = Math.max(1.7, g * 0.105), ring = g * 0.2;
  let lines = '', rings = '', dots = '';
  for (const { own, branch } of wires) {
    const pts = own.slice();
    const [ex, ey] = pts[pts.length - 1];
    const [px, py] = pts[pts.length - 2];
    const k = ring / Math.hypot(ex - px, ey - py);
    pts[pts.length - 1] = [ex - (ex - px) * k, ey - (ey - py) * k];
    lines += `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}`;
    rings += `<circle cx="${f(ex)}" cy="${f(ey)}" r="${f(ring)}"/>`;
    if (branch) dots += `<circle cx="${f(own[0][0])}" cy="${f(own[0][1])}" r="${f(line * 1.7)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g fill="none" stroke="#000" stroke-width="${f(line)}" stroke-linejoin="round"><path d="${lines}"/>${rings}</g>${dots}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Points of light that run from the centre along the wires and ring the node they reach. */
export class Signals {
  constructor(canvas, color) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.color = color;
    this.live = [];
    this.pings = [];
    this.due = 0;
  }
  setWires(wires, w, h, g) {
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    Object.assign(this, { w, h, g, live: [], pings: [] });
    this.routes = wires.map(({ route }) => {
      const at = [0];
      for (let i = 1; i < route.length; i++) at.push(at[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]));
      return { route, at, length: at[at.length - 1] };
    }).filter((r) => r.length > g * 9);
  }
  static point({ route, at }, d) {
    let lo = 0, hi = at.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at[mid] <= d) lo = mid; else hi = mid; }
    const t = (d - at[lo]) / (at[hi] - at[lo] || 1);
    return [route[lo][0] + (route[hi][0] - route[lo][0]) * t, route[lo][1] + (route[hi][1] - route[lo][1]) * t];
  }
  /** rate: new signals a second. power: 0 to 1, how bright and fast they are. */
  step(dt, rate, power) {
    const { ctx, g, live, pings } = this;
    this.due = Math.min(this.due + rate * dt, 4);
    while (this.due >= 1 && live.length < 70) {
      this.due -= 1;
      live.push({ on: this.routes[Math.floor(Math.random() * this.routes.length)], d: 0, v: g * (8 + Math.random() * 5 + power * 9), glow: 0.75 + power * 0.25 });
    }
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.strokeStyle = ctx.fillStyle = this.color;
    ctx.lineCap = 'butt';
    const tail = g * 4.2, parts = 12;
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i];
      s.d += s.v * dt;
      if (s.d - tail > s.on.length) { live.splice(i, 1); continue; }
      if (!s.rung && s.d >= s.on.length) { s.rung = true; pings.push({ at: s.on.route[s.on.route.length - 1], age: 0, glow: s.glow }); }
      ctx.lineWidth = Math.max(2, g * 0.11);
      let a = null;
      for (let k = 0; k <= parts; k++) {
        const d = s.d - tail * (1 - k / parts);
        if (d < 0 || d > s.on.length) { a = null; continue; }
        const b = Signals.point(s.on, d);
        if (a) {
          ctx.globalAlpha = s.glow * (k / parts) ** 1.8;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        a = b;
      }
      if (s.d <= s.on.length) {
        const [x, y] = Signals.point(s.on, s.d);
        ctx.globalAlpha = s.glow * 0.22;
        ctx.beginPath(); ctx.arc(x, y, g * 0.34, 0, 7); ctx.fill();
        ctx.globalAlpha = s.glow;
        ctx.beginPath(); ctx.arc(x, y, g * 0.12, 0, 7); ctx.fill();
      }
    }
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i];
      p.age += dt * 1.4;
      if (p.age >= 1) { pings.splice(i, 1); continue; }
      ctx.lineWidth = Math.max(1.5, g * 0.085);
      ctx.globalAlpha = p.glow * (1 - p.age);
      ctx.beginPath(); ctx.arc(p.at[0], p.at[1], g * 0.2, 0, 7); ctx.stroke();
      ctx.globalAlpha *= 0.6;
      ctx.beginPath(); ctx.arc(p.at[0], p.at[1], g * (0.2 + p.age * 0.7), 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
