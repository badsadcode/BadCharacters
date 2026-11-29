/**
 * The torso as it really is: measured from the character's own mesh (clothes, armour, belly and the
 * Boxy style's corners included), so animations can keep the arms out of it.
 *
 * For each torso bone (Hips, Spine, Chest, UpperChest) the vertices that follow it are sliced by
 * height and angle around the bone's vertical axis; each cell keeps the outermost radius. A point is
 * inside the body when it's closer to that axis than the outline at its height and angle.
 */
import { worldPose } from './anim';
import type { Pose } from './anim';
import { add, norm, qRotate, Quat, scale, sub, V3 } from './math';
import { solveArm } from './hold';
import type { Skeleton } from './skeleton';
import type { MeshData } from './loft';

const inv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

const TORSO = ['Hips', 'Spine', 'Chest', 'UpperChest'];
const ANG = 24;
const YBINS = 6;

interface BoneProfile {
  bone: number;
  y0: number;
  y1: number;
  /** [ybin][anglebin] the torso's radius (distance from the bone's vertical axis) */
  r: number[][];
}
export interface TorsoProfile {
  bones: BoneProfile[];
}

/**
 * Measure the torso from the mesh at rest: every vertex that mostly follows a torso bone (and not
 * an arm, the neck or a leg) adds to that bone's outline, sliced by height and angle.
 */
export function torsoProfile(sk: Skeleton, meshes: MeshData[]): TorsoProfile {
  const tIdx = TORSO.map((n) => sk.index[n]);
  const armBones = new Set(sk.bones.map((b, i) => (/(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const pts: V3[][] = tIdx.map(() => []);
  const shoulders = ['LeftUpperArm', 'RightUpperArm'].map((n) => sk.bones[sk.index[n]].world);
  const capR = sk.dims.upperArmR * 2.2;
  for (const m of meshes) {
    const n = m.positions.length / 3;
    for (let v = 0; v < n; v++) {
      let best = -1;
      let bw = 0;
      let arm = 0;
      for (let k = 0; k < 4; k++) {
        const j = m.joints[v * 4 + k];
        const w = m.weights[v * 4 + k];
        if (armBones.has(j)) arm += w;
        if (w > bw) {
          bw = w;
          best = j;
        }
      }
      const ti = tIdx.indexOf(best);
      if (ti < 0 || arm > 0.15) continue;
      // the shoulder caps belong to the arms' swing, not the torso: an upper arm hanging beside
      // the chest is touching it, not inside it
      const px = m.positions[v * 3];
      const py = m.positions[v * 3 + 1];
      const pz = m.positions[v * 3 + 2];
      if (shoulders.some((c) => Math.hypot(px - c[0], py - c[1], pz - c[2]) < capR)) continue;
      const b = sk.bones[best].world;
      pts[ti].push([m.positions[v * 3] - b[0], m.positions[v * 3 + 1] - b[1], m.positions[v * 3 + 2] - b[2]]);
    }
  }
  const bones: BoneProfile[] = [];
  tIdx.forEach((bi, ti) => {
    const P = pts[ti];
    if (P.length < 8) return;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of P) {
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    const r = Array.from({ length: YBINS }, () => new Array(ANG).fill(0));
    for (const p of P) {
      const yb = Math.min(YBINS - 1, Math.floor(((p[1] - y0) / Math.max(1e-6, y1 - y0)) * YBINS));
      const ab = angBin(p[0], p[2]);
      r[yb][ab] = Math.max(r[yb][ab], Math.hypot(p[0], p[2]));
    }
    // slices with no vertices in them (between two rings of the mesh): blend the nearest filled ones
    const filled = r.map((row) => row.some((x) => x > 0));
    for (let y = 0; y < YBINS; y++) {
      if (filled[y]) continue;
      let lo = y - 1;
      while (lo >= 0 && !filled[lo]) lo--;
      let hi = y + 1;
      while (hi < YBINS && !filled[hi]) hi++;
      for (let a = 0; a < ANG; a++) {
        const A = lo >= 0 ? r[lo][a] : r[hi]?.[a] ?? 0;
        const B = hi < YBINS ? r[hi][a] : A;
        const f = lo >= 0 && hi < YBINS ? (y - lo) / (hi - lo) : 0;
        r[y][a] = A + (B - A) * f;
      }
    }
    // fill empty cells from their neighbours around the slice
    for (const row of r)
      for (let pass = 0; pass < ANG && row.some((x) => x === 0) && row.some((x) => x > 0); pass++)
        for (let a = 0; a < ANG; a++) if (row[a] === 0) row[a] = Math.max(row[(a + 1) % ANG], row[(a + ANG - 1) % ANG]) * 0.999;
    bones.push({ bone: bi, y0, y1, r });
  });
  return { bones };
}

const angBin = (x: number, z: number) => {
  const a = Math.atan2(x, z);
  return ((Math.round((a / (2 * Math.PI)) * ANG) % ANG) + ANG) % ANG;
};

/** how deep a ball sinks into the torso and which way is out (world); d 0 if clear */
export function sinkDir(prof: TorsoProfile, wp: ReturnType<typeof worldPose>, p: V3, rad: number): { d: number; n: V3 } {
  let best = { d: 0, n: [0, 0, 1] as V3 };
  for (const b of prof.bones) {
    const q = qRotate(inv(wp.rot[b.bone]), sub(p, wp.pos[b.bone]));
    if (q[1] < b.y0 || q[1] > b.y1) continue;
    const yb = Math.min(YBINS - 1, Math.floor(((q[1] - b.y0) / Math.max(1e-6, b.y1 - b.y0)) * YBINS));
    const r = Math.hypot(q[0], q[2]);
    const d = b.r[yb][angBin(q[0], q[2])] + rad - r;
    if (d > best.d) best = { d, n: qRotate(wp.rot[b.bone], r > 1e-6 ? [q[0] / r, 0, q[2] / r] : [0, 0, 1]) };
  }
  return best;
}

/** how deep a ball (centre p, radius rad) sinks into the torso, 0 if clear */
export function sink(prof: TorsoProfile, wp: ReturnType<typeof worldPose>, p: V3, rad: number): number {
  let worst = 0;
  for (const b of prof.bones) {
    const q = qRotate(inv(wp.rot[b.bone]), sub(p, wp.pos[b.bone]));
    if (q[1] < b.y0 || q[1] > b.y1) continue;
    const yb = Math.min(YBINS - 1, Math.floor(((q[1] - b.y0) / Math.max(1e-6, b.y1 - b.y0)) * YBINS));
    const R = b.r[yb][angBin(q[0], q[2])];
    worst = Math.max(worst, R + rad - Math.hypot(q[0], q[2]));
  }
  return worst;
}

/** the arm as a few balls: [point, radius] */
export function armBalls(sk: Skeleton, S: string, sh: V3, el: V3, wr: V3): [V3, number][] {
  const d = sk.dims;
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  void S;
  return [
    [lerp(sh, el, 0.6), d.upperArmR * 0.85],
    [lerp(sh, el, 0.85), d.elbowR * 0.9],
    [el, d.elbowR * 0.9],
    [lerp(el, wr, 0.3), d.foreArmR * 0.85],
    [lerp(el, wr, 0.6), d.foreArmR * 0.8],
    [lerp(el, wr, 0.85), d.wristR * 0.9],
  ];
}

/** the deepest any part of one arm sinks into the torso in this pose */
export function armSink(sk: Skeleton, prof: TorsoProfile, pose: Pose, side: 1 | -1, wp = worldPose(sk, pose)): number {
  const S = side > 0 ? 'Left' : 'Right';
  const sh = wp.pos[sk.index[`${S}UpperArm`]];
  const el = wp.pos[sk.index[`${S}LowerArm`]];
  const wr = wp.pos[sk.index[`${S}Hand`]];
  return Math.max(0, ...armBalls(sk, S, sh, el, wr).map(([p, r]) => sink(prof, wp, p, r)));
}



/**
 * Re-solve one arm (wrist and hand angle fixed) so it keeps out of the torso: the deeper it would
 * sink, the more its elbow bends toward the body's surface normal where it sinks. A smooth blend,
 * never a jump, so consecutive frames stay consecutive; a few passes, since each turn can bring
 * another part of the arm close. `pole` is the elbow direction the clip asked for (world, not
 * mirrored). `rot` is changed in place.
 */
export function elbowRoom(sk: Skeleton, prof: TorsoProfile, pose: Pose, side: 1 | -1, wrist: V3, hand: Quat, pole: V3) {
  const S = side > 0 ? 'Left' : 'Right';
  let was = norm(pole);
  for (let pass = 0; pass < 3; pass++) {
    const now = worldPose(sk, pose);
    let deep = { d: 0, n: [0, 0, 1] as V3 };
    for (const [p, r] of armBalls(sk, S, now.pos[sk.index[`${S}UpperArm`]], now.pos[sk.index[`${S}LowerArm`]], now.pos[sk.index[`${S}Hand`]])) {
      const x = sinkDir(prof, now, p, r);
      if (x.d > deep.d) deep = x;
    }
    const w = Math.min(1, deep.d / (0.04 * sk.dims.H));
    if (w <= 0) break;
    was = norm(add(scale(was, 1 - w), scale(deep.n, w)));
    solveArm(sk, pose, side, wrist, hand, pose.rot, [was[0] * side, was[1], was[2]]);
  }
}
