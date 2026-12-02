/**
 * Sculpted bodies: instead of lofting a separate tube per body part (whose seams show at the
 * armpits, crotch, neck and shoulders), the body's rings become soft shapes that MELT into each
 * other (a smooth union of signed distance fields), and one seamless surface is extracted from
 * that, like a sculpt. Each vertex is rigged from the parts it came from, blended across joins, so
 * it animates with the same skeleton and clips as every other style.
 *
 * Pipeline: rings → elliptical rounded-cone segments (one per pair of consecutive rings) → smooth
 * union field → surface nets on a grid (one vertex per surface cell, quads between them) → each
 * vertex pulled onto the surface along the gradient → normals from the gradient → bone weights,
 * material and (for the head) face-texture UVs from the nearest segments.
 */
import type { MeshData, Part, Ring, Weights } from './loft';
import { emptyMesh, finishWeights } from './loft';
import type { V3 } from './math';

/** the body parts that are sculpted; small parts (thumbs, nose, ears, tusks) stay lofted on top */
export const SCULPTED = new Set(['torso', 'neck', 'head', 'leg', 'foot', 'arm', 'hand']);

interface Seg {
  c0: V3;
  c1: V3;
  ax: V3;
  L: number;
  p0: V3;
  q0: V3;
  p1: V3;
  q1: V3;
  a0: number;
  b0: number;
  a1: number;
  b1: number;
  w0: Weights;
  w1: Weights;
  material: string;
  /** which body part it came from: shapes of one part join plainly, different parts melt together */
  part: number;
  /** this segment ends its part there: a rounded dome instead of running on into the next segment */
  domeStart: boolean;
  domeEnd: boolean;
  /** this segment ends its part with no cap (a sleeve, a hem, the bottom of a helmet): open there */
  openStart: boolean;
  openEnd: boolean;
  head?: { y0: number; h: number };
  lo: V3;
  hi: V3;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** a ring's cross-section as an ellipse: front / back bulges shift and widen it a little */
function ellipse(r: Ring): { c: V3; a: number; b: number } {
  const fb = r.fb ?? 0;
  const bb = r.bb ?? 0;
  const shift = (fb - bb) * 0.5;
  return { c: [r.c[0] + r.q[0] * shift, r.c[1] + r.q[1] * shift, r.c[2] + r.q[2] * shift], a: r.a, b: r.b + (fb + bb) * 0.5 };
}

function segmentsOf(parts: Part[], pad: number): Seg[] {
  const out: Seg[] = [];
  for (const [pi, p] of parts.entries()) {
    const head = p.uv?.mode === 'head' ? { y0: p.uv.y0, h: p.uv.h } : undefined;
    for (let i = 0; i < p.rings.length - 1; i++) {
      const r0 = p.rings[i];
      const r1 = p.rings[i + 1];
      const e0 = ellipse(r0);
      const e1 = ellipse(r1);
      const d = sub(e1.c, e0.c);
      const L = len(d);
      if (L < 1e-6) continue;
      const ax: V3 = [d[0] / L, d[1] / L, d[2] / L];
      const R = Math.max(e0.a, e0.b, e1.a, e1.b) * 1.8 + pad;
      const lo: V3 = [Math.min(e0.c[0], e1.c[0]) - R, Math.min(e0.c[1], e1.c[1]) - R, Math.min(e0.c[2], e1.c[2]) - R];
      const hi: V3 = [Math.max(e0.c[0], e1.c[0]) + R, Math.max(e0.c[1], e1.c[1]) + R, Math.max(e0.c[2], e1.c[2]) + R];
      out.push({ c0: e0.c, c1: e1.c, ax, L, p0: r0.p, q0: r0.q, p1: r1.p, q1: r1.q, a0: e0.a, b0: e0.b, a1: e1.a, b1: e1.b, w0: r0.w, w1: r1.w, material: p.material, part: pi, domeStart: i === 0 && !!p.capStart, domeEnd: i === p.rings.length - 2 && !!p.capEnd, openStart: i === 0 && !p.capStart, openEnd: i === p.rings.length - 2 && !p.capEnd, head, lo, hi });
    }
  }
  return out;
}

/**
 * Signed distance (approximate) from P to one segment of a part, where along it (t), and how far P
 * is from the segment's centre line (to pick the segment a point belongs to). Past an inner end it
 * closes off flat (the next segment, sharing that ring, has the nearer centre line there: no groove at
 * the joint, the neighbour takes over there); at the very ends of a part it closes in a rounded dome.
 */
function segDist(s: Seg, P: V3): { d: number; t: number; axis: number } {
  const v = sub(P, s.c0);
  const along = dot(v, s.ax);
  const t = Math.max(0, Math.min(1, along / s.L));
  const c = lerp3(s.c0, s.c1, t);
  const w = sub(P, c);
  const axis = len(w);
  const past = along < 0 ? -along : along > s.L ? along - s.L : 0;
  const pp = lerp3(s.p0, s.p1, t);
  const qq = lerp3(s.q0, s.q1, t);
  const a = s.a0 + (s.a1 - s.a0) * t;
  const b = s.b0 + (s.b1 - s.b0) * t;
  const x = dot(w, pp) / (len(pp) || 1);
  const y = dot(w, qq) / (len(qq) || 1);
  const dome = past > 0 && ((along < 0 && s.domeStart) || (along > s.L && s.domeEnd));
  if (dome) {
    // an ellipsoid cap, shallow (35% of the end's smaller radius), so the crown, toes and fingertips
    // round off without making the character taller or the limbs longer
    const hd = 0.35 * Math.min(a, b);
    const k3 = Math.hypot(x / a, y / b, past / hd);
    return { d: (k3 - 1) * Math.min(a, b, hd), t, axis };
  }
  const r = Math.hypot(x, y);
  const k = Math.hypot(x / a, y / b);
  // distance from the ellipse along this direction (exact for circles, close for ellipses)
  const dr = k > 1e-9 ? r * (1 - 1 / k) : -Math.min(a, b);
  // past an inner end the shape closes off flat: right at the joint the neighbouring segment (which
  // shares that ring and has the nearer centre line) answers, so this only stops a segment's
  // cross-section from running on like a pillar far beyond it
  // (but only well past the end: on the outside of a bend a point can be just past the end of one
  // segment AND before the start of the next, and must still count as inside the shared ring)
  // an open end (no cap) stays open: anything past it is outside
  const open = past > 0 && ((along < 0 && s.openStart) || (along > s.L && s.openEnd));
  return { d: past > 0 ? Math.max(dr, open ? past : past - 0.5 * Math.min(a, b)) : dr, t, axis };
}

/** polynomial smooth minimum: melts two shapes together within `k` */
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

export interface SculptOpts {
  /** grid cell size (metres) */
  cell: number;
  /** how far apart shapes start melting together (metres) */
  blend: number;
  /** the surface sits this far inside the parts' own outline, so clothes cut from them still fit over it (metres) */
  inset?: number;
}

/** sculpt the body parts into one seamless mesh per material ('skin', 'face') */
export function sculptBody(parts: Part[], o: SculptOpts): Map<string, MeshData> {
  const k = o.blend;
  const inset = o.inset ?? 0;
  const segs = segmentsOf(parts, k);
  if (!segs.length) return new Map();
  // bounds and a coarse bucket grid, so each point only looks at the segments near it
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const s of segs)
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], s.lo[j]);
      hi[j] = Math.max(hi[j], s.hi[j]);
    }
  const h = o.cell;
  const n = [0, 1, 2].map((j) => Math.ceil((hi[j] - lo[j]) / h) + 2);
  const B = 8; // grid cells per bucket
  const nb = n.map((x) => Math.ceil(x / B));
  const buckets: number[][] = Array.from({ length: nb[0] * nb[1] * nb[2] }, () => []);
  segs.forEach((s, si) => {
    const b0 = [0, 1, 2].map((j) => Math.max(0, Math.floor((s.lo[j] - lo[j]) / h / B)));
    const b1 = [0, 1, 2].map((j) => Math.min(nb[j] - 1, Math.floor((s.hi[j] - lo[j]) / h / B)));
    for (let x = b0[0]; x <= b1[0]; x++) for (let y = b0[1]; y <= b1[1]; y++) for (let z = b0[2]; z <= b1[2]; z++) buckets[(x * nb[1] + y) * nb[2] + z].push(si);
  });
  const bucketOf = (P: V3) => {
    const b = [0, 1, 2].map((j) => Math.max(0, Math.min(nb[j] - 1, Math.floor((P[j] - lo[j]) / h / B))));
    return buckets[(b[0] * nb[1] + b[1]) * nb[2] + b[2]];
  };
  // within a part its shapes join plainly (melting them would bulge at every ring, like bandages);
  // different parts melt together (arm into torso, neck into head, leg into hips)
  const partMin = new Float64Array(parts.length);
  const partAxis = new Float64Array(parts.length);
  const field = (P: V3) => {
    const list = bucketOf(P);
    const touched: number[] = [];
    // each part answers with the segment whose centre line is nearest (neighbours share a ring,
    // so the surface runs on smoothly from one to the next)
    for (const si of list) {
      const s = segs[si];
      const r = segDist(s, P);
      if (!touched.includes(s.part)) {
        touched.push(s.part);
        partMin[s.part] = r.d;
        partAxis[s.part] = r.axis;
      } else if (r.axis < partAxis[s.part] - 1e-9 || (Math.abs(r.axis - partAxis[s.part]) <= 1e-9 && r.d < partMin[s.part])) {
        partMin[s.part] = r.d;
        partAxis[s.part] = r.axis;
      }
    }
    if (!touched.length) return h * 4;
    let f = partMin[touched[0]];
    for (let i = 1; i < touched.length; i++) f = smin(f, partMin[touched[i]], k);
    return f + inset;
  };

  // the field on the grid corners
  const idx = (x: number, y: number, z: number) => (x * n[1] + y) * n[2] + z;
  const F = new Float32Array(n[0] * n[1] * n[2]);
  for (let x = 0; x < n[0]; x++) for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) F[idx(x, y, z)] = field([lo[0] + x * h, lo[1] + y * h, lo[2] + z * h]);

  // surface nets: one vertex per cell the surface passes through
  const cellVert = new Int32Array((n[0] - 1) * (n[1] - 1) * (n[2] - 1)).fill(-1);
  const cidx = (x: number, y: number, z: number) => (x * (n[1] - 1) + y) * (n[2] - 1) + z;
  const verts: V3[] = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let x = 0; x < n[0] - 1; x++)
    for (let y = 0; y < n[1] - 1; y++)
      for (let z = 0; z < n[2] - 1; z++) {
        const v = corners.map(([i, j, l]) => F[idx(x + i, y + j, z + l)]);
        let inside = 0;
        for (const c of v) if (c < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let cnt = 0;
        for (const [e0, e1] of edges) {
          if (v[e0] < 0 === v[e1] < 0) continue;
          const t = v[e0] / (v[e0] - v[e1]);
          const A = corners[e0];
          const C = corners[e1];
          sx += A[0] + (C[0] - A[0]) * t;
          sy += A[1] + (C[1] - A[1]) * t;
          sz += A[2] + (C[2] - A[2]) * t;
          cnt++;
        }
        cellVert[cidx(x, y, z)] = verts.length;
        verts.push([lo[0] + (x + sx / cnt) * h, lo[1] + (y + sy / cnt) * h, lo[2] + (z + sz / cnt) * h]);
      }
  // quads: around every grid edge the surface crosses, between the four cells sharing it
  const quads: [number, number, number, number][] = [];
  for (let x = 1; x < n[0] - 1; x++)
    for (let y = 1; y < n[1] - 1; y++)
      for (let z = 1; z < n[2] - 1; z++) {
        const f0 = F[idx(x, y, z)];
        // edges along +x, +y, +z from this corner
        const dirs: [number, number, number, [number, number, number][]][] = [
          [1, 0, 0, [[0, -1, -1], [0, 0, -1], [0, 0, 0], [0, -1, 0]]],
          [0, 1, 0, [[-1, 0, -1], [-1, 0, 0], [0, 0, 0], [0, 0, -1]]],
          [0, 0, 1, [[-1, -1, 0], [0, -1, 0], [0, 0, 0], [-1, 0, 0]]],
        ];
        for (const [dx, dy, dz, cells] of dirs) {
          if (x + dx >= n[0] || y + dy >= n[1] || z + dz >= n[2]) continue;
          const f1 = F[idx(x + dx, y + dy, z + dz)];
          if (f0 < 0 === f1 < 0) continue;
          const q = cells.map(([cx, cy, cz]) => cellVert[cidx(x + cx, y + cy, z + cz)]);
          if (q.some((i) => i < 0)) continue;
          // wind so the quad faces out (from inside, negative, to outside)
          quads.push(f0 < 0 ? [q[0], q[1], q[2], q[3]] : [q[3], q[2], q[1], q[0]]);
        }
      }

  // pull each vertex onto the surface, normals from the gradient
  const e = h * 0.35;
  const grad = (P: V3): V3 => {
    const g: V3 = [field([P[0] + e, P[1], P[2]]) - field([P[0] - e, P[1], P[2]]), field([P[0], P[1] + e, P[2]]) - field([P[0], P[1] - e, P[2]]), field([P[0], P[1], P[2] + e]) - field([P[0], P[1], P[2] - e])];
    const l = len(g) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  };
  const normals: V3[] = verts.map((P, i) => {
    for (let it = 0; it < 2; it++) {
      const f = field(P);
      const g = grad(P);
      P = [P[0] - g[0] * f, P[1] - g[1] * f, P[2] - g[2] * f];
    }
    verts[i] = P;
    return grad(P);
  });

  // rigging, material and UVs from the segments nearest each vertex
  const info = verts.map((P) => {
    const near = bucketOf(P).map((si) => ({ si, ...segDist(segs[si], P) }));
    // the vertex belongs to the part shapes it lies on: weigh each by how close it is
    const dmin = Math.min(...near.map((x) => x.d));
    const acc = new Map<number, number>();
    let best = near[0];
    for (const x of near) {
      if (x.d < best.d) best = x;
      const c = Math.max(0, 1 - (x.d - dmin) / k) ** 2;
      if (c <= 0) continue;
      const s = segs[x.si];
      for (const [bone, w] of s.w0) acc.set(bone, (acc.get(bone) ?? 0) + c * w * (1 - x.t));
      for (const [bone, w] of s.w1) acc.set(bone, (acc.get(bone) ?? 0) + c * w * x.t);
    }
    // (bones that only touch the vertex with zero weight are left out)
    const w: Weights = [...acc.entries()].filter(([, x]) => x > 1e-6);
    const s = segs[best.si];
    let uv: [number, number] = [0, 0];
    if (s.head) {
      // the face texture: once around the head (the back at u = 0, the face at u = 0.5), v by height
      const c = lerp3(s.c0, s.c1, best.t);
      const pp = lerp3(s.p0, s.p1, best.t);
      const qq = lerp3(s.q0, s.q1, best.t);
      const v = sub(P, c);
      const ang = Math.atan2(dot(v, qq), dot(v, pp));
      // (the dome over the crown and the jaw under the chin take the texture's top and bottom rows)
      uv = [(((ang + Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1, Math.max(0, Math.min(1, 1 - (P[1] - s.head.y0) / s.head.h))];
    }
    return { w, material: s.material, uv };
  });

  // one mesh per material; a face triangle across the back seam gets its own copies with u + 1
  const meshes = new Map<string, MeshData>();
  const remap = new Map<string, Map<string, number>>();
  const vertexIn = (mat: string, i: number, wrap: boolean) => {
    if (!meshes.has(mat)) {
      meshes.set(mat, emptyMesh());
      remap.set(mat, new Map());
    }
    const m = meshes.get(mat)!;
    const key = `${i}${wrap ? 'w' : ''}`;
    const r = remap.get(mat)!;
    const have = r.get(key);
    if (have !== undefined) return have;
    const at = m.positions.length / 3;
    m.positions.push(...verts[i]);
    m.normals.push(...normals[i]);
    const uv = info[i].uv;
    m.uvs.push(uv[0] + (wrap && uv[0] < 0.5 ? 1 : 0), uv[1]);
    const [j, w] = finishWeights(info[i].w);
    m.joints.push(...j);
    m.weights.push(...w);
    r.set(key, at);
    return at;
  };
  const tri = (a: number, b: number, c: number) => {
    // the triangle takes the material most of its corners have
    const mats = [info[a].material, info[b].material, info[c].material];
    const mat = mats[1] === mats[2] ? mats[1] : mats[0];
    const us = [info[a].uv[0], info[b].uv[0], info[c].uv[0]];
    const wrap = mat === 'face' && Math.max(...us) - Math.min(...us) > 0.5;
    const ia = vertexIn(mat, a, wrap);
    const ib = vertexIn(mat, b, wrap);
    const ic = vertexIn(mat, c, wrap);
    meshes.get(mat)!.indices.push(ia, ib, ic);
  };
  for (const [a, b, c, d] of quads) {
    tri(a, b, c);
    tri(a, c, d);
  }
  return meshes;
}

// ──────────────────────────────────────────────────────────────── voxels ──

export interface VoxelOpts {
  /** voxel edge (metres) */
  size: number;
  /** how many of `parts` (from the start) are the body: the rig comes from these */
  bodyCount: number;
  /** set: hair never covers the face */
  hairFrom?: boolean;
}

/**
 * Voxel art: the body AND its clothes filled into a grid of cubes, the outermost layer deciding each
 * cube's material (a coat over a shirt over skin; hair never over the face), the face cubes taking the face texture's pixel at
 * their spot (pixel art for free). Only cube faces between a filled and an empty cell are kept.
 * Every cube corner is rigged from the body parts nearest it, and neighbouring cubes share their
 * corners' weights, so the figure bends as one piece instead of its cubes drifting apart.
 */
export function voxelize(parts: Part[], o: VoxelOpts): Map<string, MeshData> {
  const h = o.size;
  const shell = 1.25 * h;
  const segs = segmentsOf(parts, h);
  if (!segs.length) return new Map();
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const s of segs)
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], s.lo[j]);
      hi[j] = Math.max(hi[j], s.hi[j]);
    }
  // snap the grid so the soles sit on a voxel boundary at y = 0, and centre it left / right so the
  // figure comes out symmetric (both eyes cut the same way)
  lo[1] = Math.floor(Math.max(lo[1], 0) / h) * h;
  const half = Math.ceil(Math.max(-lo[0], hi[0]) / h);
  lo[0] = -half * h;
  hi[0] = half * h;
  const n = [0, 1, 2].map((j) => Math.ceil((hi[j] - lo[j]) / h) + 1);
  const B = 6;
  const nb = n.map((x) => Math.ceil(x / B));
  const buckets: number[][] = Array.from({ length: nb[0] * nb[1] * nb[2] }, () => []);
  segs.forEach((s, si) => {
    const b0 = [0, 1, 2].map((j) => Math.max(0, Math.floor((s.lo[j] - lo[j]) / h / B)));
    const b1 = [0, 1, 2].map((j) => Math.min(nb[j] - 1, Math.floor((s.hi[j] - lo[j]) / h / B)));
    for (let x = b0[0]; x <= b1[0]; x++) for (let y = b0[1]; y <= b1[1]; y++) for (let z = b0[2]; z <= b1[2]; z++) buckets[(x * nb[1] + y) * nb[2] + z].push(si);
  });
  const bucketOf = (P: V3) => {
    const b = [0, 1, 2].map((j) => Math.max(0, Math.min(nb[j] - 1, Math.floor((P[j] - lo[j]) / h / B))));
    return buckets[(b[0] * nb[1] + b[1]) * nb[2] + b[2]];
  };

  // each cell: empty (-1) or the outermost part it's inside (parts later in the list are worn over
  // earlier ones), with the segment and spot along it (for the face texture)
  const cells = new Int32Array(n[0] * n[1] * n[2]).fill(-1);
  const cellSeg = new Int32Array(n[0] * n[1] * n[2]);
  const cellT = new Float32Array(n[0] * n[1] * n[2]);
  const idx = (x: number, y: number, z: number) => (x * n[1] + y) * n[2] + z;
  for (let x = 0; x < n[0]; x++)
    for (let y = 0; y < n[1]; y++)
      for (let z = 0; z < n[2]; z++) {
        const P: V3 = [lo[0] + (x + 0.5) * h, lo[1] + (y + 0.5) * h, lo[2] + (z + 0.5) * h];
        // per part: the segment with the nearest centre line (as in the sculpt)
        const best = new Map<number, { d: number; axis: number; si: number; t: number }>();
        for (const si of bucketOf(P)) {
          const s = segs[si];
          const r = segDist(s, P);
          // clothes are shells, not solids: only a layer about a voxel thick under their surface
          // (so the face shows under a helmet's rim and the arms inside the sleeves)
          const d = s.part >= o.bodyCount ? Math.max(r.d, -shell - r.d) : r.d;
          const b = best.get(s.part);
          if (!b || r.axis < b.axis - 1e-9 || (Math.abs(r.axis - b.axis) <= 1e-9 && d < b.d)) best.set(s.part, { d, axis: r.axis, si, t: r.t });
        }
        // the outermost layer wins (parts later in the list are worn over earlier ones)…
        let top = -1;
        for (const [pi, b] of best)
          if (b.d < 0 && pi > top) {
            top = pi;
            cellSeg[idx(x, y, z)] = b.si;
            cellT[idx(x, y, z)] = b.t;
          }
        // …except that hair never covers the face (in the lofted styles that bit of the hair is
        // hidden under it): on the front of the head, brow to chin, the face cell stays the face
        if (top >= 0 && o.hairFrom !== undefined && parts[top].name.startsWith('hair')) {
          for (const [pi, b] of best) {
            const hs = segs[b.si];
            if (b.d >= 0 || !hs.head || parts[pi].name !== 'head') continue;
            const cc = lerp3(hs.c0, hs.c1, b.t);
            const v = sub(P, cc);
            const ang = Math.atan2(dot(v, lerp3(hs.q0, hs.q1, b.t)), dot(v, lerp3(hs.p0, hs.p1, b.t)));
            const u = (((ang + Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1;
            const vv = 1 - (P[1] - hs.head.y0) / hs.head.h;
            if (u > 0.33 && u < 0.67 && vv > 0.32) {
              top = pi;
              cellSeg[idx(x, y, z)] = b.si;
              cellT[idx(x, y, z)] = b.t;
            }
          }
        }
        cells[idx(x, y, z)] = top;
      }

  // the rig at each grid corner: from the body parts nearest it (shared by every cube touching it)
  const cornerW = new Map<number, [number[], number[]]>();
  const bodySegs = segs.filter((s) => s.part < o.bodyCount);
  const weightsAt = (cx: number, cy: number, cz: number): [number[], number[]] => {
    const key = (cx * (n[1] + 1) + cy) * (n[2] + 1) + cz;
    const have = cornerW.get(key);
    if (have) return have;
    const P: V3 = [lo[0] + cx * h, lo[1] + cy * h, lo[2] + cz * h];
    const near = bucketOf(P)
      .filter((si) => segs[si].part < o.bodyCount)
      .map((si) => ({ s: segs[si], ...segDist(segs[si], P) }));
    const list = near.length ? near : bodySegs.map((s) => ({ s, ...segDist(s, P) }));
    const dmin = Math.min(...list.map((x) => x.d));
    const acc = new Map<number, number>();
    for (const x of list) {
      const c = Math.max(0, 1 - (x.d - dmin) / (1.5 * h)) ** 2;
      if (c <= 0) continue;
      for (const [bone, w] of x.s.w0) acc.set(bone, (acc.get(bone) ?? 0) + c * w * (1 - x.t));
      for (const [bone, w] of x.s.w1) acc.set(bone, (acc.get(bone) ?? 0) + c * w * x.t);
    }
    const w = finishWeights([...acc.entries()].filter(([, v]) => v > 1e-6));
    cornerW.set(key, w);
    return w;
  };

  const meshes = new Map<string, MeshData>();
  const meshOf = (mat: string) => {
    if (!meshes.has(mat)) meshes.set(mat, emptyMesh());
    return meshes.get(mat)!;
  };
  // the six faces of a cube: normal, and its four corners (counter-clockwise seen from outside)
  const FACES: [V3, [number, number, number][]][] = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]],
    [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
    [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]],
    [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
    [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]],
  ];
  for (let x = 0; x < n[0]; x++)
    for (let y = 0; y < n[1]; y++)
      for (let z = 0; z < n[2]; z++) {
        const c = cells[idx(x, y, z)];
        if (c < 0) continue;
        const s = segs[cellSeg[idx(x, y, z)]];
        const mat = s.material;
        // the face is painted ON the head's cubes (like a voxel character's face texture), not built
        // from them: each corner gets its own spot on the face texture, so the eyes, brows and mouth
        // show at the texture's resolution, crisp, across the blocky head
        const headUv = s.head
          ? (P: V3): [number, number] => {
              const t = cellT[idx(x, y, z)];
              const v = sub(P, lerp3(s.c0, s.c1, t));
              const ang = Math.atan2(dot(v, lerp3(s.q0, s.q1, t)), dot(v, lerp3(s.p0, s.p1, t)));
              return [(((ang + Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1, Math.max(0, Math.min(1, 1 - (P[1] - s.head!.y0) / s.head!.h))];
            }
          : undefined;
        for (const [nrm, quad] of FACES) {
          const X = x + nrm[0];
          const Y = y + nrm[1];
          const Z = z + nrm[2];
          const outside = X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2] || cells[idx(X, Y, Z)] < 0;
          if (!outside) continue;
          const m = meshOf(mat);
          const base = m.positions.length / 3;
          const corners = quad.map(([i, j, k]) => [x + i, y + j, z + k] as [number, number, number]);
          const Ps = corners.map(([cx, cy, cz]) => [lo[0] + cx * h, lo[1] + cy * h, lo[2] + cz * h] as V3);
          let uvs = headUv ? Ps.map(headUv) : undefined;
          // a face quad across the seam at the back of the head: unwrap it (the texture repeats)
          if (uvs && Math.max(...uvs.map((q) => q[0])) - Math.min(...uvs.map((q) => q[0])) > 0.5) uvs = uvs.map(([u, v]) => [u < 0.5 ? u + 1 : u, v]);
          for (const [ci, [cx, cy, cz]] of corners.entries()) {
            const P = Ps[ci];
            m.positions.push(...P);
            m.normals.push(...nrm);
            // fabric patterns keep their scale in metres; the face texture is painted across the head
            m.uvs.push(...(uvs ? uvs[ci] : [(P[0] + P[2]) / 0.3, P[1] / 0.3]));
            const [jj, ww] = weightsAt(cx, cy, cz);
            m.joints.push(...jj);
            m.weights.push(...ww);
          }
          m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
  return meshes;
}
