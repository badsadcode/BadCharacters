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
      out.push({ c0: e0.c, c1: e1.c, ax, L, p0: r0.p, q0: r0.q, p1: r1.p, q1: r1.q, a0: e0.a, b0: e0.b, a1: e1.a, b1: e1.b, w0: r0.w, w1: r1.w, material: p.material, part: pi, domeStart: i === 0, domeEnd: i === p.rings.length - 2, head, lo, hi });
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
  return { d: past > 0 ? Math.max(dr, past - 0.5 * Math.min(a, b)) : dr, t, axis };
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
