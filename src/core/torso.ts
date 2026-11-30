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
  /** the character's height, for scale */
  height: number;
  /**
   * how deep a hanging arm already sits in the side of the chest when standing still (the armpit
   * contact every body has): arm room only acts on sinking beyond this. Set by `idleFloor`.
   */
  floor: number;
}

/**
 * Measure the torso from the mesh at rest: every vertex that mostly follows a torso bone (and not
 * an arm, the neck or a leg) adds to that bone's outline, sliced by height and angle.
 */
export function torsoProfile(sk: Skeleton, meshes: MeshData[]): TorsoProfile {
  const tIdx = TORSO.map((n) => sk.index[n]);
  const armBones = new Set(sk.bones.map((b, i) => (/(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const pts: V3[][] = tIdx.map(() => []);
  const joints = tIdx.map((i) => sk.bones[i].world[1]);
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
      if (!tIdx.includes(best) || arm > 0.15) continue;
      // the shoulder caps belong to the arms' swing, not the torso: an upper arm hanging beside
      // the chest is touching it, not inside it
      const px = m.positions[v * 3];
      const py = m.positions[v * 3 + 1];
      const pz = m.positions[v * 3 + 2];
      if (shoulders.some((c) => Math.hypot(px - c[0], py - c[1], pz - c[2]) < capR)) continue;
      // sliced by HEIGHT: each torso bone covers from its own joint up to the next one (by weight,
      // the spine and chest would each own a single ring, leaving the waist and belly unmeasured)
      let ti = 0;
      while (ti + 1 < tIdx.length && py >= joints[ti + 1]) ti++;
      const b = sk.bones[tIdx[ti]].world;
      pts[ti].push([px - b[0], py - b[1], pz - b[2]]);
    }
  }
  const bones: BoneProfile[] = [];
  tIdx.forEach((bi, ti) => {
    const P = pts[ti];
    if (P.length < 8) return;
    // the slice runs from this joint to the next (the bottom one down to the lowest vertex, the
    // top one up to the highest), so the slices meet with no gaps between them
    let y0 = ti === 0 ? Infinity : 0;
    let y1 = ti === tIdx.length - 1 ? -Infinity : joints[ti + 1] - joints[ti];
    for (const p of P) {
      if (ti === 0) y0 = Math.min(y0, p[1]);
      if (ti === tIdx.length - 1) y1 = Math.max(y1, p[1]);
    }
    const r = Array.from({ length: YBINS }, () => new Array(ANG).fill(0));
    for (const p of P) {
      if (p[1] < y0 || p[1] > y1) continue;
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
  return { bones, height: sk.dims.H, floor: 0 };
}

const angBin = (x: number, z: number) => {
  const a = Math.atan2(x, z);
  return ((Math.round((a / (2 * Math.PI)) * ANG) % ANG) + ANG) % ANG;
};

/**
 * The torso's radius at height y and angle (x, z) in a bone's frame, read smoothly: blended
 * between the two nearest angle cells and the two nearest height slices (a staircase would make
 * whatever depends on it jump from frame to frame).
 */
function radiusAt(b: BoneProfile, y: number, x: number, z: number): number {
  const fy = Math.max(0, Math.min(YBINS - 1, ((y - b.y0) / Math.max(1e-6, b.y1 - b.y0)) * YBINS - 0.5));
  const y0 = Math.floor(fy);
  const y1 = Math.min(YBINS - 1, y0 + 1);
  const ty = fy - y0;
  const fa = (((Math.atan2(x, z) / (2 * Math.PI)) * ANG) % ANG + ANG) % ANG;
  const a0 = Math.floor(fa) % ANG;
  const a1 = (a0 + 1) % ANG;
  const ta = fa - Math.floor(fa);
  const row = (yy: number) => b.r[yy][a0] * (1 - ta) + b.r[yy][a1] * ta;
  return row(y0) * (1 - ty) + row(y1) * ty;
}

/** how deep a ball sinks into the torso and which way is out (world); d 0 if clear */
export function sinkDir(prof: TorsoProfile, wp: ReturnType<typeof worldPose>, p: V3, rad: number): { d: number; n: V3 } {
  // where two torso slices meet they're blended over a band either side of the joint (each slice
  // reads its own outline, so a hard switch would make the depth jump as an arm crosses the joint)
  const m = 0.025 * prof.height;
  const last = prof.bones.length - 1;
  const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  let sw = 0;
  let sd = 0;
  let wBest = 0;
  let n: V3 = [0, 0, 1];
  prof.bones.forEach((b, i) => {
    const q = qRotate(inv(wp.rot[b.bone]), sub(p, wp.pos[b.bone]));
    // (the very bottom and top fade the same way, to nothing: see the scale below)
    void last;
    const lo = smooth((q[1] - (b.y0 - m)) / (2 * m));
    const hi = 1 - smooth((q[1] - (b.y1 - m)) / (2 * m));
    const w = lo * hi;
    if (w <= 0) return;
    const r = Math.hypot(q[0], q[2]);
    sw += w;
    sd += w * (radiusAt(b, q[1], q[0], q[2]) + rad - r);
    if (w > wBest) {
      wBest = w;
      n = qRotate(wp.rot[b.bone], r > 1e-6 ? [q[0] / r, 0, q[2] / r] : [0, 0, 1]);
    }
  });
  // inside the torso the weights add up to 1; past its very top or bottom they fade to 0, and the
  // depth with them (no cliff where the measured body ends)
  const d = sw > 0 ? (sd / sw) * Math.min(1, sw) : 0;
  return d > 0 ? { d, n } : { d: 0, n };
}

/** how deep a ball (centre p, radius rad) sinks into the torso, 0 if clear */
export function sink(prof: TorsoProfile, wp: ReturnType<typeof worldPose>, p: V3, rad: number): number {
  return sinkDir(prof, wp, p, rad).d;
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
  const bones = [`${S}UpperArm`, `${S}LowerArm`, `${S}Hand`];
  const start = bones.map((b) => pose.rot[b]);
  const depth = () => {
    const now = worldPose(sk, pose);
    let deep = { d: 0, n: [0, 0, 1] as V3 };
    for (const [p, r] of armBalls(sk, S, now.pos[sk.index[`${S}UpperArm`]], now.pos[sk.index[`${S}LowerArm`]], now.pos[sk.index[`${S}Hand`]])) {
      const x = sinkDir(prof, now, p, r);
      if (x.d > deep.d) deep = x;
    }
    return deep;
  };
  const d0 = depth().d;
  let was = norm(pole);
  for (let pass = 0; pass < 3; pass++) {
    const deep = depth();
    const w = Math.min(1, (deep.d - prof.floor) / (0.04 * sk.dims.H));
    if (w <= 0) break;
    // a bend direction along the shoulder→wrist line is no direction at all (the elbow would
    // flip): an arm reaching straight out over the body lifts its elbow instead
    const sh = worldPose(sk, pose).pos[sk.index[`${S}UpperArm`]];
    const ax = norm(sub(wrist, sh));
    let n = deep.n;
    const along = n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2];
    if (Math.abs(along) > 0.8) {
      const upAlong = ax[1];
      n = norm([-ax[0] * upAlong, 1 - ax[1] * upAlong, -ax[2] * upAlong]);
    }
    const next = norm(add(scale(was, 1 - w), scale(n, w)));
    if (Math.abs(next[0] * ax[0] + next[1] * ax[1] + next[2] * ax[2]) > 0.9) break;
    was = next;
    solveArm(sk, pose, side, wrist, hand, pose.rot, [was[0] * side, was[1], was[2]]);
  }
  // never worse than doing nothing
  const d1 = depth().d;
  if (d1 > d0 + 1e-4) bones.forEach((b, i) => (pose.rot[b] = start[i]));
}


/** measure (and store in prof.floor) how deep the arms sit in the torso while standing still */
export function idleFloor(sk: Skeleton, prof: TorsoProfile, idle: { duration: number; sample: (t: number) => Pose }): number {
  let f = 0;
  for (let i = 0; i < 8; i++) {
    const p = idle.sample((i / 8) * idle.duration);
    f = Math.max(f, armSink(sk, prof, p, 1), armSink(sk, prof, p, -1));
  }
  prof.floor = f;
  return f;
}

/**
 * How far a hand placed at `palm` should come out of the body (world vector): as far as the fist,
 * or the bit of forearm just behind it (toward the shoulder), sinks beyond what standing still does,
 * and never more than a few centimetres.
 */
export function handRoom(sk: Skeleton, prof: TorsoProfile, wp: ReturnType<typeof worldPose>, palm: V3, shoulder: V3): V3 {
  const d = sk.dims;
  const gap = 0.012 * d.H;
  let best = sinkDir(prof, wp, palm, d.wristR * 1.3 + gap);
  // a point on the forearm 15% of the way back toward the shoulder moves 85% as far as the hand
  const fore = add(palm, scale(sub(shoulder, palm), 0.15));
  const f = sinkDir(prof, wp, fore, d.foreArmR * 0.85 + gap);
  if (f.d / 0.85 > best.d) best = { d: f.d / 0.85, n: f.n };
  const k = Math.min(0.06 * d.H, Math.max(0, best.d - prof.floor));
  return scale(best.n, k);
}
