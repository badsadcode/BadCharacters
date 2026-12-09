/**
 * Leg IK in world space: put a leg's ankle at a world point with the foot at a world rotation,
 * whatever the hips are doing. Used to keep feet planted while the body sways (idles).
 */
import { Clip, Pose, worldPose } from './anim';
import { add, cross, dot, len, norm, qAxis, qMul, Quat, scale, sub, V3 } from './math';
import { frameMap } from './hold';
import type { Skeleton } from './skeleton';

const inv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** `poleYaw` (degrees) turns the knee's direction about the vertical, away from the pelvis's forward (kicks) */
export function solveLeg(sk: Skeleton, pose: Pose, side: 1 | -1, ankle: V3, footWorld: Quat, rot: Record<string, Quat>, poleYaw = 0) {
  const S = side > 0 ? 'Left' : 'Right';
  const B = (n: string) => sk.bones[sk.index[n]];
  const wp = worldPose(sk, { ...pose, rot });
  const hip = B(`${S}UpperLeg`);
  const A = wp.pos[sk.index[`${S}UpperLeg`]];
  const parentRot = wp.rot[hip.parent];
  const l1 = len(sub(B(`${S}LowerLeg`).world, hip.world));
  const l2 = len(sub(B(`${S}Foot`).world, B(`${S}LowerLeg`).world));
  const toT = sub(ankle, A);
  const dist = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, len(toT)));
  const ax = norm(toT);
  // knees point forward (the pelvis's forward)
  let fwd = norm(qRotateZ(parentRot));
  if (poleYaw) {
    const c = Math.cos((poleYaw * Math.PI) / 180);
    const sn = Math.sin((poleYaw * Math.PI) / 180);
    fwd = [c * fwd[0] + sn * fwd[2], fwd[1], -sn * fwd[0] + c * fwd[2]];
  }
  const pole = norm(sub(fwd, scale(ax, dot(fwd, ax))));
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const E = add(add(A, scale(ax, a)), scale(pole, h));
  const T = add(A, scale(ax, dist));
  const u = norm(sub(E, A));
  const v = norm(sub(T, E));
  const dir0: V3 = [0, -1, 0];
  const h0: V3 = [1, 0, 0];
  const bend = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
  const c = cross(u, v);
  const hw = len(c) > 1e-6 ? norm(c) : norm(cross(u, fwd));
  const upperWorld = frameMap(dir0, h0, u, hw);
  const lower = qAxis(h0, bend);
  rot[`${S}UpperLeg`] = qMul(inv(parentRot), upperWorld);
  rot[`${S}LowerLeg`] = lower;
  rot[`${S}Foot`] = qMul(inv(qMul(upperWorld, lower)), footWorld);
}
function qRotateZ(q: Quat): V3 {
  const [x, y, z, w] = q;
  return [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
}

/**
 * Keep both feet exactly where they are at the clip's first frame (position and angle), while
 * the hips sway and breathe: the knees take up the difference.
 */
export function plantFeet(sk: Skeleton, clip: Clip): Clip {
  let ref: { pos: V3[]; rot: Quat[] } | undefined;
  return {
    ...clip,
    sample: (t) => {
      ref ??= (() => {
        const wp = worldPose(sk, clip.sample(0));
        return { pos: ['LeftFoot', 'RightFoot'].map((n) => wp.pos[sk.index[n]]), rot: ['LeftFoot', 'RightFoot'].map((n) => wp.rot[sk.index[n]]) };
      })();
      const p = clip.sample(t);
      const rot = { ...p.rot };
      const pose: Pose = { ...p, rot };
      solveLeg(sk, pose, 1, ref.pos[0], ref.rot[0], rot);
      solveLeg(sk, pose, -1, ref.pos[1], ref.rot[1], rot);
      return pose;
    },
  };
}

/**
 * Plant the feet in every clip where they're meant to stay where they are: if both feet stay
 * within `slack` of where they start for the whole clip (idles, gestures, aiming, tools, carrying,
 * sitting…), they're pinned there exactly and the knees take up the hips' sway. Clips that move
 * the feet on purpose (walks, runs, kicks, climbs, falls) are left exactly as they are.
 */
/** clips whose feet move, swing or leave the ground on purpose, however little */
const MOVING_FEET = /^(SurrenderKneel$|Fight|Rpg|Soccer|GK|Prone|Death|Hit|GetUp|Ledge|Fall|DropDown|Turn|Corpse|Crawl|Swim|Float|Dive|Ride|Climb|RockClimb|Ladder|Vault|Slide|Jump|Punch|Kick|Sword|Staff|Sleep|Walk|Run|Sprint|Strafe|CrouchWalk|CrouchStrafe|Zombie|EnterCar|ExitCar|WallHug(Front|Back)(Left|Right)|Rifle(ReadyWalk|Run|Sprint|Crawl|CrouchWalk)|Pistol(ReadyWalk|Run|Sprint|CrouchWalk)|CarryBagWalk|CarryDuffleWalk|CarryBoxWalk|CarryLanternWalk|HandsInPocketsWalk|PushCart)/;

export function plantStationaryFeet(sk: Skeleton, clips: Clip[]): Clip[] {
  const slack = 0.1 * sk.dims.H;
  return clips.map((c) => {
    if (c.name === 'RestPose' || c.mask || MOVING_FEET.test(c.name)) return c;
    const first = worldPose(sk, c.sample(0));
    const at0 = ['LeftFoot', 'RightFoot'].map((n) => first.pos[sk.index[n]]);
    let moves = 0;
    for (let i = 1; i <= 16 && moves <= slack; i++) {
      const wp = worldPose(sk, c.sample((i / 16) * c.duration));
      ['LeftFoot', 'RightFoot'].forEach((n, k) => {
        const p = wp.pos[sk.index[n]];
        moves = Math.max(moves, len(sub(p, at0[k])));
      });
    }
    // already still (< 2 mm), or meant to move: leave it
    if (moves > slack || moves < 0.002) return c;
    return plantFeet(sk, c);
  });
}
