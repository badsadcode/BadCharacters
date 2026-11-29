/**
 * Dead crew: still poses for bodies a level can place (abandoned stations, battlefields, crypts).
 * Each is a looping clip (almost still: a body that's been there a while doesn't breathe, but a
 * floating one drifts). The positions they assume (wall behind, desk ahead) are in `info`.
 */
import { DEG, qChain, qMul, Quat, qx, qy, qz, QI, V3 } from './math';
import { Clip, Pose, worldPose } from './anim';
import type { Grip, Kit } from './actions';
import type { Skeleton } from './skeleton';

const TAU = Math.PI * 2;

/**
 * Keep limbs out of the floor: any arm or leg whose joints dip below the floor is swung up (a
 * greedy search over small rotations of the upper and lower bone) until it rests on it.
 */
export function liftOffFloor(sk: Skeleton, pose: Pose): Pose {
  const d = sk.dims;
  const rot = { ...pose.rot };
  const p: Pose = { ...pose, rot };
  const chains: [string, string, string[], number][] = [];
  for (const S of ['Left', 'Right']) {
    chains.push([`${S}UpperArm`, `${S}LowerArm`, [`${S}LowerArm`, `${S}Hand`, `${S}ThumbProximal`], d.wristR * 0.8]);
    chains.push([`${S}UpperLeg`, `${S}LowerLeg`, [`${S}LowerLeg`, `${S}Foot`, `${S}Toes`], 0]);
  }
  const low = (ends: string[], r: number) => {
    const wp = worldPose(sk, p);
    return Math.min(...ends.filter((n) => sk.index[n] !== undefined).map((n) => wp.pos[sk.index[n]][1] - r));
  };
  const steps = [qx(4 * DEG), qx(-4 * DEG), qz(4 * DEG), qz(-4 * DEG), qy(4 * DEG), qy(-4 * DEG)];
  for (const [upper, lower, ends, r] of chains) {
    let y = low(ends, r);
    for (let it = 0; it < 40 && y < 0; it++) {
      let best: [string, Quat] | undefined;
      let bestY = y;
      for (const bone of [upper, lower])
        for (const q of steps) {
          const old = rot[bone] ?? QI;
          rot[bone] = qMul(q, old);
          const ny = low(ends, r);
          rot[bone] = old;
          if (ny > bestY + 1e-5) {
            bestY = ny;
            best = [bone, qMul(q, old)];
          }
        }
      if (!best) break;
      rot[best[0]] = best[1];
      y = bestY;
    }
  }
  return p;
}

/** the last frame of a death, held */
export function corpsesFromDeaths(deaths: Clip[]): Clip[] {
  const hold = (from: string, name: string, lying: string): Clip[] => {
    const d = deaths.find((c) => c.name === from);
    if (!d) return [];
    const end = d.sample(d.duration);
    return [{ name, duration: 1, loop: true, info: { lying, ...(d.info ?? {}) }, sample: () => ({ ...end, rot: { ...end.rot }, hips: [...end.hips] as V3 }) }];
  };
  return [...hold('DeathForward', 'CorpseFaceDown', 'front'), ...hold('DeathBackward', 'CorpseOnBack', 'back'), ...hold('DeathLeft', 'CorpseOnSide', 'side')];
}

export function corpseClips(kit: Kit): Clip[] {
  const { sk, clips, grips, seatLegs, seatedHipY, restHipY, leg } = kit;
  const d = sk.dims;
  const H = d.H;
  const idle = clips.find((c) => c.name === 'Idle')!;
  const hangArms = idle.sample(0).rot;
  const out: Clip[] = [];
  const setLeg = (rot: Record<string, Quat>, S: 'Left' | 'Right', l: [Quat, Quat, Quat], out_ = 0) => {
    const s = S === 'Left' ? 1 : -1;
    rot[`${S}UpperLeg`] = out_ ? qMul(qz(s * out_ * DEG), l[0]) : l[0];
    rot[`${S}LowerLeg`] = l[1];
    rot[`${S}Foot`] = l[2];
  };

  // ── slumped against a wall: sitting on the floor, legs out (one knee up), head fallen to one side
  const sitY = d.hipHD * 0.9;
  const wallBehind = d.hipHD + 0.04 * d.u;
  out.push({
    name: 'CorpseSlumpedWall',
    duration: 1,
    loop: true,
    info: { wallBehind, sitsOnFloor: 'origin under the hips' },
    sample: (): Pose => {
      const rot: Record<string, Quat> = {};
      // hips tipped back against the wall, the chest folding forward and over to one side
      rot.Hips = qx(-14 * DEG);
      rot.Spine = qChain(qx(16 * DEG), qz(-6 * DEG));
      rot.Chest = qChain(qx(12 * DEG), qz(-6 * DEG));
      rot.UpperChest = qx(6 * DEG);
      rot.Neck = qChain(qx(20 * DEG), qz(-18 * DEG));
      rot.Head = qChain(qx(18 * DEG), qz(-20 * DEG), qy(10 * DEG));
      setLeg(rot, 'Left', leg(88, 6, -20), 8);
      setLeg(rot, 'Right', leg(112, 125, 0), 4);
      // arms limp at the sides, hands on the floor
      for (const k of ['LeftUpperArm', 'RightUpperArm', 'LeftLowerArm', 'RightLowerArm', 'LeftHand', 'RightHand']) if (hangArms[k]) rot[k] = hangArms[k];
      rot.LeftUpperArm = qMul(qz(12 * DEG), rot.LeftUpperArm ?? QI);
      rot.RightUpperArm = qMul(qChain(qz(-6 * DEG), qx(-10 * DEG)), rot.RightUpperArm ?? QI);
      return liftOffFloor(sk, { rot, hips: [0, sitY - restHipY, 0] });
    },
  });

  // ── slumped over a desk: still in the chair, chest down on the desk, head on the arms
  const th = 86;
  const kn = 90;
  out.push({
    name: 'CorpseSlumpedDesk',
    duration: 1,
    loop: true,
    info: { seatedHipsAboveFloor: seatedHipY(th, kn) },
    sample: (): Pose => {
      const rot: Record<string, Quat> = {};
      seatLegs(rot, th, kn, 8);
      rot.Spine = qx(30 * DEG);
      rot.Chest = qx(24 * DEG);
      rot.UpperChest = qx(14 * DEG);
      rot.Neck = qChain(qx(10 * DEG), qz(14 * DEG));
      rot.Head = qChain(qy(-60 * DEG), qx(10 * DEG));
      const pose: Pose = { rot, hips: [0, seatedHipY(th, kn) - restHipY, 0] };
      // the arms folded on the desk in front of the face (the head turned, cheek on them)
      const wp = worldPose(sk, pose);
      const h = wp.pos[sk.index.Head];
      grips(pose, rot, ([1, -1] as const).map((s) => ({ side: s, at: [s * 0.09 * H, h[1] - 0.05 * H, h[2] + 0.02 * H], world: true, axis: [-s, 0, 0.2], fingers: [-s * 0.6, -0.2, 0.8], elbow: [1, -0.3, 0.2] })) as Grip[]);
      return pose;
    },
  });

  // ── curled on the side, knees drawn up (fetal)
  const lie = d.hipHD * 0.95;
  out.push({
    name: 'CorpseCurled',
    duration: 1,
    loop: true,
    info: { lying: 'side' },
    sample: (): Pose => {
      const rot: Record<string, Quat> = {};
      // on the right side: the whole body rolled 90° about +Z, then curled forward
      rot.Hips = qz(-88 * DEG);
      rot.Spine = qx(22 * DEG);
      rot.Chest = qx(18 * DEG);
      rot.UpperChest = qx(10 * DEG);
      rot.Neck = qx(18 * DEG);
      rot.Head = qx(14 * DEG);
      setLeg(rot, 'Left', leg(85, 110, 10));
      setLeg(rot, 'Right', leg(70, 120, 10));
      rot.LeftUpperArm = qChain(qx(-70 * DEG), qz(-60 * DEG));
      rot.LeftLowerArm = qx(-60 * DEG);
      rot.RightUpperArm = qChain(qx(-60 * DEG), qz(70 * DEG));
      rot.RightLowerArm = qx(-80 * DEG);
      return liftOffFloor(sk, { rot, hips: [0, lie - restHipY, 0] });
    },
  });

  // ── floating in water (a flooded station): limp, slowly drifting and turning
  out.push({
    name: 'CorpseFloating',
    duration: 8,
    loop: true,
    info: { note: 'in place, centred on the hips; the game drifts it' },
    sample: (t): Pose => {
      const ph = (TAU * t) / 8;
      const rot: Record<string, Quat> = {};
      rot.Hips = qChain(qx((-60 + 6 * Math.sin(ph)) * DEG), qz(8 * Math.sin(ph + 1) * DEG));
      rot.Spine = qx((14 + 4 * Math.sin(ph + 0.5)) * DEG);
      rot.Chest = qx(8 * DEG);
      rot.Neck = qx((24 + 6 * Math.sin(ph + 1.2)) * DEG);
      rot.Head = qx(12 * DEG);
      for (const s of [1, -1] as const) {
        const S = s > 0 ? 'Left' : 'Right';
        const sway = Math.sin(ph + (s > 0 ? 0 : 2));
        rot[`${S}UpperArm`] = qChain(qz(s * (-25 + 10 * sway) * DEG), qx((-35 + 12 * sway) * DEG));
        rot[`${S}LowerArm`] = qx((-30 + 10 * sway) * DEG);
        setLeg(rot, S, leg(20 + 10 * sway, 40 + 15 * Math.sin(ph + (s > 0 ? 1 : 3)), 30), 6);
      }
      return { rot, hips: [0, 0.02 * H * Math.sin(ph), 0] };
    },
  });
  return out;
}
