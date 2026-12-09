/**
 * Arm and leg spread: wider bodies (big hips, a belly, heavy thighs, armour) would have hanging
 * arms and walking legs pass through them. Spread swings the upper arms / thighs out to the sides
 * in every animation, as much as the limb is HANGING (a raised arm, a thigh out in front when
 * sitting, is left alone), and never in clips where the hands or feet are placed on something
 * (a gun, a tool, a wheel, a chair, a saddle), so those keep their grips.
 */
import { Clip, Pose, worldPose } from './anim';
import { DEG, qMul, qz, QI, qRotate } from './math';
import type { Skeleton } from './skeleton';

/** clips whose hands are placed on something: arms are left as they are */
const HANDS_PLACED = /^(Upper_)?(Rpg|Fight|Soccer|GK|Rifle|Pistol|Weapon_|Bow|Crossbow|Sword|Staff|Axe|Shovel|Saw|Hammer|Weld|Fish|Drive|Ride|PushCart|CarryBox|CarryLantern|SweepOar|PoleRaft|DropAnchor|RaiseAnchor|SitEat|SitDrink|SitType|Eat|Drink|Phone|Read|Craft|Climb|RockClimb|Ladder|OpenDoor|CloseDoor|Punch|Kick|Clap|CrossArms|HandsInPockets|CheckWatch|ScratchHead|Yawn|Point|Knock|Talk|LeanWall|Crawl|GetUp|Vault|Sit|StandUp|Sleep|Ledge|WallHug|Fall|DropDown|Corpse|EnterCar|ExitCar|Trunk|Search|PourCan|PullStart|FillBottle|Bandage|StirPot|WarmHands|CatchBreath|Surrender|Prone)/;
/** clips whose feet are placed on something, or legs folded: legs are left as they are */
const FEET_PLACED = /^(Upper_)?(Rpg|Fight|Soccer|GK|Ride|Drive|Sit|StandUp|Sleep|Crawl|Death|GetUp|Climb|RockClimb|Ladder|Kick|Vault|Slide|Swim|Float|Dive|ClimbOutOfWater|Ledge|WallHug|Fall|DropDown|Corpse|EnterCar|ExitCar|Trunk|Search|PourCan|PullStart|FillBottle|Bandage|StirPot|WarmHands|CatchBreath|Surrender|Prone)/;

/**
 * Degrees of spread a body needs, measured against its own Idle: hanging arms should clear the
 * waist and belly at the elbow and the hips at the hand; walking thighs and knees shouldn't overlap.
 */
export function autoSpread(sk: Skeleton, clips: Clip[]): { arms: number; legs: number } {
  const d = sk.dims;
  const idle = clips.find((c) => c.name === 'Idle');
  const m = 0.012 * d.u;
  // how far out the arm already hangs in Idle (degrees from straight down)
  let a0 = 0;
  if (idle) {
    const wp = worldPose(sk, idle.sample(0));
    const sh = wp.pos[sk.index.LeftUpperArm];
    const el = wp.pos[sk.index.LeftLowerArm];
    a0 = Math.atan2(Math.abs(el[0] - sh[0]), Math.max(1e-6, sh[1] - el[1])) / DEG;
  }
  const sx = d.shoulderX;
  const need = (reach: number, clear: number) => (clear <= sx ? 0 : Math.asin(Math.min(1, (clear - sx) / reach)) / DEG);
  const elbowClear = Math.max(d.waistHW + d.belly * 0.55, d.chestHW * 0.92) + d.elbowR + m;
  const handClear = Math.max(d.hipHW, d.waistHW + d.belly * 0.4) + d.wristR + m;
  const armNeed = Math.max(need(d.upperArmLen, elbowClear), need(d.upperArmLen + d.foreArmLen, handClear));
  // the spread fades as the arm leaves hanging straight down, so ask for a little more to land on target
  const arms = Math.max(0, Math.min(SPREAD_MAX.arms, armNeed > a0 ? (armNeed - a0) / Math.max(0.6, Math.cos((a0 + armNeed) * 0.5 * DEG)) + 3 : 0));
  // legs: inner thighs and knees of the two legs shouldn't meet
  const thighLen = d.hipY - d.kneeY;
  const legNeed = Math.max(
    d.hipJX >= d.midThighR * 1.05 ? 0 : Math.asin(Math.min(1, (d.midThighR * 1.05 - d.hipJX) / (thighLen * 0.5))) / DEG,
    d.hipJX >= d.kneeR * 1.15 ? 0 : Math.asin(Math.min(1, (d.kneeR * 1.15 - d.hipJX) / thighLen)) / DEG,
  );
  const legs = Math.max(0, Math.min(SPREAD_MAX.legs, legNeed));
  return { arms: Math.round(arms * 10) / 10, legs: Math.round(legs * 10) / 10 };
}
const SPREAD_MAX = { arms: 30, legs: 9 };

/** wrap clips so upper arms / thighs swing out by `arms` / `legs` degrees while they hang */
export function spreadClips(sk: Skeleton, clips: Clip[], arms: number, legs: number): Clip[] {
  if (!arms && !legs) return clips;
  return clips.map((c) => {
    const doArms = arms !== 0 && !HANDS_PLACED.test(c.name);
    const doLegs = legs !== 0 && !FEET_PLACED.test(c.name);
    if (!doArms && !doLegs) return c;
    return {
      ...c,
      sample: (t: number): Pose => {
        const p = c.sample(t);
        const wp = worldPose(sk, p);
        const rot = { ...p.rot };
        // "hanging": how much the limb points down along the body (1 = straight down, 0 = level or up)
        const hang = (bone: string, child: string) => {
          const a = wp.pos[sk.index[bone]];
          const b = wp.pos[sk.index[child]];
          const up = qRotate(wp.rot[sk.index.Hips], [0, 1, 0]);
          const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const l = Math.hypot(v[0], v[1], v[2]) || 1;
          return Math.max(0, -(v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / l);
        };
        for (const s of [1, -1] as const) {
          const S = s > 0 ? 'Left' : 'Right';
          if (doArms) {
            const k = hang(`${S}UpperArm`, `${S}LowerArm`);
            if (k > 0.01) rot[`${S}UpperArm`] = qMul(qz(s * arms * k * DEG), rot[`${S}UpperArm`] ?? QI);
          }
          if (doLegs) {
            const k = hang(`${S}UpperLeg`, `${S}LowerLeg`) ** 2;
            if (k > 0.01) {
              rot[`${S}UpperLeg`] = qMul(qz(s * legs * k * DEG), rot[`${S}UpperLeg`] ?? QI);
              // keep the sole flat on the ground
              rot[`${S}Foot`] = qMul(qz(-s * legs * k * DEG), rot[`${S}Foot`] ?? QI);
            }
          }
        }
        return { ...p, rot };
      },
    };
  });
}
