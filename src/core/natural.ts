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
import { DEG, qChain, qMul, qRotate, qx, qy, qz, Quat, V3 } from './math';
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

/** one foot's timeline; all distances in metres from the foot's rest spot, angles in degrees */
export interface FootKeys {
  /** sideways (toward the character's own side = outward) and forward position of the foot */
  x: Keys;
  z: Keys;
  /** pitch: + rolls up onto the ball (heel up, toes on the floor / pointed), − onto the heel (toes up) */
  pitch: Keys;
  /** how far the foot is drawn up beyond a straight leg when the hips are higher than it can reach (air) */
  tuck: Keys;
  /** extra lift off the floor even where the leg could reach it (a step) */
  lift?: Keys;
}

export interface BodyKeys {
  /** hips offset from rest (m) and turn (deg) */
  hx: Keys;
  hy: Keys;
  hz: Keys;
  hPitch?: Keys;
  hRoll?: Keys;
  hYaw?: Keys;
  spine: Keys;
  chest?: Keys;
  head: Keys;
  spineRoll?: Keys;
  spineYaw?: Keys;
  /** each arm: a direction in the body's frame (x outward, y up, z forward) and elbow bend */
  arms: { L: ArmKeys; R: ArmKeys };
}
export interface ArmKeys {
  x: Keys;
  y: Keys;
  z: Keys;
  elbow: Keys;
}

export interface NaturalCtx {
  sk: Skeleton;
  armTo: (s: number, D: V3, elbow: number, twist?: number) => [Quat, Quat];
  legLen: number;
}

/**
 * a clip from body and per-foot timelines: the body is posed, then each leg is solved so its foot
 * is where its timeline says — on the floor, rolled over its ball or heel, or in the air.
 */
export function footClip(ctx: NaturalCtx, name: string, duration: number, body: BodyKeys, feet: { L: FootKeys; R: FootKeys }, extra: Partial<Clip> = {}): Clip {
  const { sk, armTo } = ctx;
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
  const v = (k: Keys | undefined, t: number) => (k ? spline(k, t) : 0);
  return {
    name,
    duration,
    loop: false,
    ...extra,
    sample: (t) => {
      const rot: Record<string, Quat> = {};
      rot.Hips = qChain(qy(v(body.hYaw, t) * DEG), qx(v(body.hPitch, t) * DEG), qz(v(body.hRoll, t) * DEG));
      const sp = v(body.spine, t);
      rot.Spine = qChain(qy(v(body.spineYaw, t) * 0.6 * DEG), qx(sp * DEG), qz(v(body.spineRoll, t) * 0.6 * DEG));
      rot.Chest = qChain(qy(v(body.spineYaw, t) * 0.4 * DEG), qx((body.chest ? v(body.chest, t) : sp * 0.4) * DEG), qz(v(body.spineRoll, t) * 0.4 * DEG));
      rot.Head = qx(v(body.head, t) * DEG);
      for (const [s, sgn] of [['L', 1], ['R', -1]] as const) {
        const a = body.arms[s];
        const [u, l] = armTo(sgn, [sgn * v(a.x, t), v(a.y, t), v(a.z, t)], v(a.elbow, t));
        const S = s === 'L' ? 'Left' : 'Right';
        rot[`${S}UpperArm`] = u;
        rot[`${S}LowerArm`] = l;
      }
      const pose: Pose = { rot, hips: [v(body.hx, t), v(body.hy, t), v(body.hz, t)] };
      const wp = worldPose(sk, pose);
      for (const L of legs) {
        const f = feet[L.s];
        const p = v(f.pitch, t);
        // the foot on the floor at its spot, rolled about its ball (p > 0) or heel (p < 0)
        const off: V3 = [L.side * v(f.x, t), 0, v(f.z, t)];
        const pivot = p >= 0 ? L.ball : L.heel;
        const q = qx(p * DEG);
        const r = qRotate(q, [L.ankle[0] - pivot[0], L.ankle[1] - pivot[1], L.ankle[2] - pivot[2]]);
        const target: V3 = [pivot[0] + r[0] + off[0], pivot[1] + r[1] + v(f.lift, t), pivot[2] + r[2] + off[2]];
        // where the hips can't reach that far down, the foot hangs from a (nearly) straight leg,
        // drawn up by its tuck: this is what lifts it off the floor at take-off and sets it down
        const H = wp.pos[sk.index[`${L.S}UpperLeg`]];
        const dxz = Math.hypot(target[0] - H[0], target[2] - H[2]);
        const lowest = H[1] - Math.sqrt(Math.max(0, L.reach * L.reach - dxz * dxz));
        const ground = target[1];
        target[1] = Math.max(ground, lowest + v(f.tuck, t));
        // the solver assumes straight-down leg bones; ours lean a little, so nudge the aim by
        // whatever it misses by until the ankle lands where it should
        const fw = qMul(q, L.footRot);
        let aim: V3 = [...target];
        for (let it = 0; it < 4; it++) {
          solveLeg(sk, pose, L.side, aim, fw, rot);
          const got = worldPose(sk, pose).pos[sk.index[`${L.S}Foot`]];
          const e: V3 = [target[0] - got[0], target[1] - got[1], target[2] - got[2]];
          if (Math.hypot(e[0], e[1], e[2]) < 2e-4) break;
          aim = [aim[0] + e[0], aim[1] + e[1], aim[2] + e[2]];
        }
        // toes stay flat on the floor while the heel is up, and point with the foot once it's off
        const up = target[1] - ground;
        const c = Math.max(0, Math.min(1, 1 - up / (0.08 * ctx.legLen)));
        if (p > 0) rot[`${L.S}Toes`] = qx(-p * c * DEG);
      }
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
