/**
 * The Natural set: new versions of clips that move more like people do, alongside the originals
 * (which stay exactly as they were).
 *
 * What makes them different from the hand-keyed originals:
 * - Motion flows through its keys (a monotone cubic spline) instead of easing to a stop at every key.
 * - Each foot has its own timeline (where it is, how it's pitched, when it leaves and lands), and
 *   the legs are solved with IK, so the two legs move at their own pace, a planted foot never slides
 *   or sinks, and a foot rolls over its ball (push-off) or its heel (heel strike) like a real one.
 * - The hips, spine, head and each arm have their own timelines too, slightly out of step.
 */
import type { Clip, Pose } from './anim';
import { worldPose } from './anim';
import { solveLeg } from './ik';
import { DEG, qChain, qMul, qNorm, qRotate, qx, qy, qz, QI, Quat, V3 } from './math';

const nlerp = (a: Quat, b: Quat, w: number): Quat => {
  const sgn = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qNorm([a[0] + (sgn * b[0] - a[0]) * w, a[1] + (sgn * b[1] - a[1]) * w, a[2] + (sgn * b[2] - a[2]) * w, a[3] + (sgn * b[3] - a[3]) * w]);
};
import type { Skeleton } from './skeleton';

/** keys: [[t, value], ...] sorted by t */
export type Keys = [number, number][];

/**
 * monotone cubic (Fritsch–Carlson) through the keys: smooth, keeps moving through each key, and
 * never overshoots between two keys (a foot keyed at floor height stays at floor height)
 */
export function spline(k: Keys, t: number): number {
  const n = k.length;
  if (t <= k[0][0]) return k[0][1];
  if (t >= k[n - 1][0]) return k[n - 1][1];
  let i = 0;
  while (t > k[i + 1][0]) i++;
  const slope = (j: number) => (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0]);
  const tangent = (j: number) => {
    if (j === 0 || j === n - 1) return 0; // ends start and finish at rest
    const a = slope(j - 1);
    const b = slope(j);
    if (a * b <= 0) return 0;
    // harmonic mean of the neighbouring slopes, weighted by interval lengths
    const h0 = k[j][0] - k[j - 1][0];
    const h1 = k[j + 1][0] - k[j][0];
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const [t0, v0] = k[i];
  const [t1, v1] = k[i + 1];
  const h = t1 - t0;
  const s = (t - t0) / h;
  const m0 = tangent(i) * h;
  const m1 = tangent(i + 1) * h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * m1;
}

/** a track: keys, or a function of time (for gaits, where a foot's ground speed must be exact) */
export type Track = Keys | ((t: number) => number);

/** one foot's timeline; all distances in metres from the foot's rest spot, angles in degrees */
export interface FootKeys {
  /** sideways (toward the character's own side = outward) and forward position of the foot */
  x: Track;
  z: Track;
  /** pitch: + rolls up onto the ball (heel up, toes on the floor / pointed), − onto the heel (toes up) */
  pitch: Track;
  /** how far the foot is drawn up beyond a straight leg when the hips are higher than it can reach (air) */
  tuck: Track;
  /** extra lift off the floor even where the leg could reach it (a step) */
  lift?: Track;
  /** 1 while the foot carries weight on the floor (only used when the hips find their own height) */
  plant?: Track;
  /** turn of the foot about the vertical, pivoting on its ball (deg, + toes toward the character's left) */
  yaw?: Track;
  /** turn of the knee's direction about the vertical, away from the pelvis's forward (deg; kicks) */
  kneeYaw?: Track;
  /** 0..1: the foot points along the shin (toes extended, as in a kick) instead of its own pitch */
  point?: Track;
}

export interface BodyKeys {
  /** hips offset from rest (m) and turn (deg); without hy, the hips find their own height (autoHips) */
  hx: Track;
  hy?: Track;
  hz: Track;
  hPitch?: Track;
  hRoll?: Track;
  hYaw?: Track;
  spine: Track;
  chest?: Track;
  head: Track;
  headYaw?: Track;
  headRoll?: Track;
  spineRoll?: Track;
  spineYaw?: Track;
  /** each arm: a direction in the body's frame (x outward, y up, z forward) and elbow bend (or left to `post`) */
  arms?: { L: ArmKeys; R: ArmKeys };
  /**
   * the hips find their own height: as high as the planted feet let them (minus this knee bend,
   * in metres), and never higher than hy if it's given. This is what makes a walk rise over the
   * standing leg and dip between steps, the way legs actually move a body.
   */
  autoHips?: { bend: Track };
}
export interface ArmKeys {
  x: Track;
  y: Track;
  z: Track;
  elbow: Track;
}

export interface NaturalCtx {
  sk: Skeleton;
  armTo?: (s: number, D: V3, elbow: number, twist?: number) => [Quat, Quat];
  legLen: number;
}

/** keys that wrap around (a loop), so the motion flows across the loop point too */
function periodic(k: Keys, T: number): (t: number) => number {
  const n = k.length;
  // the last key repeats the first (at T); extend by two keys each way, shifted by a period
  const core = k[n - 1][0] >= T - 1e-9 ? k.slice(0, -1) : k;
  const m = core.length;
  const ext: Keys = [];
  for (let i = m - 2; i < m; i++) if (i >= 0) ext.push([core[i][0] - T, core[i][1]]);
  ext.push(...core);
  for (let i = 0; i < Math.min(3, m); i++) ext.push([core[i][0] + T, core[i][1]]);
  return (t: number) => spline(ext, ((t % T) + T) % T);
}

/**
 * a clip from body and per-foot timelines: the body is posed, then each leg is solved so its foot
 * is where its timeline says — on the floor, rolled over its ball or heel, or in the air.
 */
export function footClip(ctx: NaturalCtx, name: string, duration: number, body: BodyKeys, feet: { L: FootKeys; R: FootKeys }, extra: Partial<Clip> = {}, post?: (pose: Pose, t: number) => void): Clip {
  const { sk, armTo } = ctx;
  const loop = !!extra.loop;
  const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
  const legs = (['L', 'R'] as const).map((s) => {
    const S = s === 'L' ? 'Left' : 'Right';
    const ankle = rest.pos[sk.index[`${S}Foot`]];
    const ball = rest.pos[sk.index[`${S}Toes`]];
    const footRot = rest.rot[sk.index[`${S}Foot`]];
    const fl = Math.max(0.02, ball[2] - ankle[2]);
    const heel: V3 = [ankle[0], ball[1], ankle[2] - 0.45 * fl];
    const thigh = sk.bones[sk.index[`${S}LowerLeg`]].world;
    const hipJ = sk.bones[sk.index[`${S}UpperLeg`]].world;
    const foot = sk.bones[sk.index[`${S}Foot`]].world;
    const reach = Math.hypot(thigh[0] - hipJ[0], thigh[1] - hipJ[1], thigh[2] - hipJ[2]) + Math.hypot(foot[0] - thigh[0], foot[1] - thigh[1], foot[2] - thigh[2]);
    return { s, S, side: (s === 'L' ? 1 : -1) as 1 | -1, ankle, ball, heel, footRot, reach: 0.9995 * reach };
  });
  // every track evaluated the same way: functions as they are, keys on the (wrapping) spline
  const cache = new Map<Keys, (t: number) => number>();
  const v = (k: Track | undefined, t: number): number => {
    if (!k) return 0;
    if (typeof k === 'function') return k(t);
    let f = cache.get(k);
    if (!f) {
      f = loop ? periodic(k, duration) : (tt: number) => spline(k, tt);
      cache.set(k, f);
    }
    return f(t);
  };

  /** the body (everything but the legs) at time t, with the hips at height hy */
  const posed = (t: number, hy: number): Pose => {
    const rot: Record<string, Quat> = {};
    rot.Hips = qChain(qy(v(body.hYaw, t) * DEG), qx(v(body.hPitch, t) * DEG), qz(v(body.hRoll, t) * DEG));
    const sp = v(body.spine, t);
    rot.Spine = qChain(qy(v(body.spineYaw, t) * 0.6 * DEG), qx(sp * DEG), qz(v(body.spineRoll, t) * 0.6 * DEG));
    rot.Chest = qChain(qy(v(body.spineYaw, t) * 0.4 * DEG), qx((body.chest ? v(body.chest, t) : sp * 0.4) * DEG), qz(v(body.spineRoll, t) * 0.4 * DEG));
    rot.Head = qChain(qy(v(body.headYaw, t) * DEG), qx(v(body.head, t) * DEG), qz(v(body.headRoll, t) * DEG));
    for (const [s, sgn] of [['L', 1], ['R', -1]] as const) {
      if (!body.arms || !armTo) break;
      const a = body.arms[s];
      const [u, l] = armTo(sgn, [sgn * v(a.x, t), v(a.y, t), v(a.z, t)], v(a.elbow, t));
      const S = s === 'L' ? 'Left' : 'Right';
      rot[`${S}UpperArm`] = u;
      rot[`${S}LowerArm`] = l;
    }
    return { rot, hips: [v(body.hx, t), hy, v(body.hz, t)] };
  };
  /** where a foot's timeline puts its ankle on the floor (before the legs' reach is considered) */
  const footTarget = (L: (typeof legs)[number], t: number) => {
    const f = feet[L.s];
    const p = v(f.pitch, t);
    const off: V3 = [L.side * v(f.x, t), 0, v(f.z, t)];
    const pivot = p >= 0 ? L.ball : L.heel;
    // turning pivots on the ball of the foot; rolling on the ball or the heel
    const yaw = v(f.yaw, t);
    const q = yaw ? qMul(qy(yaw * DEG), qx(p * DEG)) : qx(p * DEG);
    const r = qRotate(q, [L.ankle[0] - pivot[0], L.ankle[1] - pivot[1], L.ankle[2] - pivot[2]]);
    let base = pivot;
    if (yaw && p < 0) {
      // on the heel: the turn still pivots about the ball's spot (where the foot was)
      const b = qRotate(qy(yaw * DEG), [pivot[0] - L.ball[0], 0, pivot[2] - L.ball[2]]);
      base = [L.ball[0] + b[0], pivot[1], L.ball[2] + b[2]];
    }
    const target: V3 = [base[0] + r[0] + off[0], base[1] + r[1] + v(f.lift, t), base[2] + r[2] + off[2]];
    return { p, q, target };
  };

  // hips that find their own height: sampled once, smoothed, then looked up
  let hyTable: Float64Array | undefined;
  const N = Math.max(60, Math.ceil(duration * 120));
  const autoHy = (): Float64Array => {
    const raw = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * duration;
      const keyed = body.hy ? v(body.hy, t) : Infinity;
      const wp = worldPose(sk, posed(t, 0));
      let lim = Infinity;
      for (const L of legs) {
        if (v(feet[L.s].plant, t) < 0.5) continue;
        const { target } = footTarget(L, t);
        const H = wp.pos[sk.index[`${L.S}UpperLeg`]];
        const dxz = Math.hypot(target[0] - H[0], target[2] - H[2]);
        // the highest the hip joint can be with this foot on its spot, relative to now (hy = 0)
        lim = Math.min(lim, target[1] + Math.sqrt(Math.max(0, L.reach * L.reach - dxz * dxz)) - H[1]);
      }
      const y = Math.min(keyed, lim - v(body.autoHips!.bend, t));
      raw[i] = Number.isFinite(y) ? y : 0;
    }
    // smooth (a gentle ~30 ms blur), but never above what the planted feet allow
    const out = new Float64Array(N + 1);
    const r = Math.max(1, Math.round((0.03 / duration) * N));
    for (let i = 0; i <= N; i++) {
      let sum = 0;
      let w = 0;
      for (let j = -2 * r; j <= 2 * r; j++) {
        let k = i + j;
        if (loop) k = ((k % N) + N) % N;
        else k = Math.max(0, Math.min(N, k));
        const g = Math.exp(-(j * j) / (2 * r * r));
        sum += raw[k] * g;
        w += g;
      }
      out[i] = Math.min(sum / w, raw[i]);
    }
    if (loop) out[N] = out[0];
    return out;
  };
  const hipsY = (t: number): number => {
    if (!body.autoHips) return v(body.hy, t);
    hyTable ??= autoHy();
    const x = Math.max(0, Math.min(1, t / duration)) * N;
    const i = Math.min(N - 1, Math.floor(x));
    return hyTable[i] + (hyTable[i + 1] - hyTable[i]) * (x - i);
  };

  return {
    name,
    duration,
    loop: false,
    ...extra,
    sample: (t) => {
      const pose = posed(t, hipsY(t));
      const rot = pose.rot;
      const wp = worldPose(sk, pose);
      for (const L of legs) {
        const f = feet[L.s];
        // the foot on the floor at its spot, rolled about its ball (p > 0) or heel (p < 0)
        const { p, q, target } = footTarget(L, t);
        // where the hips can't reach that far down, the foot hangs from a (nearly) straight leg,
        // drawn up by its tuck: this is what lifts it off the floor at take-off and sets it down
        const H = wp.pos[sk.index[`${L.S}UpperLeg`]];
        const dxz = Math.hypot(target[0] - H[0], target[2] - H[2]);
        const lowest = H[1] - Math.sqrt(Math.max(0, L.reach * L.reach - dxz * dxz));
        const ground = target[1] - v(f.lift, t);
        target[1] = Math.max(target[1], lowest + v(f.tuck, t));
        // the solver assumes straight-down leg bones; ours lean a little, so nudge the aim by
        // whatever it misses by until the ankle lands where it should
        const fw = qMul(q, L.footRot);
        let aim: V3 = [...target];
        for (let it = 0; it < 4; it++) {
          solveLeg(sk, pose, L.side, aim, fw, rot, v(f.kneeYaw, t));
          const got = worldPose(sk, pose).pos[sk.index[`${L.S}Foot`]];
          const e: V3 = [target[0] - got[0], target[1] - got[1], target[2] - got[2]];
          if (Math.hypot(e[0], e[1], e[2]) < 2e-4) break;
          aim = [aim[0] + e[0], aim[1] + e[1], aim[2] + e[2]];
        }
        // toes stay flat on the floor while the heel is up, and point with the foot once it's off
        const up = target[1] - ground;
        const c = Math.max(0, Math.min(1, 1 - up / (0.08 * ctx.legLen)));
        if (p > 0) rot[`${L.S}Toes`] = qx(-p * c * DEG);
        // a kicking foot points along the shin
        const pt = Math.max(0, Math.min(1, v(f.point, t)));
        if (pt > 0) {
          rot[`${L.S}Foot`] = nlerp(rot[`${L.S}Foot`], qx(55 * DEG), pt);
          rot[`${L.S}Toes`] = nlerp(rot[`${L.S}Toes`] ?? QI, qx(20 * DEG), pt);
        }
      }
      post?.(pose, t);
      return pose;
    },
  };
}

/** ballistic flight: hip heights sampled from a parabola between take-off and landing */
export function flight(t0: number, t1: number, y0: number, y1: number, n = 6): Keys {
  const T = t1 - t0;
  const g = 9.81;
  // y(t) = y0 + v0 τ − g τ²/2 with y(T) = y1
  const v0 = (y1 - y0 + (g * T * T) / 2) / T;
  const out: Keys = [];
  for (let i = 1; i < n; i++) {
    const tau = (i / n) * T;
    out.push([t0 + tau, y0 + v0 * tau - (g * tau * tau) / 2]);
  }
  return out;
}

/**
 * The natural jumps: an in-place vertical jump and a standing long jump. The legs work out of step
 * (one heel leaves first, one foot lands first), the flight is ballistic, and the landing soaks up
 * the fall over the distance the speed needs, overshoots a little and settles with a small step.
 */
export function naturalJumps(ctx: NaturalCtx): Clip[] {
  const L = ctx.legLen;
  const still = (v: number): Keys => [[0, v]];

  // ── JumpNatural: straight up, in place
  const up = (): Clip => {
    const T = 1.85;
    const tOffL = 0.575;
    const tOffR = 0.6;
    const tLandR = 0.97;
    const hTake = 0.035 * L; // hips at take-off, legs straight and up on the toes
    const body: BodyKeys = {
      hx: [[0, 0], [0.4, -0.012], [0.58, 0], [1.0, 0.006], [1.2, -0.01], [1.45, -0.016], [1.62, 0.004], [T, 0]],
      hy: [[0, 0], [0.12, -0.02 * L], [0.42, -0.26 * L], [0.5, -0.2 * L], [tOffL, hTake], ...flight(tOffL, tLandR, hTake, 0.02 * L), [tLandR, 0.02 * L], [1.08, -0.2 * L], [1.17, -0.27 * L], [1.32, -0.16 * L], [1.5, -0.04 * L], [1.62, -0.05 * L], [T, 0]],
      hz: [[0, 0], [0.42, -0.07 * L], [tOffL, 0.01 * L], [0.8, 0.02 * L], [1.17, -0.02 * L], [1.45, 0.01 * L], [T, 0]],
      hPitch: [[0, 0], [0.42, 8], [tOffL, -3], [0.8, 2], [1.17, 7], [1.5, 2], [T, 0]],
      hRoll: [[0, 0], [0.42, 2.5], [0.6, -1], [0.85, 1.5], [1.17, -2.5], [1.45, 2], [1.65, -0.8], [T, 0]],
      hYaw: [[0, 0], [0.42, -3], [0.7, 2], [1.17, 4], [1.6, -1], [T, 0]],
      spine: [[0, 0], [0.42, 26], [tOffL, 2], [0.8, -2], [1.0, 5], [1.17, 15], [1.4, 7], [1.62, 3], [T, 0]],
      chest: [[0, 0], [0.42, 10], [0.6, -2], [1.17, 5], [1.5, 2], [T, 0]],
      spineRoll: [[0, 0], [0.42, -2], [0.8, 1.5], [1.17, 3], [1.5, -1.5], [T, 0]],
      spineYaw: [[0, 0], [0.42, 4], [0.75, -3], [1.17, -5], [1.6, 1], [T, 0]],
      head: [[0, 0], [0.42, -20], [0.62, -4], [0.85, 6], [1.17, -16], [1.45, -4], [T, 0]],
      arms: {
        // the left arm swings a touch earlier and higher; the right lags and opens wider on landing
        L: {
          x: [[0, 0.3], [0.4, 0.22], [0.62, 0.25], [0.85, 0.42], [1.1, 0.55], [1.45, 0.35], [T, 0.3]],
          y: [[0, -0.95], [0.38, -0.55], [0.6, 0.75], [0.8, 0.45], [1.0, -0.05], [1.17, -0.25], [1.45, -0.75], [T, -0.95]],
          z: [[0, 0.05], [0.38, -0.8], [0.6, 0.55], [0.8, 0.6], [1.0, 0.6], [1.17, 0.75], [1.45, 0.25], [T, 0.05]],
          elbow: [[0, 10], [0.38, 12], [0.6, 25], [0.9, 35], [1.17, 40], [1.5, 18], [T, 10]],
        },
        R: {
          x: [[0, 0.3], [0.44, 0.2], [0.66, 0.28], [0.9, 0.5], [1.12, 0.7], [1.5, 0.38], [T, 0.3]],
          y: [[0, -0.95], [0.44, -0.6], [0.66, 0.6], [0.86, 0.35], [1.04, -0.1], [1.2, -0.15], [1.52, -0.8], [T, -0.95]],
          z: [[0, 0.05], [0.44, -0.75], [0.66, 0.6], [0.86, 0.55], [1.06, 0.5], [1.22, 0.55], [1.52, 0.15], [T, 0.05]],
          elbow: [[0, 10], [0.44, 15], [0.66, 20], [0.9, 30], [1.2, 48], [1.55, 15], [T, 10]],
        },
      },
    };
    const feet = {
      // the left takes off first and lands a beat after the right, a little ahead and wider; then
      // it steps back under the hips
      L: {
        x: [[0, 0], [0.9, 0], [1.0, 0.03], [1.55, 0.03], [1.75, 0]] as Keys,
        z: [[0, 0], [0.75, 0], [1.0, 0.07], [1.55, 0.07], [1.75, 0]] as Keys,
        pitch: [[0, 0], [0.38, 0], [0.5, 24], [tOffL, 38], [0.75, 34], [0.93, 20], [1.04, 14], [1.12, 0], [1.55, 0], [1.62, 8], [1.72, 2], [T, 0]] as Keys,
        tuck: [[0, 0], [0.56, 0], [0.63, 0.07 * L], [0.78, 0.14 * L], [0.93, 0.08 * L], [1.0, 0.025 * L], [1.04, 0], [T, 0]] as Keys,
        lift: [[0, 0], [1.55, 0], [1.64, 0.035 * L], [1.75, 0], [T, 0]] as Keys,
      },
      R: {
        x: still(0),
        z: [[0, 0], [0.75, 0], [0.97, -0.02], [T, -0.02 + 0.02]] as Keys,
        pitch: [[0, 0], [0.42, 0], [0.53, 18], [tOffR, 50], [0.7, 40], [0.78, 26], [0.93, 14], [tLandR, 10], [1.05, 0], [T, 0]] as Keys,
        tuck: [[0, 0], [tOffR + 0.02, 0], [0.7, 0.04 * L], [0.82, 0.1 * L], [0.93, 0.02 * L], [tLandR, 0], [T, 0]] as Keys,
      },
    };
    return footClip(ctx, 'JumpNatural', T, body, feet, { info: { natural: 'yes', height: 0.2 } });
  };

  // ── JumpForwardNatural: a standing long jump that lands heel-first and steps through
  const forward = (): Clip => {
    const T = 2.1;
    const D = 1.35 * L; // where the feet land
    const tOffL = 0.66;
    const tOffR = 0.685;
    const tLandL = 1.12;
    const tLandR = 1.15;
    const hTake = 0.0;
    const body: BodyKeys = {
      hx: [[0, 0], [0.45, 0.01], [0.7, 0], [1.15, -0.01], [1.35, 0.015], [1.65, -0.02], [1.85, 0.005], [T, 0]],
      hy: [[0, 0], [0.15, 0.005 * L], [0.48, -0.3 * L], [0.58, -0.22 * L], [tOffL, hTake], ...flight(tOffL, tLandL, hTake, -0.12 * L, 7), [tLandL, -0.12 * L], [1.24, -0.33 * L], [1.32, -0.36 * L], [1.5, -0.22 * L], [1.72, -0.07 * L], [1.88, -0.03 * L], [T, 0]],
      hz: [[0, 0], [0.15, 0.03 * L], [0.48, -0.1 * L], [0.58, 0.04 * L], [tOffL, 0.18 * L], [tLandL, D - 0.32 * L], [1.32, D - 0.04 * L], [1.55, D + 0.06 * L], [1.8, D + 0.02 * L], [T, D]],
      hPitch: [[0, 0], [0.48, 14], [tOffL, 0], [0.9, -4], [1.12, 2], [1.32, 12], [1.6, 5], [T, 0]],
      hRoll: [[0, 0], [0.48, 1.5], [0.7, -1.5], [1.12, 2], [1.35, -3], [1.6, 2.5], [1.85, -0.5], [T, 0]],
      hYaw: [[0, 0], [0.48, 3], [0.75, -3], [1.15, 4], [1.45, -6], [1.75, 2], [T, 0]],
      spine: [[0, 0], [0.15, -4], [0.48, 34], [tOffL, 12], [0.9, 20], [1.12, 22], [1.32, 24], [1.55, 12], [1.8, 4], [T, 0]],
      chest: [[0, 0], [0.48, 12], [0.7, 0], [1.32, 7], [1.7, 2], [T, 0]],
      spineRoll: [[0, 0], [0.48, -2], [0.85, 2], [1.3, 3], [1.6, -2], [T, 0]],
      spineYaw: [[0, 0], [0.48, -3], [0.8, 3], [1.3, -4], [1.6, 5], [1.9, -1], [T, 0]],
      head: [[0, 0], [0.15, 4], [0.48, -24], [0.7, -14], [0.95, -6], [1.32, -26], [1.6, -10], [T, 0]],
      arms: {
        // a pre-swing forward, a big swing back, then both drive forward and up; out wide for balance
        L: {
          x: [[0, 0.3], [0.15, 0.2], [0.48, 0.2], [0.7, 0.22], [1.0, 0.3], [1.3, 0.5], [1.6, 0.4], [T, 0.3]],
          y: [[0, -0.95], [0.15, -0.3], [0.46, -0.45], [0.68, 0.6], [0.9, 0.45], [1.12, 0.35], [1.32, 0.25], [1.65, -0.55], [T, -0.95]],
          z: [[0, 0.05], [0.15, 0.85], [0.46, -0.85], [0.68, 0.75], [0.9, 0.9], [1.12, 0.9], [1.32, 0.8], [1.65, 0.3], [T, 0.05]],
          elbow: [[0, 10], [0.15, 20], [0.46, 8], [0.68, 20], [1.0, 30], [1.32, 35], [1.7, 15], [T, 10]],
        },
        R: {
          x: [[0, 0.3], [0.18, 0.22], [0.5, 0.18], [0.73, 0.25], [1.05, 0.35], [1.35, 0.62], [1.65, 0.42], [T, 0.3]],
          y: [[0, -0.95], [0.18, -0.35], [0.5, -0.5], [0.72, 0.5], [0.95, 0.4], [1.15, 0.3], [1.36, 0.15], [1.7, -0.6], [T, -0.95]],
          z: [[0, 0.05], [0.18, 0.8], [0.5, -0.8], [0.72, 0.7], [0.95, 0.85], [1.15, 0.85], [1.36, 0.65], [1.7, 0.2], [T, 0.05]],
          elbow: [[0, 10], [0.18, 22], [0.5, 10], [0.72, 18], [1.05, 32], [1.36, 42], [1.72, 14], [T, 10]],
        },
      },
    };
    const feet = {
      // both push off (left a beat first), swing forward through the air, reach out heel-first;
      // the left lands a little further, and the right steps up beside it to stand
      L: {
        x: [[0, 0], [tOffL, 0], [tLandL, 0.02], [T, 0.02 - 0.02]] as Keys,
        z: [[0, 0], [tOffL, 0], [0.8, 0.3 * L], [0.95, 0.85 * L], [tLandL, D + 0.04 * L], [1.6, D + 0.04 * L], [1.85, D], [T, D]] as Keys,
        pitch: [[0, 0], [0.45, 0], [0.58, 26], [tOffL, 38], [0.8, 30], [0.98, -2], [tLandL, -16], [1.2, 0], [1.6, 0], [1.7, 6], [1.85, 0], [T, 0]] as Keys,
        tuck: [[0, 0], [tOffL - 0.02, 0], [0.72, 0.08 * L], [0.78, 0.16 * L], [0.92, 0.26 * L], [1.04, 0.1 * L], [tLandL, 0], [T, 0]] as Keys,
        lift: [[0, 0], [1.62, 0], [1.72, 0.025 * L], [1.85, 0], [T, 0]] as Keys,
      },
      R: {
        x: [[0, 0], [tOffR, 0], [tLandR, -0.03], [1.5, -0.03], [1.85, 0], [T, 0]] as Keys,
        z: [[0, 0], [tOffR, 0], [0.82, 0.26 * L], [0.97, 0.8 * L], [tLandR, D - 0.05 * L], [1.42, D - 0.05 * L], [1.68, D], [T, D]] as Keys,
        pitch: [[0, 0], [0.48, 0], [0.6, 20], [tOffR, 50], [0.75, 40], [0.84, 26], [1.0, -4], [tLandR, -12], [1.22, 0], [1.4, 0], [1.48, 22], [1.6, 8], [1.68, 0], [T, 0]] as Keys,
        tuck: [[0, 0], [tOffR + 0.02, 0], [0.8, 0.14 * L], [0.95, 0.24 * L], [1.07, 0.08 * L], [tLandR, 0], [T, 0]] as Keys,
        lift: [[0, 0], [1.44, 0], [1.56, 0.06 * L], [1.68, 0], [T, 0]] as Keys,
      },
    };
    return footClip(ctx, 'JumpForwardNatural', T, body, feet, { travel: [0, 0, D], info: { natural: 'yes', length: D } });
  };

  return [up(), forward()];
}

// ───────────────────────────────────────────────────── gaits

/** minimum-jerk 0 → 1 (zero speed and acceleration at both ends): how a swinging foot travels */
const minJerk = (s: number) => (s <= 0 ? 0 : s >= 1 ? 1 : s * s * s * (10 - 15 * s + 6 * s * s));
const frac = (x: number) => x - Math.floor(x);

export interface GaitFoot {
  /** cycle length (s) and where in the cycle this foot strikes (0..1) */
  period: number;
  offset: number;
  /** share of the cycle the foot is on the floor */
  stance: number;
  /** ground covered per cycle (m) and where the foot lands, ahead of its rest spot (m) */
  travel: number;
  strikeZ: number;
  /** pitch over the cycle, from the strike (phase 0) — wraps */
  pitch: Keys;
  /** how high the foot is carried mid-swing (m), and how early in the swing it peaks (0..1) */
  lift: number;
  liftPeak: number;
  /** sideways offset (m, outward) */
  x?: number;
}

/**
 * one foot of an in-place gait (like Run, the game supplies the speed): planted from the strike,
 * sliding back at exactly the ground speed (so it doesn't skate), then swung forward along a
 * minimum-jerk path to land again
 */
export function gaitFoot(g: GaitFoot): FootKeys {
  const v = g.travel / g.period;
  const ph = (t: number) => frac(t / g.period - g.offset);
  const pitch = periodic(g.pitch, 1);
  return {
    x: () => g.x ?? 0,
    z: (t) => {
      const u = ph(t);
      const G = u <= g.stance ? 0 : g.travel * minJerk((u - g.stance) / (1 - g.stance));
      return g.strikeZ + G - v * u * g.period;
    },
    pitch: (t) => pitch(ph(t)),
    tuck: () => 0,
    lift: (t) => {
      const u = ph(t);
      if (u <= g.stance) return 0;
      const s = (u - g.stance) / (1 - g.stance);
      // rises quickly, comes down gently onto the heel
      const k = s < g.liftPeak ? Math.sin((Math.PI / 2) * (s / g.liftPeak)) : Math.cos((Math.PI / 2) * ((s - g.liftPeak) / (1 - g.liftPeak)));
      return g.lift * k * k;
    },
    plant: (t) => (ph(t) <= g.stance ? 1 : 0),
  };
}

/** a smooth periodic wave: amplitude a, peak at phase p0 (cycles), for a cycle of `period` seconds */
const wave = (period: number, a: number, p0: number, harmonic = 1) => (t: number) => a * Math.cos(2 * Math.PI * harmonic * (t / period - p0));

/** a walk-or-run gait (in place, like Run) */
export interface GaitOpts {
  P: number;
  stance: number;
  travel: number;
  strike: number;
  lift: number;
  liftPeak: number;
  bend: number;
  run: boolean;
}

/**
 * walking and running: one gait builder, different numbers. `tweak` may change the body and feet
 * before the clip is built (a dribble's touches, a jog's posture).
 */
export function gaitClip(ctx: NaturalCtx, name: string, o: GaitOpts, tweak?: (body: BodyKeys, feet: { L: FootKeys; R: FootKeys }) => void, extra: Partial<Clip> = {}): Clip {
  const L = ctx.legLen;
  {
    const { P } = o;
    // the right leg is a hair shorter in stride and a touch late: nobody is perfectly even
    const foot = (offset: number, k: number, x: number): FootKeys =>
      gaitFoot({
        period: P,
        offset,
        stance: o.stance,
        travel: o.travel,
        strikeZ: o.strike * k,
        x,
        lift: o.lift * k,
        liftPeak: o.liftPeak,
        pitch: o.run
          ? [[0, -6], [0.05, 0], [0.14, 4], [o.stance - 0.08, 22], [o.stance, 50], [o.stance + 0.12, 60], [0.62, 30], [0.85, 0], [0.95, -8], [1, -6]]
          : [[0, -16], [0.07, -4], [0.12, 0], [o.stance - 0.2, 0], [o.stance - 0.06, 18], [o.stance, 38], [o.stance + 0.1, 30], [0.8, 0], [0.92, -10], [1, -16]],
      });
    const feet = { L: foot(0, 1, o.run ? -0.01 : 0), R: foot(0.505, 0.97, o.run ? -0.005 : 0.004) };
    // the left foot strikes at phase 0, the right at ~0.5; left stance is centred at stance/2
    const mid = o.stance / 2;
    const a = o.run ? 1.6 : 1;
    const body: BodyKeys = {
      // weight over the standing foot, pelvis dropping on the swing side and turning with the leg
      hx: (t) => (o.run ? 0.008 : 0.018) * L * Math.cos(2 * Math.PI * (t / P - mid)),
      hz: o.run ? () => 0.04 * L : () => 0.0,
      hRoll: wave(P, o.run ? 3 : 4, mid - 0.05),
      hYaw: wave(P, (o.run ? 9 : 6), 0.5),
      hPitch: (t) => (o.run ? 8 : 3) + 1.2 * Math.cos(2 * Math.PI * 2 * (t / P - 0.05)),
      // the shoulders turn against the hips; the head stays level
      spineYaw: (t) => -2.0 * (o.run ? 9 : 6) * Math.cos(2 * Math.PI * (t / P - 0.5)),
      spineRoll: wave(P, -2.2, mid),
      spine: (t) => (o.run ? 8 : 2) + (o.run ? 2.5 : 1.2) * Math.cos(2 * Math.PI * 2 * (t / P - 0.08)),
      chest: () => (o.run ? 4 : 1),
      head: (t) => (o.run ? -10 : -4) - (o.run ? 2 : 1) * Math.cos(2 * Math.PI * 2 * (t / P - 0.1)),
      headYaw: (t) => 0.6 * (o.run ? 9 : 6) * Math.cos(2 * Math.PI * (t / P - 0.5)),
      headRoll: wave(P, 1.5, mid + 0.05),
      hy: o.run ? (t) => -0.05 * L + 0.045 * L * Math.cos(2 * Math.PI * 2 * (t / P - o.stance - 0.08)) : undefined,
      autoHips: { bend: () => o.bend * L },
      arms: {
        // each arm swings with the opposite leg, a little late, the forward swing more bent
        L: {
          x: () => (o.run ? 0.25 : 0.2),
          y: (t) => (o.run ? -0.75 : -0.97) + (o.run ? 0.12 : 0.06) * Math.max(0, Math.cos(2 * Math.PI * (t / P - 0.55))),
          z: (t) => (o.run ? 0.1 : 0.04) + (o.run ? 0.55 : 0.5) * a * 0.62 * Math.cos(2 * Math.PI * (t / P - 0.55)),
          elbow: (t) => (o.run ? 82 : 14) + (o.run ? 14 : 12) * Math.max(0, Math.cos(2 * Math.PI * (t / P - 0.55))),
        },
        R: {
          x: () => (o.run ? 0.26 : 0.21),
          y: (t) => (o.run ? -0.75 : -0.97) + (o.run ? 0.12 : 0.06) * Math.max(0, Math.cos(2 * Math.PI * (t / P - 0.06))),
          z: (t) => (o.run ? 0.1 : 0.05) + (o.run ? 0.5 : 0.42) * a * 0.62 * Math.cos(2 * Math.PI * (t / P - 0.06)),
          elbow: (t) => (o.run ? 86 : 16) + (o.run ? 12 : 10) * Math.max(0, Math.cos(2 * Math.PI * (t / P - 0.06))),
        },
      },
    };
    tweak?.(body, feet);
    return footClip(ctx, name, P, body, feet, { loop: true, info: { natural: 'yes', inPlace: 'like Run: the game moves the character', speed: o.travel / P }, ...extra });
  }
}

/**
 * The natural everyday set: an idle with the weight on one leg, a walk and a run whose hips ride on
 * the legs, and a landing from a drop.
 */
export function naturalMoves(ctx: NaturalCtx): Clip[] {
  const L = ctx.legLen;

  // ── IdleNatural: weight on one leg, then the other; breathing, small looks, arms hanging loose
  const idle = (): Clip => {
    const T = 8;
    const breath = (t: number) => Math.sin((2 * Math.PI * t) / 4); // 4 s breaths, two per loop
    const shift: Keys = [[0, -1], [2.8, -1], [3.9, 1], [6.8, 1], [7.7, -1], [T, -1]]; // −1 right leg, +1 left
    const sh = periodic(shift, T);
    const body: BodyKeys = {
      hx: (t) => 0.028 * L * sh(t) + 0.002 * L * Math.sin((2 * Math.PI * t) / (8 / 3)),
      hz: (t) => 0.006 * L * Math.sin((2 * Math.PI * t) / 8),
      // the hip over the standing leg rises, the other side drops (its knee relaxes)
      hRoll: (t) => 3.5 * sh(t),
      hYaw: (t) => -3 * sh(t) + 0.8 * Math.sin((2 * Math.PI * t) / 4),
      hPitch: () => 2,
      spine: (t) => 1 + 0.6 * breath(t),
      chest: (t) => -1 - 1.2 * breath(t),
      spineRoll: (t) => -2.6 * sh(t),
      spineYaw: (t) => 2 * sh(t),
      head: (t) => -2 + 1.5 * Math.sin((2 * Math.PI * t) / 8) - 0.5 * breath(t),
      headYaw: [[0, 0], [1.2, 0], [1.8, 14], [3.0, 12], [3.6, -2], [5.2, -4], [5.8, -16], [6.6, -14], [7.3, 0], [T, 0]],
      headRoll: (t) => 1.5 * sh(t),
      autoHips: { bend: () => 0.004 * L },
      arms: {
        // hanging, swaying a beat behind the hips
        L: { x: (t) => 0.2 - 0.03 * sh(t - 0.4), y: () => -0.98, z: (t) => 0.04 + 0.02 * Math.sin((2 * Math.PI * (t - 0.5)) / 8), elbow: (t) => 12 + 2 * breath(t) },
        R: { x: (t) => 0.22 + 0.03 * sh(t - 0.5), y: () => -0.98, z: (t) => 0.03 + 0.02 * Math.sin((2 * Math.PI * (t - 0.7)) / 8), elbow: (t) => 16 + 2 * breath(t) },
      },
    };
    const still = (x: number, z: number, pitch = 0): FootKeys => ({ x: () => x, z: () => z, pitch: () => pitch, tuck: () => 0, plant: () => 1 });
    // a relaxed stance: left foot a little forward, right a little wider
    return footClip(ctx, 'IdleNatural', T, body, { L: still(0.005, 0.025 * L), R: still(0.02, -0.015 * L) }, { loop: true, info: { natural: 'yes' } });
  };

  // walk: ~1.1 m/s for a 0.9 m leg, 1.1 s cycle, feet ±0.4 leg lengths around the hips
  const walk = gaitClip(ctx, 'WalkNatural', { P: 1.1, stance: 0.62, travel: 1.3 * L, strike: 0.4 * L, lift: 0.07 * L, liftPeak: 0.4, bend: 0.012, run: false });
  // run: ~3.2 m/s, 0.72 s cycle, the foot lands just ahead and leaves far behind, heel kicks up
  const run = gaitClip(ctx, 'RunNatural', { P: 0.72, stance: 0.33, travel: 2.3 * L, strike: 0.27 * L, lift: 0.34 * L, liftPeak: 0.42, bend: 0.05, run: true });

  // ── LandNatural: dropping from about a metre: feet first, one before the other, a deep
  // absorb, a hand-out balance, then small steps back under the hips
  const land = (): Clip => {
    const T = 2.0;
    const tL = 0.12; // the right foot touches at 0.1, the left at 0.12
    const body: BodyKeys = {
      hx: [[0, 0], [0.1, -0.01], [0.35, 0.01], [0.7, -0.012], [1.1, 0.015], [1.4, -0.01], [1.75, 0.003], [T, 0]],
      hy: [[0, 0.42 * L], [0.04, 0.24 * L], [0.1, 0.02 * L], [0.2, -0.3 * L], [0.32, -0.43 * L], [0.42, -0.45 * L], [0.7, -0.33 * L], [1.0, -0.12 * L], [1.3, -0.04 * L], [1.55, -0.03 * L], [T, 0]],
      hz: [[0, 0.02 * L], [0.12, 0], [0.32, -0.04 * L], [0.6, 0.02 * L], [1.0, 0.01 * L], [T, 0]],
      hPitch: [[0, -4], [0.1, 0], [0.32, 14], [0.6, 12], [1.0, 4], [T, 0]],
      hRoll: [[0, 2], [0.1, -3], [0.35, 2], [0.75, -2], [1.15, 3], [1.45, -2], [1.8, 0.5], [T, 0]],
      hYaw: [[0, -4], [0.3, 3], [0.8, -4], [1.3, 3], [1.7, -1], [T, 0]],
      spine: [[0, -6], [0.1, 0], [0.32, 26], [0.5, 22], [0.8, 12], [1.2, 4], [T, 0]],
      chest: [[0, -3], [0.32, 10], [0.8, 4], [T, 0]],
      spineRoll: [[0, -3], [0.25, 3], [0.6, -2], [1.0, 2], [1.5, -1], [T, 0]],
      spineYaw: [[0, 5], [0.3, -4], [0.8, 4], [1.3, -2], [T, 0]],
      head: [[0, 8], [0.1, 2], [0.3, -22], [0.6, -16], [1.0, -6], [T, 0]],
      headYaw: [[0, 0], [0.5, -4], [1.1, 6], [1.6, 0], [T, 0]],
      arms: {
        // up and out while falling, then out and forward for balance, the left a little higher
        L: {
          x: [[0, 0.75], [0.12, 0.7], [0.35, 0.55], [0.8, 0.4], [1.3, 0.28], [T, 0.3]],
          y: [[0, 0.35], [0.12, 0.1], [0.35, 0.1], [0.7, -0.25], [1.2, -0.8], [T, -0.95]],
          z: [[0, 0.2], [0.12, 0.45], [0.35, 0.7], [0.8, 0.45], [1.3, 0.1], [T, 0.05]],
          elbow: [[0, 20], [0.3, 30], [0.8, 35], [1.4, 15], [T, 10]],
        },
        R: {
          x: [[0, 0.7], [0.15, 0.75], [0.4, 0.62], [0.9, 0.42], [1.4, 0.3], [T, 0.3]],
          y: [[0, 0.25], [0.15, 0.0], [0.4, -0.05], [0.8, -0.4], [1.3, -0.85], [T, -0.95]],
          z: [[0, 0.15], [0.15, 0.4], [0.4, 0.55], [0.9, 0.35], [1.4, 0.08], [T, 0.05]],
          elbow: [[0, 25], [0.35, 38], [0.9, 30], [1.5, 14], [T, 10]],
        },
      },
    };
    const feet = {
      // landed wide and a little split; the left steps in, then the right
      L: {
        x: [[0, 0.06], [tL, 0.06], [1.05, 0.06], [1.3, 0.0], [T, 0]] as Keys,
        z: [[0, 0.06 * L], [tL, 0.06 * L], [1.05, 0.06 * L], [1.3, 0.0], [T, 0]] as Keys,
        pitch: [[0, 26], [tL, 18], [0.22, 0], [1.05, 0], [1.12, 10], [1.24, 3], [1.3, 0], [T, 0]] as Keys,
        tuck: [[0, 0.12 * L], [0.06, 0.06 * L], [tL, 0], [T, 0]] as Keys,
        lift: [[0, 0], [1.05, 0], [1.17, 0.04 * L], [1.3, 0], [T, 0]] as Keys,
      },
      R: {
        x: [[0, 0.05], [0.1, 0.05], [1.35, 0.05], [1.6, 0], [T, 0]] as Keys,
        z: [[0, -0.03 * L], [0.1, -0.03 * L], [1.35, -0.03 * L], [1.6, 0], [T, 0]] as Keys,
        pitch: [[0, 22], [0.1, 14], [0.2, 0], [1.35, 0], [1.42, 10], [1.54, 3], [1.6, 0], [T, 0]] as Keys,
        tuck: [[0, 0.08 * L], [0.05, 0.03 * L], [0.1, 0], [T, 0]] as Keys,
        lift: [[0, 0], [1.35, 0], [1.47, 0.035 * L], [1.6, 0], [T, 0]] as Keys,
      },
    };
    return footClip(ctx, 'LandNatural', T, body, feet, { info: { natural: 'yes', dropHeight: 1.0, touchdown: 0.1 } });
  };

  return [idle(), walk, run, land()];
}
