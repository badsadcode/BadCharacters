/**
 * Walk moods: one gait engine with personality settings, so a character can walk old, tired,
 * injured, sneaky, drunk, confident, heavy, scared, happy or sad, plus idles to match. Every mood is
 * a handful of numbers on top of the same walk the character already has (same skeleton, same
 * stride length for its legs), so they all blend with each other and with Walk in an engine.
 */
import type { Clip, Pose } from './anim';
import { DEG, qChain, Quat, qx, qy, qz, V3 } from './math';
import type { Skeleton } from './skeleton';

const TAU = Math.PI * 2;
const sin = Math.sin;
const cos = Math.cos;
const pos = (x: number) => Math.max(0, x);

export interface MoodKit {
  sk: Skeleton;
  arm: (s: number, elev: number, swing: number, elbow: number, twist?: number) => [Quat, Quat];
  leg: (thigh: number, knee: number, foot: number) => [Quat, Quat, Quat];
  setArms: (rot: Record<string, Quat>, l: [Quat, Quat], r: [Quat, Quat]) => void;
  setLegs: (rot: Record<string, Quat>, l: [Quat, Quat, Quat], r: [Quat, Quat, Quat]) => void;
  /** hanging arm elevation that clears this body */
  hang: number;
  legLen: number;
  thighLen: number;
  shinLen: number;
  /** the character's own Walk cycle time */
  walkT: number;
  chunky: boolean;
}

/** a mood: numbers on top of the plain walk (all optional; 0 / unset = like Walk) */
export interface Mood {
  /** cycle time × the character's walk */
  speed: number;
  /** thigh swing (deg), knee lift (deg), arm swing (deg), elbow bend (deg) */
  thigh: number;
  knee: number;
  arm: number;
  elbow: number;
  /** forward lean of the spine (deg), head bob (× leg length) */
  lean: number;
  bob: number;
  /** knees stay bent by this much (deg): sneaking, old age */
  crouch?: number;
  /** feet stay low: shuffling (0 … 1) */
  shuffle?: number;
  /** side-to-side roll of the hips / torso (deg) */
  sway?: number;
  /** extra shoulder counter-twist (deg) */
  twist?: number;
  /** head pitch down (deg, negative = chin up) */
  head?: number;
  /** slow look around (deg of yaw) */
  scan?: number;
  /** shoulders hunched up (deg) */
  shrug?: number;
  /** arms held out from the body (deg) and forward (deg) */
  armsOut?: number;
  armsFwd?: number;
  /** drunk: lateral weave of the whole body (× leg length) and wobble (deg) */
  weave?: number;
  wobble?: number;
  /** a limp on the right leg (0 … 1): short, stiff steps on it, the body dipping onto the good one */
  limp?: number;
  /** cycles per loop (2 for moods with slower layers: weave, scan) */
  cycles?: number;
}

export const MOODS: Record<string, Mood> = {
  Old: { speed: 1.4, thigh: 14, knee: 34, arm: 7, elbow: 18, lean: 16, bob: 0.008, crouch: 16, shuffle: 0.5, head: 6, shrug: 4, sway: 2 },
  Tired: { speed: 1.3, thigh: 17, knee: 38, arm: 12, elbow: 5, lean: 8, bob: 0.014, shuffle: 0.6, head: 16, sway: 4, twist: 2 },
  Injured: { speed: 1.25, thigh: 18, knee: 42, arm: 10, elbow: 14, lean: 6, bob: 0.02, limp: 1, head: 6 },
  Sneak: { speed: 1.5, thigh: 22, knee: 58, arm: 5, elbow: 105, lean: 18, bob: 0.006, crouch: 48, armsFwd: 6, armsOut: 8, scan: 18, head: -6, cycles: 2 },
  Drunk: { speed: 1.2, thigh: 20, knee: 48, arm: 26, elbow: 8, lean: 4, bob: 0.025, sway: 7, armsOut: 14, weave: 0.09, wobble: 9, cycles: 2 },
  Confident: { speed: 0.95, thigh: 26, knee: 52, arm: 26, elbow: 16, lean: -3, bob: 0.03, twist: 9, head: -7, armsOut: 5, sway: 3 },
  Heavy: { speed: 1.2, thigh: 18, knee: 40, arm: 14, elbow: 20, lean: 2, bob: 0.03, sway: 8, armsOut: 12, crouch: 6 },
  Scared: { speed: 0.85, thigh: 18, knee: 46, arm: 6, elbow: 115, lean: 10, bob: 0.012, crouch: 18, shrug: 9, armsFwd: 4, scan: 24, cycles: 2 },
  Happy: { speed: 0.9, thigh: 26, knee: 58, arm: 30, elbow: 22, lean: 0, bob: 0.05, head: -5, twist: 4 },
  Sad: { speed: 1.35, thigh: 15, knee: 34, arm: 4, elbow: 4, lean: 7, bob: 0.008, head: 22, shrug: -3, shuffle: 0.4 },
};

/** idles to go with the moods */
export const IDLE_MOODS: Record<string, { lean: number; head: number; crouch?: number; shrug?: number; sway?: number; swayHz?: number; breathe?: number; scan?: number; armsFwd?: number; armsOut?: number; elbow?: number; chestOut?: number; weight?: number }> = {
  Old: { lean: 16, head: 6, crouch: 10, shrug: 4, sway: 1.5, breathe: 1, elbow: 18 },
  Tired: { lean: 10, head: 18, sway: 2.5, breathe: 2.6, elbow: 5 },
  Nervous: { lean: 4, head: 0, shrug: 8, scan: 30, sway: 3, swayHz: 3, armsFwd: 4, elbow: 110, breathe: 1.4 },
  Confident: { lean: -4, head: -8, chestOut: 5, weight: 1, armsOut: 6, elbow: 10 },
  Drunk: { lean: 3, head: 6, sway: 9, swayHz: 1, armsOut: 10, elbow: 10, breathe: 1.2 },
  Sad: { lean: 8, head: 24, shrug: -3, elbow: 4, breathe: 0.8 },
};

export function moodClips(k: MoodKit): Clip[] {
  const { sk, arm, leg, setArms, setLegs, hang, legLen, thighLen, shinLen } = k;
  const d = sk.dims;
  const out: Clip[] = [];

  /** how far the hips sink when the knees stay bent by `crouch` (feet stay flat on the floor) */
  const stanceDrop = (crouch: number, th0 = 0, kn0 = 6) => {
    if (!crouch) return 0;
    const h = (th: number, kn: number) => thighLen * cos(th * DEG) + shinLen * cos((kn - th) * DEG);
    return h(th0, kn0) - h(th0 + crouch * 0.6, kn0 + crouch);
  };
  const gait = (ph: number, m: Mood, slow: number): Pose => {
    const rot: Record<string, Quat> = {};
    const crouch = m.crouch ?? 0;
    const shuffle = m.shuffle ?? 0;
    const limp = m.limp ?? 0;
    const L = (p: number, injured: boolean) => {
      // the injured leg: stiff knee, shorter swing
      const stiff = injured ? 1 - 0.65 * limp : 1;
      const th = m.thigh * (injured ? 1 - 0.3 * limp : 1) * sin(p) + crouch * 0.6;
      const swingPhase = pos(cos(p + 0.35));
      const knee = 6 + crouch + m.knee * stiff * (1 - 0.55 * shuffle) * swingPhase ** 1.6 + 8 * pos(sin(p - 0.6)) * (m.thigh / 25);
      const ground = (-12 * pos(sin(p)) + 14 * pos(-sin(p + 0.4))) * Math.min(1, m.thigh / 25) * (1 - 0.6 * shuffle);
      const shinPitch = knee - th;
      const ankleY = d.hipY - thighLen * cos(th * DEG) - shinLen * cos(shinPitch * DEG);
      const clearance = Math.max(0, ankleY - d.ankleY - 0.01 * legLen);
      const limit = Math.asin(Math.min(1, clearance / (0.6 * d.footLen))) / DEG;
      const pitch = Math.max(ground, Math.min(0.6 * shinPitch, limit));
      return leg(th, knee, -(th - knee + pitch));
    };
    // a limp: time runs faster through the injured leg's stance, so it bears weight briefly
    const warp = limp ? ph + 0.45 * limp * sin(ph) : ph;
    setLegs(rot, L(warp, false), L(warp + Math.PI, limp > 0));
    const armsOut = m.armsOut ?? 0;
    const armsFwd = m.armsFwd ?? 0;
    const a = (p: number, s: number) => arm(s, hang + 4 + armsOut, armsFwd - m.arm * (s < 0 && limp ? 0.5 : 1) * sin(p), m.elbow + 10 * pos(-sin(p)));
    setArms(rot, a(warp, 1), a(warp + Math.PI, -1));
    const sway = m.sway ?? 0;
    const twist = 4 + (m.twist ?? 0);
    const wobble = (m.wobble ?? 0) * sin(slow + 0.7);
    // limp: the body dips and leans onto the good (left) leg while the right one carries weight
    const dip = limp * pos(sin(warp));
    rot.Hips = qChain(qy(6 * sin(ph) * DEG), qz((2.5 * sin(ph) + sway * sin(ph) + wobble * 0.5 + 5 * dip) * DEG));
    rot.Spine = qChain(qx(m.lean * 0.5 * DEG), qy(-twist * sin(ph) * DEG), qz((-sway * 0.6 * sin(ph) - wobble * 0.4 - 7 * dip) * DEG));
    rot.Chest = qChain(qx(m.lean * 0.5 * DEG), qy(-twist * sin(ph) * DEG));
    const shrug = m.shrug ?? 0;
    if (shrug) {
      rot.LeftShoulder = qz(shrug * DEG);
      rot.RightShoulder = qz(-shrug * DEG);
    }
    const scan = (m.scan ?? 0) * sin(slow);
    rot.Neck = qy((2 * sin(ph) + scan * 0.4) * DEG);
    rot.Head = qChain(qy(scan * 0.6 * DEG), qx((-m.lean * 0.6 + (m.head ?? 0)) * DEG), qz(wobble * 0.6 * DEG));
    const weave = (m.weave ?? 0) * legLen;
    // the stance leg (thigh 0.6·crouch forward, knee 6 + crouch) sets how far the hips sink
    const drop = stanceDrop(crouch) + 0.015 * legLen * dip;
    return { rot, hips: [weave * sin(slow), -m.bob * legLen * (0.5 + 0.5 * cos(2 * ph)) - drop, 0] as V3 };
  };

  for (const [name, m] of Object.entries(MOODS)) {
    const cycles = m.cycles ?? 1;
    const T = k.walkT * m.speed * cycles;
    out.push({
      name: `Walk${name}`,
      duration: T,
      loop: true,
      info: { mood: name, speedScale: Math.round((1 / m.speed) * 100) / 100 },
      sample: (t) => {
        const ph = (TAU * cycles * t) / T;
        return gait(ph, m, (TAU * t) / T);
      },
    });
  }

  // ── idles
  for (const [name, m] of Object.entries(IDLE_MOODS)) {
    const T = 3.6;
    out.push({
      name: `Idle${name}`,
      duration: T,
      loop: true,
      info: { mood: name },
      sample: (t) => {
        const ph = (TAU * t) / T;
        const rot: Record<string, Quat> = {};
        const br = (m.breathe ?? 1) * sin(ph * 2);
        const sway = (m.sway ?? 0) * sin(ph * (m.swayHz ?? 1));
        const crouch = m.crouch ?? 0;
        const w = m.weight ?? 0; // weight on one leg, hip out
        const elbow = m.elbow ?? 8;
        setArms(
          rot,
          arm(1, hang + 1.5 * sin(ph) + (m.armsOut ?? 0), (m.armsFwd ?? 0) + 3 + 2 * sin(ph), elbow + 2 * sin(ph)),
          arm(-1, hang + 1.5 * sin(ph + 0.4) + (m.armsOut ?? 0), (m.armsFwd ?? 0) + 3 + 2 * sin(ph + 0.4), elbow + 2 * sin(ph + 0.5)),
        );
        setLegs(rot, leg(2 + crouch * 0.6, 3 + crouch + 6 * w, 1 + crouch * 0.4), leg(-1 + crouch * 0.6, 2 + crouch, 1 + crouch * 0.4));
        rot.Hips = qz((1.2 * sin(ph) + sway + 4 * w) * DEG);
        rot.Spine = qChain(qx((m.lean * 0.55 + 1.2 * br) * DEG), qz((-sway * 0.6 - 3 * w) * DEG));
        rot.Chest = qx((m.lean * 0.3 - 1.5 * br - (m.chestOut ?? 0)) * DEG);
        rot.UpperChest = qx((-0.8 * br - (m.chestOut ?? 0) * 0.5) * DEG);
        if (m.shrug) {
          rot.LeftShoulder = qz((m.shrug + 0.5 * br) * DEG);
          rot.RightShoulder = qz(-(m.shrug + 0.5 * br) * DEG);
        }
        const scan = (m.scan ?? 0) * (sin(ph) * 0.7 + 0.3 * sin(ph * 3 + 1));
        rot.Neck = qy((4 * sin(ph * 0.5) + scan * 0.4) * DEG);
        rot.Head = qChain(qy((6 * sin(ph) + scan * 0.6) * DEG), qx((-m.lean * 0.5 + m.head + 2 * sin(ph * 2 + 1)) * DEG));
        const drop = stanceDrop(crouch, 2, 3);
        return { rot, hips: [0.01 * legLen * w, -0.004 * legLen * (1 + br) - drop, 0] };
      },
    });
  }
  return out;
}
