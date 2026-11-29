/**
 * Hip and torso twist: in work and fighting clips (chopping, digging, sawing, rowing, sword swings…)
 * real people turn their hips and chest toward what the hands are doing instead of working with
 * the arms alone. This layer adds that turn on top of a finished clip:
 *
 *   1. Watch where the hands go in the original clip: their sideways angle around the chest, and
 *      how far one hand is ahead of the other (a saw stroke, a punch). The twist follows how those
 *      CHANGE during the clip (not their average), so a clip held off to one side isn't turned
 *      permanently, it only moves more.
 *   2. Turn the hips a little and the spine more, about the vertical; the head turns back part of
 *      the way so the eyes stay on the work.
 *   3. Put the hands and feet back exactly where the original clip had them (arm and leg IK), so
 *      tools, oars, grips and footing are untouched: only the body between them moves.
 *
 * Off (rc.mesh.bodyTwist === false) gives the clips exactly as they were. Walks and runs already
 * counter-rotate hips and shoulders in the gait itself, so they're not in the list.
 */
import { Clip, Pose, worldPose } from './anim';
import { DEG, qMul, qy, QI, Quat, V3 } from './math';
import type { Skeleton } from './skeleton';
import { solveArm } from './hold';
import { solveLeg } from './ik';
import { elbowRoom, type TorsoProfile } from './torso';

/** clips that get the twist, and how much of it (1 = full) */
export const TWIST_CLIPS: Record<string, number> = {
  // tools: the stroke swings the hips and shoulders
  AxeChop: 0.8,
  ShovelDig: 0.6,
  Saw: 2,
  Hammer: 2,
  PullStartCord: 0.8,
  // fighting: these already turn a little on their own, so a lighter touch
  SwordSlash: 0.6,
  SwordOverhead: 0.5,
  SwordThrust: 0.6,
  StaffThrust: 0.6,
  StaffSwing: 0.6,
  Punch: 0.35,
  PunchLeftHigh: 0.4,
  PunchLeftMid: 0.4,
  PunchLeftLow: 0.4,
  PunchRightHigh: 0.4,
  PunchRightMid: 0.4,
  PunchRightLow: 0.4,
  BowShoot: 0.5,
  // boats and fishing (the sweep oar's arms are already at full stretch: no room to turn)
  FishCast: 0.7,
  RaiseAnchor: 1.2,
  // camp and searching
  StirPot: 3,
  PourCan: 1,
  SearchHigh: 1.5,
};

/** the most the body turns, in degrees */
const MAX_TWIST = 14;
/** how much of the turn the hips take (the spine takes the rest) */
const HIP_SHARE = 0.35;
/** how much of the chest's turn the head turns back */
const HEAD_BACK = 0.4;

const SAMPLES = 24;

/** the raw "where are the hands going" signal of one pose, in degrees */
function handSignal(sk: Skeleton, pose: Pose): number {
  const wp = worldPose(sk, pose);
  const c = wp.pos[sk.index.UpperChest];
  const L = wp.pos[sk.index.LeftHand];
  const R = wp.pos[sk.index.RightHand];
  const mid: V3 = [(L[0] + R[0]) / 2 - c[0], 0, (L[2] + R[2]) / 2 - c[2]];
  const reach = sk.dims.upperArmLen + sk.dims.foreArmLen;
  // sideways angle of the hands around the chest, trusted as much as the hands are away from it
  const away = Math.min(1, Math.hypot(mid[0], mid[2]) / (0.5 * reach));
  const angle = (Math.atan2(mid[0], Math.max(0.05 * reach, mid[2])) / DEG) * away;
  // one hand ahead of the other: that shoulder comes forward (right hand ahead → turn left, +Y)
  const lead = ((R[2] - L[2]) / reach) * 25;
  return 0.5 * angle + lead;
}

export function twistClip(sk: Skeleton, clip: Clip, amount: number, torso?: TorsoProfile): Clip {
  let ref: number | undefined;
  const reference = () => {
    // looping clips twist about their average; one-shots start untwisted (no pop from the idle)
    if (!clip.loop) return handSignal(sk, clip.sample(0));
    let s = 0;
    for (let i = 0; i < SAMPLES; i++) s += handSignal(sk, clip.sample((i / SAMPLES) * clip.duration));
    return s / SAMPLES;
  };
  return {
    ...clip,
    sample: (t): Pose => {
      ref ??= reference();
      const p = clip.sample(t);
      let yaw = Math.max(-MAX_TWIST, Math.min(MAX_TWIST, amount * (handSignal(sk, p) - ref)));
      if (Math.abs(yaw) < 0.05) return p;
      const before = worldPose(sk, p);
      // turn less if an arm couldn't reach its hand's old place any more (a stretched arm on a shovel)
      for (let i = 0; i < 6 && !reachable(sk, p, before, yaw); i++) yaw *= 0.7;
      return turned(sk, p, before, yaw, torso);
    },
  };
}

/** arm length from shoulder joint to wrist */
const armReach = (sk: Skeleton, S: string) => {
  const B = (n: string) => sk.bones[sk.index[n]].world;
  const l = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return l(B(`${S}UpperArm`), B(`${S}LowerArm`)) + l(B(`${S}LowerArm`), B(`${S}Hand`));
};

/** can both hands still reach where they were after the body turns by `yaw`? */
function reachable(sk: Skeleton, p: Pose, before: ReturnType<typeof worldPose>, yaw: number): boolean {
  const now = worldPose(sk, { ...p, rot: turnBody(p.rot, yaw) });
  return ['Left', 'Right'].every((S) => {
    const h = before.pos[sk.index[`${S}Hand`]];
    const sh = now.pos[sk.index[`${S}UpperArm`]];
    return Math.hypot(h[0] - sh[0], h[1] - sh[1], h[2] - sh[2]) <= armReach(sk, S) * 0.995;
  });
}

/** the hips, spine and head turned by `yaw` degrees in total */
function turnBody(rot0: Record<string, Quat>, yaw: number): Record<string, Quat> {
  const rot: Record<string, Quat> = { ...rot0 };
  const turn = (bone: string, deg: number) => (rot[bone] = qMul(qy(deg * DEG), rot[bone] ?? QI));
  const hip = yaw * HIP_SHARE;
  const up = yaw - hip;
  turn('Hips', hip);
  turn('Spine', up * 0.4);
  turn('Chest', up * 0.35);
  turn('UpperChest', up * 0.25);
  turn('Neck', -yaw * HEAD_BACK * 0.5);
  turn('Head', -yaw * HEAD_BACK * 0.5);
  return rot;
}

/** the turned pose with the feet and hands put back where they were */
function turned(sk: Skeleton, p: Pose, before: ReturnType<typeof worldPose>, yaw: number, torso?: TorsoProfile): Pose {
  const at = (n: string) => before.pos[sk.index[n]];
  const rotOf = (n: string) => before.rot[sk.index[n]];
  const rot = turnBody(p.rot, yaw);
  const pose: Pose = { ...p, rot };
  // feet stay on the ground where they were, hands stay on what they hold
  for (const side of [1, -1] as const) {
    const S = side > 0 ? 'Left' : 'Right';
    solveLeg(sk, pose, side, at(`${S}Foot`), rotOf(`${S}Foot`), rot);
  }
  const now = worldPose(sk, pose);
  for (const side of [1, -1] as const) {
    const S = side > 0 ? 'Left' : 'Right';
    // keep the elbow on the side it was (solveArm mirrors x by side)
    const e = at(`${S}LowerArm`);
    const sh = now.pos[sk.index[`${S}UpperArm`]];
    const dir: V3 = [(e[0] - sh[0]) * side, e[1] - sh[1], e[2] - sh[2]];
    solveArm(sk, pose, side, at(`${S}Hand`), rotOf(`${S}Hand`), rot, dir);
    // with arm room: the turned torso mustn't swing into the arm
    if (torso) elbowRoom(sk, torso, pose, side, at(`${S}Hand`), rotOf(`${S}Hand`), [dir[0] * side, dir[1], dir[2]]);
  }
  return pose;
}

/** add the twist to every clip in TWIST_CLIPS (and leave the rest exactly as they are) */
export function twistClips(sk: Skeleton, clips: Clip[], torso?: TorsoProfile): Clip[] {
  return clips.map((c) => (TWIST_CLIPS[c.name] && !c.mask ? twistClip(sk, c, TWIST_CLIPS[c.name], torso) : c));
}
