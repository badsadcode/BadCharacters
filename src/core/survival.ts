/**
 * Survival: getting in and out of a car (seat on either side), the trunk (open, search, close),
 * searching low and high, pouring from a fuel can, pull-starting a generator, filling a bottle at
 * water, bandaging an arm or a leg, stirring a pot, warming hands at a fire, catching your breath.
 * Generic props: what each assumes (heights, distances) is in `info`, in metres from the origin
 * (on the floor between the feet), facing +Z.
 */
import { DEG, lerp, norm, qMul, Quat, qx, qz, QI, V3 } from './math';
import { Clip, Pose, worldPose } from './anim';
import type { Grip, Kit } from './actions';

const TAU = Math.PI * 2;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const key = (times: number[], vals: number[], t: number) => {
  if (t <= times[0]) return vals[0];
  for (let i = 0; i < times.length - 1; i++) if (t <= times[i + 1]) return lerp(vals[i], vals[i + 1], ease((t - times[i]) / (times[i + 1] - times[i])));
  return vals[vals.length - 1];
};
const keyV = (times: number[], vals: V3[], t: number): V3 => [0, 1, 2].map((k) => key(times, vals.map((v) => v[k]), t)) as V3;
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** mirror a pose left ↔ right (a clip done with the other hand / from the other side) */
export function mirrorPose(p: Pose): Pose {
  const rot: Record<string, Quat> = {};
  for (const [k, q] of Object.entries(p.rot)) {
    const m = k.startsWith('Left') ? `Right${k.slice(4)}` : k.startsWith('Right') ? `Left${k.slice(5)}` : k;
    rot[m] = [q[0], -q[1], -q[2], q[3]];
  }
  return { ...p, rot, hips: [-p.hips[0], p.hips[1], p.hips[2]] };
}

export function survivalClips(kit: Kit): Clip[] {
  const { sk, grips, body, seatedHipY, restHipY } = kit;
  const d = sk.dims;
  const H = d.H;
  const thighLen = d.hipY - d.kneeY;
  const shinLen = d.kneeY - d.ankleY;
  const out: Clip[] = [];
  const sc = H / 1.8;

  /**
   * Two-bone leg IK: put the ankle of leg S at world `foot` (hips rotation ignored: these clips
   * keep the pelvis nearly level). The knee bends forward; the foot stays level with the ground.
   */
  const legIK = (rot: Record<string, Quat>, pose: Pose, S: 'Left' | 'Right', foot: V3, footPitch = 0) => {
    const s = S === 'Left' ? 1 : -1;
    const hip: V3 = [pose.hips[0] + s * d.hipJX, restHipY + pose.hips[1], pose.hips[2]];
    const v: V3 = [foot[0] - hip[0], foot[1] - hip[1], foot[2] - hip[2]];
    const abd = Math.atan2(v[0], -v[1]);
    const down = Math.hypot(v[0], v[1]);
    const D = Math.min(thighLen + shinLen - 1e-4, Math.max(Math.abs(thighLen - shinLen) + 1e-4, Math.hypot(down, v[2])));
    const toTarget = Math.atan2(v[2], down);
    const alpha = Math.acos((thighLen ** 2 + D ** 2 - shinLen ** 2) / (2 * thighLen * D));
    const knee = Math.PI - Math.acos((thighLen ** 2 + shinLen ** 2 - D ** 2) / (2 * thighLen * shinLen));
    const flex = toTarget + alpha;
    rot[`${S}UpperLeg`] = qMul(qz(abd), qx(-flex));
    rot[`${S}LowerLeg`] = qx(knee);
    rot[`${S}Foot`] = qMul(qz(-abd), qx(-(knee - flex) * 1 + footPitch * DEG));
  };
  /** standing/crouching on both feet planted at their idle spots, hips at height y above rest (negative = lower) */
  const plant = (rot: Record<string, Quat>, pose: Pose, spread = 1, fwd: [number, number] = [0.02, 0]) => {
    legIK(rot, pose, 'Left', [d.hipJX * spread, d.ankleY, fwd[0] * H]);
    legIK(rot, pose, 'Right', [-d.hipJX * spread, d.ankleY, fwd[1] * H]);
  };
  /** kneeling on the right knee, left foot forward */
  const kneelY = thighLen + d.kneeR * 0.9;
  const kneel = (rot: Record<string, Quat>, pose: Pose) => {
    legIK(rot, pose, 'Left', [d.hipJX * 1.1, d.ankleY, 0.17 * H]);
    // right knee on the ground behind the hips, toes tucked
    legIK(rot, pose, 'Right', [-d.hipJX * 1.05, d.ankleY * 1.1, pose.hips[2] - shinLen * 0.95], 40);
  };
  const handsOnKnees = (pose: Pose): Grip[] => {
    const wp = worldPose(sk, pose);
    return ([1, -1] as const).map((s) => {
      const k = wp.pos[sk.index[s > 0 ? 'LeftLowerLeg' : 'RightLowerLeg']];
      return { side: s, at: [k[0] + s * 0.005 * H, k[1] + d.kneeR * 1.1, k[2] + 0.01 * H], world: true, axis: [-s * 0.6, 0, 0.8], fingers: [s * 0.2, -1, 0.3], elbow: [s * 0.3, -0.2, -1] } as Grip;
    });
  };

  // ───────────────────────────────────────────────────────── the car
  // standing beside the open door; the seat is to the character's RIGHT (-X). The mirrored clips
  // (...FromRight) have it on the left.
  const carFloor = 0.2 * sc;
  const cTh = 72;
  const cKn = 54;
  const seatX = -0.5 * sc;
  const seatHipsY = carFloor + seatedHipY(cTh, cKn);
  const roof = 0.78 * H;
  const enterT = [0, 0.45, 1.05, 1.6, 2.15, 2.7];
  const enterInfo = { seatHips: [seatX, seatHipsY, 0], carFloorAbove: carFloor, doorEdgeX: -0.15 * sc, roofEdge: [0.02 * sc, roof, 0.05 * H], then: 'DriveCar (its origin = the car floor under the driver)' };
  const enter: Clip = {
    name: 'EnterCarFromLeft',
    duration: 2.7,
    loop: false,
    travel: [seatX, carFloor, 0],
    info: { ...enterInfo, side: "approach on the car's left side; the seat is to your right" },
    sample: (t) => {
      const hx = key(enterT, [0, -0.04 * sc, -0.22 * sc, seatX, seatX, seatX], t);
      const hy = key(enterT, [restHipY, restHipY - 0.08 * H, restHipY - 0.14 * H, seatHipsY + 0.03 * H, seatHipsY, seatHipsY], t);
      const lean = key(enterT, [0, 22, 30, 14, 4, 0], t);
      const { rot } = body(t, { lean, tilt: key(enterT, [0, 10, 14, 4, 0, 0], t), head: [key(enterT, [0, 10, 12, 4, 0, 0], t), 0] });
      const pose: Pose = { rot, hips: [hx, hy - restHipY, 0] };
      // right foot steps into the car first, the left follows once seated
      const rIn = key(enterT, [0, 0.6, 1, 1, 1, 1], t);
      const lIn = key(enterT, [0, 0, 0, 0.15, 1, 1], t);
      const seatedFoot = (S: 'Left' | 'Right'): V3 => {
        const s = S === 'Left' ? 1 : -1;
        return [seatX + s * d.hipJX * 1.2, carFloor + d.ankleY, thighLen * Math.sin(cTh * DEG) + 0.04 * H];
      };
      const lift = (k: number) => 0.12 * H * Math.sin(Math.PI * Math.min(1, k));
      const rFoot = add([lerp(-d.hipJX, seatedFoot('Right')[0], rIn), lerp(d.ankleY, seatedFoot('Right')[1], rIn), lerp(0, seatedFoot('Right')[2], rIn)], [0, lift(rIn), 0]);
      const lFoot = add([lerp(d.hipJX, seatedFoot('Left')[0], lIn), lerp(d.ankleY, seatedFoot('Left')[1], lIn), lerp(0, seatedFoot('Left')[2], lIn)], [0, lift(lIn), 0]);
      legIK(rot, pose, 'Right', rFoot);
      legIK(rot, pose, 'Left', lFoot);
      // left hand on the roof edge while ducking in, then both hands to the lap
      const roofHold = key(enterT, [0, 1, 1, 1, 0, 0], t);
      const hang = (s: 1 | -1): Grip => ({ side: s, at: [hx + s * 0.2 * H, hy - 0.02 * H, 0.04 * H], world: true, axis: [0, 0, 1], fingers: [0, -1, 0] });
      const sat = key(enterT, [0, 0, 0, 0.5, 1, 1], t);
      const lap = (s: 1 | -1): Grip => ({ side: s, at: [seatX + s * 0.1 * H, seatHipsY + 0.04 * H, 0.17 * H], world: true, axis: [-s * 0.4, 0.1, 0.9], fingers: [s * 0.1, -1, 0.4], elbow: [1, -0.6, 0.2] });
      const roofG: Grip = { side: 1, at: [0.04 * sc, roof, 0.06 * H], world: true, axis: [0, 0, 1], fingers: [-0.3, -0.2, 0.2], elbow: [1, -0.4, 0] };
      const blend = (a: Grip, b: Grip, k: number): Grip => ({ ...a, at: [lerp(a.at[0], b.at[0], k), lerp(a.at[1], b.at[1], k), lerp(a.at[2], b.at[2], k)], axis: norm([lerp(a.axis[0], b.axis[0], k), lerp(a.axis[1], b.axis[1], k), lerp(a.axis[2], b.axis[2], k)]), fingers: [lerp(a.fingers[0], b.fingers[0], k), lerp(a.fingers[1], b.fingers[1], k), lerp(a.fingers[2], b.fingers[2], k)] });
      const leftBase = blend(hang(1), lap(1), sat);
      grips(pose, rot, [roofHold > 0 ? blend(leftBase, roofG, roofHold) : leftBase, blend(blend(hang(-1), lap(-1), key(enterT, [0, 0.3, 0.6, 1, 1, 1], t)), lap(-1), sat)]);
      return pose;
    },
  };
  const exit: Clip = { ...enter, name: 'ExitCarFromLeft', travel: [-seatX, -carFloor, 0], info: { ...enterInfo, side: "out of the car's left side; starts seated (DriveCar)", then: 'Idle' }, sample: (t) => enter.sample(2.7 - t) };
  const mirror = (c: Clip, name: string, side: string): Clip => ({ ...c, name, travel: c.travel ? [-c.travel[0], c.travel[1], c.travel[2]] : undefined, info: { ...c.info, side, seatHips: [-seatX, seatHipsY, 0], doorEdgeX: 0.15 * sc, roofEdge: [-0.02 * sc, roof, 0.05 * H] }, sample: (t) => mirrorPose(c.sample(t)) });
  out.push(enter, exit, mirror(enter, 'EnterCarFromRight', "approach on the car's right side; the seat is to your left"), mirror(exit, 'ExitCarFromRight', "out of the car's right side"));

  // the trunk: standing behind the car, the bumper a step ahead
  const bumper = 0.26 * H;
  const latch = 0.5 * H;
  const lidUp = 0.98 * H;
  const trunkInfo = { bumperAhead: bumper, latchHeight: latch, lidOpenHeight: lidUp };
  const lidHand = (at: V3): Grip => ({ side: -1, at, world: true, axis: [1, 0, 0], fingers: [0, -0.3, 1], elbow: [0.8, -1, 0] });
  const openT = [0, 0.5, 0.8, 1.4, 1.8, 2.2];
  out.push({
    name: 'OpenTrunk',
    duration: 2.2,
    loop: false,
    info: trunkInfo,
    sample: (t) => {
      const lean = key(openT, [0, 18, 20, 4, 0, 0], t);
      const { rot, pose } = body(t, { lean, legs: [[6, 12], [-4, 10]] });
      const at = keyV(openT, [[-0.12 * H, 0.5 * H, 0.12 * H], [-0.05 * H, latch, bumper], [-0.05 * H, latch + 0.03 * H, bumper], [-0.05 * H, lidUp, bumper - 0.08 * H], [-0.2 * H, 0.52 * H, 0.04 * H], [-0.2 * H, 0.5 * H, 0.04 * H]], t);
      const free: Grip = { side: 1, at: [0.2 * H, 0.5 * H, 0.04 * H], world: true, axis: [0, 0, 1], fingers: [0, -1, 0] };
      grips(pose, rot, [free, lidHand(at)]);
      return pose;
    },
  });
  out.push({
    name: 'SearchTrunk',
    duration: 3.2,
    loop: true,
    info: { ...trunkInfo, trunkFloor: 0.36 * H },
    sample: (t) => {
      const ph = (TAU * t) / 3.2;
      const { rot, pose } = body(t, { lean: 38 + 4 * Math.sin(ph), legs: [[14, 22], [-4, 14]], head: [16, 10 * Math.sin(ph * 0.5)] });
      const hand = (s: 1 | -1, p: number): Grip => ({
        side: s,
        at: [s * (0.08 + 0.05 * Math.sin(p)) * H, 0.38 * H + 0.04 * H * Math.max(0, Math.sin(p * 2)), bumper + (0.12 + 0.05 * Math.cos(p)) * H],
        world: true,
        axis: [-s * 0.5, 0.2, 0.8],
        fingers: [s * 0.1, -1, 0.4],
      });
      grips(pose, rot, [hand(1, ph), hand(-1, ph + 2)]);
      return pose;
    },
  });
  const closeT = [0, 0.5, 0.9, 1.2, 1.6];
  out.push({
    name: 'CloseTrunk',
    duration: 1.6,
    loop: false,
    info: trunkInfo,
    sample: (t) => {
      const lean = key(closeT, [0, 6, 18, 14, 0], t);
      const { rot, pose } = body(t, { lean, legs: [[6, 12], [-4, 10]] });
      const at = keyV(closeT, [[-0.2 * H, 0.5 * H, 0.04 * H], [-0.05 * H, lidUp, bumper - 0.08 * H], [-0.05 * H, latch + 0.02 * H, bumper], [-0.05 * H, latch, bumper], [-0.2 * H, 0.5 * H, 0.04 * H]], t);
      grips(pose, rot, [{ side: 1, at: [0.2 * H, 0.5 * H, 0.04 * H], world: true, axis: [0, 0, 1], fingers: [0, -1, 0] }, { ...lidHand(at), fingers: [0, -1, 0.3] }]);
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── searching
  out.push({
    name: 'SearchLow',
    duration: 3.4,
    loop: true,
    info: { containerAhead: 0.3 * H, note: 'kneeling on the right knee at a crate, bag or body on the floor' },
    sample: (t) => {
      const ph = (TAU * t) / 3.4;
      const { rot } = body(t, { lean: 28 + 4 * Math.sin(ph), head: [20, 12 * Math.sin(ph * 0.5)] });
      const pose: Pose = { rot, hips: [0, kneelY - restHipY, -0.02 * H] };
      kneel(rot, pose);
      const hand = (s: 1 | -1, p: number): Grip => ({ side: s, at: [s * (0.07 + 0.04 * Math.sin(p)) * H, 0.1 * H + 0.04 * H * Math.max(0, Math.sin(p * 2)), (0.3 + 0.04 * Math.cos(p)) * H], world: true, axis: [-s * 0.5, 0.2, 0.8], fingers: [s * 0.1, -1, 0.4] });
      grips(pose, rot, [hand(1, ph), hand(-1, ph + 2.3)]);
      return pose;
    },
  });
  out.push({
    name: 'SearchHigh',
    duration: 3.2,
    loop: true,
    info: { shelfAhead: 0.28 * H, shelfHeight: 0.72 * H },
    sample: (t) => {
      const ph = (TAU * t) / 3.2;
      const { rot, pose } = body(t, { lean: 2, head: [-8, 14 * Math.sin(ph * 0.5)], legs: [[4, 8], [-3, 6]] });
      const hand = (s: 1 | -1, p: number): Grip => ({ side: s, at: [s * (0.08 + 0.05 * Math.sin(p)) * H, (0.74 + 0.03 * Math.max(0, Math.sin(p * 2))) * H, (0.28 + 0.04 * Math.cos(p)) * H], world: true, axis: [-s * 0.5, 0.2, 0.8], fingers: [s * 0.1, -0.4, 1] });
      grips(pose, rot, [hand(1, ph), hand(-1, ph + 2.5)]);
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── fuel can, generator
  const pourT = [0, 0.6, 1.3, 2.9, 3.5, 4.0];
  const canW = 0.1 * H;
  out.push({
    name: 'PourCan',
    duration: 4,
    loop: false,
    info: { fillerAhead: 0.32 * H, fillerHeight: 0.4 * H, note: 'a fuel can held by its handle (right hand), the other hand tipping it from below' },
    sample: (t) => {
      const tilt = key(pourT, [0, 10, 70, 78, 15, 0], t) * DEG;
      const lean = key(pourT, [4, 14, 26, 26, 12, 4], t);
      const { rot, pose } = body(t, { lean, legs: [[10, 20], [-6, 14]] });
      // the can's centre, rising a little and moving toward the filler as it tips forward
      const c: V3 = [-0.03 * H, key(pourT, [0.36, 0.42, 0.5, 0.5, 0.42, 0.36], t) * H, key(pourT, [0.2, 0.24, 0.28, 0.28, 0.24, 0.2], t) * H];
      const rotP = (p: V3): V3 => [p[0], p[1] * Math.cos(tilt) - p[2] * Math.sin(tilt), p[1] * Math.sin(tilt) + p[2] * Math.cos(tilt)];
      const handle = add(c, rotP([0, canW * 1.1, -canW * 0.3]));
      const under = add(c, rotP([0, -canW * 0.9, -canW * 0.8]));
      grips(pose, rot, [
        { side: -1, at: handle, world: true, axis: [1, 0, 0], fingers: rotP([0, -0.2, 1]), elbow: [1, -1, -0.2] },
        { side: 1, at: under, world: true, axis: rotP([0, 0, -1]), fingers: rotP([-1, 0.2, 0]), elbow: [1, -1, -0.1] },
      ]);
      return pose;
    },
  });
  const pullT = [0, 0.35, 0.55, 1.1, 1.45, 1.65, 2.3];
  out.push({
    name: 'PullStartCord',
    duration: 2.3,
    loop: false,
    info: { machineAhead: 0.3 * H, machineTop: 0.27 * H, note: 'two pulls on a generator / outboard / chainsaw cord' },
    sample: (t) => {
      const pull = key(pullT, [0, 0, 1, 0, 0, 1, 0], t);
      const { rot, pose } = body(t, { lean: 40 - 12 * pull, yaw: -12 * pull, legs: [[26, 50], [-4, 36]], head: [22, 0] });
      const grip: V3 = [lerp(-0.05 * H, -0.16 * H, pull), lerp(0.28 * H, 0.62 * H, pull), lerp(0.3 * H, 0.08 * H, pull)];
      grips(pose, rot, [
        { side: 1, at: [0.08 * H, 0.28 * H, 0.32 * H], world: true, axis: [-0.6, 0.1, 0.8], fingers: [0.1, -0.2, 1] },
        { side: -1, at: grip, world: true, axis: [1, 0, 0], fingers: [0, -1, 0.2] },
      ]);
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── water
  const fillT = [0, 0.7, 1.2, 2.6, 3.2, 3.8];
  out.push({
    name: 'FillBottle',
    duration: 3.8,
    loop: false,
    info: { waterAhead: 0.4 * H, waterLevel: -0.03 * H, note: 'kneeling at a stream or lake edge, one bottle dipped and lifted' },
    sample: (t) => {
      const dip = key(fillT, [0, 0.4, 1, 1, 0.3, 0], t);
      const { rot } = body(t, { lean: 30 + 22 * dip, head: [18, 0] });
      const pose: Pose = { rot, hips: [0, kneelY - restHipY, -0.02 * H] };
      kneel(rot, pose);
      const bottle: V3 = [lerp(-0.08 * H, -0.04 * H, dip), lerp(0.3 * H, -0.02 * H, dip), lerp(0.2 * H, 0.42 * H, dip)];
      grips(pose, rot, [...handsOnKnees(pose).filter((g) => g.side > 0), { side: -1, at: bottle, world: true, axis: [0.3, 0.3, 0.9], fingers: [1, -0.2, 0] }]);
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── first aid
  out.push({
    name: 'BandageArm',
    duration: 1.6,
    loop: true,
    info: { note: 'wrapping the left forearm, the right hand circling it' },
    sample: (t) => {
      const ph = (TAU * t) / 1.6;
      const { rot, pose } = body(t, { lean: 8, head: [24, 10], legs: [[4, 8], [-3, 6]] });
      // the left forearm held across the body, the right hand circling it
      const lh: Grip = { side: 1, at: [-0.05 * H, 0.66 * H, 0.3 * H], world: true, axis: [0, 1, 0.2], fingers: [-1, 0, 0.3], elbow: [1, -0.6, 0.3] };
      grips(pose, rot, [lh]);
      const wp = worldPose(sk, pose);
      const e = wp.pos[sk.index.LeftLowerArm];
      const w = wp.pos[sk.index.LeftHand];
      const mid: V3 = [lerp(e[0], w[0], 0.55), lerp(e[1], w[1], 0.55), lerp(e[2], w[2], 0.55)];
      const r = d.foreArmR * 1.8;
      const at: V3 = add(mid, [0, r * Math.cos(ph), r * Math.sin(ph)]);
      grips(pose, rot, [{ side: -1, at, world: true, axis: [0, -Math.sin(ph), Math.cos(ph)], fingers: [1, 0, 0], elbow: [1, -1, -0.2] }]);
      return pose;
    },
  });
  out.push({
    name: 'BandageLeg',
    duration: 1.8,
    loop: true,
    info: { note: 'kneeling on the right knee, wrapping the left shin' },
    sample: (t) => {
      const ph = (TAU * t) / 1.8;
      const { rot } = body(t, { lean: 36, head: [26, 0] });
      const pose: Pose = { rot, hips: [0, kneelY - restHipY, -0.02 * H] };
      kneel(rot, pose);
      const wp = worldPose(sk, pose);
      const k = wp.pos[sk.index.LeftLowerLeg];
      const a = wp.pos[sk.index.LeftFoot];
      const mid: V3 = [lerp(k[0], a[0], 0.4), lerp(k[1], a[1], 0.4), lerp(k[2], a[2], 0.4)];
      const r = d.calfR * 1.7;
      grips(pose, rot, [
        { side: 1, at: add(mid, [r * Math.cos(ph + Math.PI), 0, r * Math.sin(ph + Math.PI)]), world: true, axis: [0, -1, 0], fingers: [-Math.cos(ph), 0, -Math.sin(ph)], elbow: [1, -0.4, 0.3] },
        { side: -1, at: add(mid, [r * Math.cos(ph), 0, r * Math.sin(ph)]), world: true, axis: [0, 1, 0], fingers: [-Math.cos(ph), 0, -Math.sin(ph)], elbow: [1, -0.4, 0.3] },
      ]);
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── camp
  const squatY = d.ankleY + 0.55 * thighLen;
  const squat = (rot: Record<string, Quat>, pose: Pose) => plant(rot, pose, 1.45, [0.06, 0.04]);
  out.push({
    name: 'StirPot',
    duration: 2.2,
    loop: true,
    info: { potAhead: 0.36 * H, potRim: 0.24 * H, note: 'squatting by a campfire stove, stirring with the right hand' },
    sample: (t) => {
      const ph = (TAU * t) / 2.2;
      const { rot } = body(t, { lean: 24, head: [22, 0] });
      const pose: Pose = { rot, hips: [0, squatY - restHipY, -0.05 * H] };
      squat(rot, pose);
      const spoon: V3 = [-0.03 * H + 0.035 * H * Math.cos(ph), 0.27 * H, 0.36 * H + 0.035 * H * Math.sin(ph)];
      grips(pose, rot, [handsOnKnees(pose)[0], { side: -1, at: spoon, world: true, axis: [0.2, -0.9, 0.3], fingers: [1, 0, 0.3] }]);
      return pose;
    },
  });
  out.push({
    name: 'WarmHands',
    duration: 2.4,
    loop: true,
    info: { fireAhead: 0.45 * H, note: 'squatting, palms to the fire, now and then rubbing them' },
    sample: (t) => {
      const ph = (TAU * t) / 2.4;
      const { rot } = body(t, { lean: 16, head: [8, 0] });
      const pose: Pose = { rot, hips: [0, squatY - restHipY, -0.05 * H] };
      squat(rot, pose);
      const rub = Math.max(0, Math.sin(ph));
      const hand = (s: 1 | -1): Grip => ({
        side: s,
        at: [s * lerp(0.08, 0.02, rub) * H, 0.34 * H + s * 0.01 * H * Math.sin(ph * 4) * rub, 0.3 * H],
        world: true,
        axis: [0, 1, 0.1],
        fingers: [-s * 0.3 * rub, 0.3, 1],
        elbow: [s * 0.5, -1, -0.2],
      });
      grips(pose, rot, [hand(1), hand(-1)]);
      return pose;
    },
  });
  out.push({
    name: 'CatchBreath',
    duration: 1.4,
    loop: true,
    info: { note: 'bent over, hands on the knees, panting (after a sprint)' },
    sample: (t) => {
      const ph = (TAU * t) / 1.4;
      const { rot } = body(t, { lean: 42 + 4 * Math.sin(ph), head: [-24, 0] });
      rot.UpperChest = qMul(qx(-3 * Math.sin(ph) * DEG), rot.UpperChest ?? QI);
      const pose: Pose = { rot, hips: [0, -0.06 * H - 0.005 * H * Math.sin(ph), -0.03 * H] };
      plant(rot, pose, 1.3, [0.04, 0.03]);
      grips(pose, rot, handsOnKnees(pose));
      return pose;
    },
  });
  // ───────────────────────────────────────────────────────── surrender
  const handsUp = (pose: Pose, shake = 0): Grip[] => {
    const wp = worldPose(sk, pose);
    const head = wp.pos[sk.index.Head];
    return ([1, -1] as const).map((s) => ({ side: s, at: [s * 0.21 * H, head[1] + 0.06 * H + shake * s, head[2] + 0.03 * H], world: true, axis: [-s, 0, 0], fingers: [0, 1, 0.1], elbow: [1, -0.4, -0.2] }) as Grip);
  };
  const behindHead = (pose: Pose): Grip[] => {
    const wp = worldPose(sk, pose);
    const head = wp.pos[sk.index.Head];
    return ([1, -1] as const).map((s) => ({ side: s, at: [s * 0.04 * H, head[1] + 0.07 * d.headH, head[2] - d.headHD * 1.05], world: true, axis: [0, -1, 0], fingers: [-s, 0.25, 0.2], elbow: [1, 0.35, 0.1] }) as Grip);
  };
  const hangingHands = (pose: Pose): Grip[] => {
    const wp = worldPose(sk, pose);
    return ([1, -1] as const).map((s) => {
      const sh = wp.pos[sk.index[s > 0 ? 'LeftUpperArm' : 'RightUpperArm']];
      return { side: s, at: [sh[0] + s * 0.03 * H, sh[1] - (d.upperArmLen + d.foreArmLen) * 0.95, sh[2] + 0.02 * H], world: true, axis: [0, 0, 1], fingers: [0, -1, 0] } as Grip;
    });
  };
  const mixG = (a: Grip[], b: Grip[], k: number): Grip[] => a.map((g, i) => ({ ...g, at: [lerp(g.at[0], b[i].at[0], k), lerp(g.at[1], b[i].at[1], k), lerp(g.at[2], b[i].at[2], k)], axis: norm([lerp(g.axis[0], b[i].axis[0], k), lerp(g.axis[1], b[i].axis[1], k), lerp(g.axis[2], b[i].axis[2], k)]), fingers: [lerp(g.fingers[0], b[i].fingers[0], k), lerp(g.fingers[1], b[i].fingers[1], k), lerp(g.fingers[2], b[i].fingers[2], k)], elbow: b[i].elbow }));
  out.push({
    name: 'Surrender',
    duration: 1.2,
    loop: false,
    info: { then: 'SurrenderIdle' },
    sample: (t) => {
      const k = ease(t / 0.7);
      const { rot, pose } = body(t, { lean: -3 * k, head: [-4 * k, 0], legs: [[3, 6], [-2, 5]] });
      grips(pose, rot, mixG(hangingHands(pose), handsUp(pose), k));
      return pose;
    },
  });
  out.push({
    name: 'SurrenderIdle',
    duration: 3,
    loop: true,
    sample: (t) => {
      const ph = (TAU * t) / 3;
      const { rot, pose } = body(t, { lean: -3, head: [-4 + 3 * Math.sin(ph * 2), 14 * Math.sin(ph)], legs: [[3, 6], [-2, 5]] });
      grips(pose, rot, handsUp(pose, 0.004 * H * Math.sin(ph * 6)));
      return pose;
    },
  });
  /** on both knees: shins flat on the floor behind, toes tucked */
  const twoKnees = (rot: Record<string, Quat>, pose: Pose, kR = 1, kL = 1) => {
    legIK(rot, pose, 'Right', [-d.hipJX * 1.05, lerp(d.ankleY, d.ankleY * 1.1, kR), lerp(0, pose.hips[2] - shinLen * 0.95, kR)], 40 * kR);
    legIK(rot, pose, 'Left', [d.hipJX * 1.05, lerp(d.ankleY, d.ankleY * 1.1, kL), lerp(0, pose.hips[2] - shinLen * 0.95, kL)], 40 * kL);
  };
  const knT = [0, 0.7, 1.3, 1.8, 2.6];
  out.push({
    name: 'SurrenderKneel',
    duration: 2.6,
    loop: false,
    info: { startsFrom: 'SurrenderIdle', then: 'SurrenderKneelIdle' },
    sample: (t) => {
      // down onto the right knee, then the left, then the hands go behind the head
      const kR = key(knT, [0, 1, 1, 1, 1], t);
      const kL = key(knT, [0, 0, 1, 1, 1], t);
      const hy = key(knT, [restHipY, restHipY - 0.22 * H, kneelY + 0.02 * H, kneelY, kneelY], t);
      const { rot } = body(t, { lean: key(knT, [-3, 10, 4, 0, 2], t), head: [key(knT, [-4, 6, 4, 8, 12], t), 0] });
      const pose: Pose = { rot, hips: [0, hy - restHipY, key(knT, [0, -0.06 * H, -0.03 * H, -0.02 * H, -0.02 * H], t)] };
      twoKnees(rot, pose, kR, kL);
      grips(pose, rot, mixG(handsUp(pose), behindHead(pose), key(knT, [0, 0, 0, 0.1, 1], t)));
      return pose;
    },
  });
  out.push({
    name: 'SurrenderKneelIdle',
    duration: 3,
    loop: true,
    sample: (t) => {
      const ph = (TAU * t) / 3;
      const { rot } = body(t, { lean: 2 + 1.5 * Math.sin(ph * 2), head: [12 + 3 * Math.sin(ph), 6 * Math.sin(ph * 0.5)] });
      const pose: Pose = { rot, hips: [0, kneelY - restHipY, -0.02 * H] };
      twoKnees(rot, pose);
      grips(pose, rot, behindHead(pose));
      return pose;
    },
  });
  return out;
}
