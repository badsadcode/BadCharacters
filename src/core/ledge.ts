/**
 * Ledges, narrow edges and falling: hanging from a ledge and shimmying along it, climbing up and
 * down, letting go and catching it, stepping off a drop, falling and landing, and edging along a
 * wall facing it or with your back to it (narrow ledges).
 *
 * Where things are (all in each clip's `info`, exported as extras.props, metres):
 * - Ledge* clips: the ORIGIN is the ledge edge, on its top surface, at the wall face; the wall
 *   is the plane z = 0 below the ledge, the character hangs on the -Z side facing +Z.
 * - DropDown, Fall*, WallHug*: the origin is on the floor under the character, as usual.
 * - Moving clips are in place; `speed` says how fast to move the character (m/s) along X.
 */
import { add, DEG, lerp, norm, qChain, qMul, Quat, qx, qy, qz, QI, V3 } from './math';
import { Clip, Pose, worldPose } from './anim';
import type { Grip, Kit } from './actions';

const TAU = Math.PI * 2;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const key = (times: number[], vals: number[], t: number) => {
  if (t <= times[0]) return vals[0];
  for (let i = 0; i < times.length - 1; i++) if (t <= times[i + 1]) return lerp(vals[i], vals[i + 1], ease((t - times[i]) / (times[i + 1] - times[i])));
  return vals[vals.length - 1];
};
const mix = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

export function ledgeClips(kit: Kit): Clip[] {
  const { sk, clips, grips, body, leg, drop, restHipY } = kit;
  const d = sk.dims;
  const u = d.u;
  const H = d.H;
  const armReach = d.upperArmLen + d.foreArmLen;
  const torsoUp = d.shoulderY - d.hipY; // hips → shoulders
  const out: Clip[] = [];
  const idle = clips.find((c) => c.name === 'Idle')!;

  const setLeg = (rot: Record<string, Quat>, S: 'Left' | 'Right', l: [Quat, Quat, Quat], abduct = 0) => {
    const s = S === 'Left' ? 1 : -1;
    rot[`${S}UpperLeg`] = abduct ? qMul(qz(s * abduct * DEG), l[0]) : l[0];
    rot[`${S}LowerLeg`] = l[1];
    rot[`${S}Foot`] = abduct ? qMul(qz(-s * abduct * DEG), l[2]) : l[2];
  };
  /** hands hanging by the sides (world) */
  const hanging = (pose: Pose): Grip[] => {
    const wp = worldPose(sk, pose);
    return ([1, -1] as const).map((s) => {
      const sh = wp.pos[sk.index[s > 0 ? 'LeftUpperArm' : 'RightUpperArm']];
      return { side: s, at: [sh[0] + s * 0.04 * u, sh[1] - armReach * 0.95 - d.handLen * 0.35, sh[2] + 0.02 * u], world: true, axis: [0, 0, 1], fingers: [0, -1, 0] } as Grip;
    });
  };
  const blend = (a: Grip[], b: Grip[], k: number): Grip[] => a.map((g, i) => ({ ...g, at: mix(g.at, b[i].at, k), axis: mix(g.axis, b[i].axis, k), fingers: mix(g.fingers, b[i].fingers, k) }));

  // ───────────────────────────────────────────────────────── hanging from a ledge
  const handX = 0.17 * H;
  /** a hand gripping the ledge edge: palm on top, fingers curled over toward the wall face */
  const onLedge = (s: 1 | -1, x: number, lift = 0): Grip => ({ side: s, at: [x, 0.012 * u + lift, 0.035 * u], world: true, axis: [-s, 0, 0], fingers: [0, -0.35, 1], elbow: [0.4, -0.2, -1] });
  // hanging: shoulders an almost-straight arm below the hands, body just off the wall
  const hangHipsY = -(torsoUp + armReach * 0.9 + d.handLen * 0.35);
  const hangHipsZ = -(d.chestHD + 0.06 * u);
  const hangPose = (t: number, x = 0, sway = 1) => {
    const ph = (TAU * t) / 3;
    const { rot } = body(t, { lean: -4 });
    const k = sway;
    setLeg(rot, 'Left', leg(-2 + 4 * k * Math.sin(ph), 12 + 4 * k * Math.sin(ph + 1), -40));
    setLeg(rot, 'Right', leg(-5 + 4 * k * Math.sin(ph + 2), 16 + 4 * k * Math.sin(ph + 3), -40));
    rot.Head = qMul(qx(-12 * DEG), rot.Head ?? QI);
    const pose: Pose = { rot, hips: [x + 0.01 * u * k * Math.sin(ph), hangHipsY - restHipY + 0.004 * u * k * Math.sin(ph * 2), hangHipsZ] };
    return { rot, pose };
  };
  const ledgeInfo = { origin: 'ledge edge: top surface at the wall face', hangHipsBelowLedge: -hangHipsY, hangHipsFromWall: -hangHipsZ, handsApart: 2 * handX };
  out.push({
    name: 'LedgeHang',
    duration: 3,
    loop: true,
    info: ledgeInfo,
    sample: (t) => {
      const { rot, pose } = hangPose(t);
      grips(pose, rot, [onLedge(1, handX), onLedge(-1, -handX)]);
      return pose;
    },
  });

  // shimmy: in place; planted hands slide back as the character moves, the lead hand reaches on
  const shimT = 1.3;
  const step = 0.22 * H;
  for (const dir of [1, -1] as const) {
    out.push({
      name: dir > 0 ? 'LedgeShimmyLeft' : 'LedgeShimmyRight',
      duration: shimT,
      loop: true,
      info: { ...ledgeInfo, speed: Math.round((step / shimT) * 1000) / 1000, direction: dir > 0 ? '+X (character left)' : '-X (character right)' },
      sample: (t) => {
        const f = t / shimT;
        // (breathing and sway run once per loop so it closes seamlessly)
        const { rot, pose } = hangPose(t * (3 / shimT), 0, 0.5);
        // hips lean toward the move a little at the reach
        pose.hips[0] += dir * 0.015 * u * Math.sin(TAU * f);
        rot.Spine = qMul(qz(-dir * 3 * Math.sin(TAU * f) * DEG), rot.Spine ?? QI);
        // the lead hand (on the side we move to) lifts and reaches during the first half,
        // the trailing hand closes up during the second; on the ledge, both slide back
        const hand = (s: 1 | -1) => {
          const lead = s === dir;
          const p = (f + (lead ? 0 : 0.5)) % 1;
          // 0 … 0.6 planted (slides back by a step), 0.6 … 1 in the air (jumps forward a step)
          const back = p < 0.6 ? p / 0.6 : 1 - ease((p - 0.6) / 0.4);
          const lift = p < 0.6 ? 0 : 0.03 * u * Math.sin(((p - 0.6) / 0.4) * Math.PI);
          return onLedge(s, s * handX + dir * step * (0.5 - back), lift);
        };
        grips(pose, rot, [hand(1), hand(-1)]);
        // legs swing with the hands
        setLeg(rot, 'Left', leg(-2, 16, -40), dir * 4 * Math.sin(TAU * f));
        setLeg(rot, 'Right', leg(-4, 16, -40), dir * 4 * Math.sin(TAU * f));
        return pose;
      },
    });
  }

  // climbing up: pull, knee onto the ledge, crouch on top, stand ~0.35 m in
  const topZ = 0.3 * H;
  const crouchTh = 70;
  const crouchKn = 115;
  const upTimes = [0, 0.55, 0.85, 1.15, 1.5, 1.95, 2.4];
  out.push({
    name: 'LedgeClimbUp',
    duration: 2.4,
    loop: false,
    travel: [0, restHipY - hangHipsY, topZ - hangHipsZ],
    info: { ...ledgeInfo, endsStandingAt: [0, 0, topZ] },
    sample: (t) => {
      // pull up, lean over the edge with the hips kept back, the lead foot up onto the top, then the
      // hips forward and the trailing knee tucked up over the edge, crouch, stand
      // (the right foot is on the top by 1.15: push up on it before the left knee swings through)
      const hTimes = [0, 0.55, 0.85, 1.15, 1.35, 1.5, 1.95, 2.4];
      const hy = key(hTimes, [hangHipsY, 0.08 * H - torsoUp, 0.23 * H, 0.18 * H, 0.32 * H, restHipY - drop(crouchTh, crouchKn) + 0.02 * H, restHipY - drop(crouchTh * 0.5, crouchKn * 0.5), restHipY], t);
      const hz = key(hTimes, [hangHipsZ, -0.12 * H, -0.11 * H, -0.07 * H, -0.02 * H, topZ * 0.55, topZ * 0.9, topZ], t);
      const lean = key(upTimes, [-4, 18, 48, 40, 30, 12, 0], t);
      const { rot } = body(t, { lean });
      const pose: Pose = { rot, hips: [0, hy - restHipY, hz] };
      const rt = key(hTimes, [2, -10, -5, 110, 75, crouchTh, crouchTh * 0.5, 2], t);
      const rk = key(hTimes, [18, 60, 70, 140, 95, crouchKn, crouchKn * 0.5, 4], t);
      const lTimes = [0, 0.55, 0.85, 1.15, 1.35, 1.5, 1.95, 2.4];
      const lt = key(lTimes, [6, -8, -15, -12, 45, crouchTh, crouchTh * 0.5, 2], t);
      const lk = key(lTimes, [14, 30, 40, 40, 150, crouchKn, crouchKn * 0.5, 4], t);
      setLeg(rot, 'Left', leg(lt, lk, t > 1.45 ? lk - lt : -40));
      setLeg(rot, 'Right', leg(rt, rk, t > 1.1 ? rk - rt : -40));
      rot.Head = qMul(qx(key(upTimes, [-12, -6, 10, 10, 6, 0, 0], t) * DEG), rot.Head ?? QI);
      const off = key(upTimes, [0, 0, 0, 0, 0.4, 1, 1], t);
      const hold = [onLedge(1, handX), onLedge(-1, -handX)];
      // pressing down on the top once the chest is over the edge
      const press = key(upTimes, [0, 0, 1, 1, 1, 1, 1], t);
      const top = hold.map((g) => ({ ...g, at: [g.at[0], 0.012 * u, lerp(0.035 * u, 0.12 * H, press)] as V3, axis: [-g.side * 0.6, 0.1, 0.8] as V3, fingers: [g.side * 0.1, -0.2, 1] as V3 }));
      grips(pose, rot, off > 0 ? blend(top, hanging(pose), off) : press > 0 ? blend(hold, top, press) : hold);
      return pose;
    },
  });

  // climbing down: back to the edge, crouch, lower the legs over, hands to the edge, hang
  out.push({
    name: 'LedgeClimbDown',
    duration: 2.4,
    loop: false,
    travel: [0, hangHipsY - restHipY, hangHipsZ - topZ],
    info: { ...ledgeInfo, startsStandingAt: [0, 0, topZ], facing: '+Z (back to the drop)' },
    sample: (t) => {
      const T = 2.4 - t; // the climb-up, backwards, with a softer start
      const c = out.find((x) => x.name === 'LedgeClimbUp')!;
      return c.sample(Math.max(0, T));
    },
  });

  // letting go: hands open, the body drops away from the ledge into a fall
  out.push({
    name: 'LedgeLetGo',
    duration: 0.7,
    loop: false,
    travel: [0, -0.9 * H, -0.08 * H],
    info: { ...ledgeInfo, then: 'Fall' },
    sample: (t) => {
      const k = ease(t / 0.7);
      const fall = 0.9 * H * (t / 0.7) ** 2;
      const { rot, pose } = hangPose(t, 0, 0);
      pose.hips[1] -= fall;
      pose.hips[2] -= 0.08 * H * k;
      const up = [onLedge(1, handX), onLedge(-1, -handX)];
      const loose = up.map((g) => ({ ...g, at: [g.at[0] * 1.3, g.at[1] - 0.15 * H - fall, g.at[2] - 0.12 * H] as V3, fingers: [g.side * 0.3, 0.6, -0.4] as V3 }));
      grips(pose, rot, blend(up, loose, k));
      return pose;
    },
  });

  // catching the ledge on the way down: from a fall, hands slap onto the edge, a jolt, settle into the hang
  out.push({
    name: 'LedgeGrab',
    duration: 0.8,
    loop: false,
    travel: [0, 0.35 * H, 0],
    info: { ...ledgeInfo, startsFrom: 'Fall, hips 0.35·H below the hang', then: 'LedgeHang' },
    sample: (t) => {
      const rise = key([0, 0.22, 0.38, 0.55, 0.8], [-0.35, -0.02, 0.03, -0.01, 0], t) * H;
      const reach = key([0, 0.2, 0.8], [0, 1, 1], t);
      const { rot, pose } = hangPose(t, 0, 0);
      pose.hips[1] += rise;
      pose.hips[2] += key([0, 0.3, 0.8], [-0.1 * H, -0.02 * H, 0], t);
      const kn = key([0, 0.25, 0.45, 0.8], [40, 50, 25, 16], t);
      setLeg(rot, 'Left', leg(20 * (1 - reach) - 2, kn, -40));
      setLeg(rot, 'Right', leg(14 * (1 - reach) - 5, kn + 6, -40));
      const grab = [onLedge(1, handX), onLedge(-1, -handX)];
      const flail = grab.map((g) => ({ ...g, at: [g.at[0] * 1.5, g.at[1] - 0.25 * H, g.at[2] - 0.1 * H] as V3 }));
      grips(pose, rot, reach < 1 ? blend(flail, grab, reach) : grab);
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── drops and falling
  const fallPose = (t: number, big = 1) => {
    const ph = (TAU * t) / 0.9;
    const rot: Record<string, Quat> = { ...idle.sample(0).rot };
    // arms up and out, windmilling a little; legs bicycling; back slightly arched
    for (const s of [1, -1] as const) {
      const S = s > 0 ? 'Left' : 'Right';
      rot[`${S}UpperArm`] = qChain(qz(s * (55 + 15 * big * Math.sin(ph + s)) * DEG), qx(-(20 * big * Math.sin(ph * 2 + s)) * DEG));
      rot[`${S}LowerArm`] = qx(-(20 + 15 * Math.sin(ph + 1)) * DEG);
    }
    setLeg(rot, 'Left', leg(30 + 20 * big * Math.sin(ph), 50 + 25 * big * Math.sin(ph + 1), 10));
    setLeg(rot, 'Right', leg(20 - 20 * big * Math.sin(ph), 45 - 25 * big * Math.sin(ph + 1), 10));
    rot.Spine = qx(-8 * DEG);
    rot.Head = qx(10 * DEG);
    return rot;
  };
  out.push({
    name: 'Fall',
    duration: 0.9,
    loop: true,
    info: { note: 'in place: the game drops the character; blend into FallLand on contact' },
    sample: (t) => ({ rot: fallPose(t), hips: [0, -drop(25, 48), 0] }),
  });
  const landTimes = [0, 0.08, 0.22, 0.55, 1.1];
  out.push({
    name: 'FallLand',
    duration: 1.1,
    loop: false,
    info: { note: 'starts in the Fall pose with the feet just touching; ends standing' },
    sample: (t) => {
      const th = key(landTimes, [25, 40, 75, 55, 2], t);
      const kn = key(landTimes, [48, 70, 130, 95, 4], t);
      const k = key(landTimes, [0, 0.6, 1, 1, 1], t);
      const fr = fallPose(0, 1 - k);
      const { rot } = body(t, { lean: key(landTimes, [0, 15, 32, 20, 0], t) });
      for (const b of ['LeftUpperArm', 'RightUpperArm', 'LeftLowerArm', 'RightLowerArm']) rot[b] = k < 1 ? fr[b] : rot[b];
      // arms come down to balance during the crouch
      if (k >= 1) {
        const pose0: Pose = { rot, hips: [0, -drop(th, kn), 0] };
        grips(pose0, rot, ([1, -1] as const).map((s) => ({ side: s, at: [s * 0.2 * H, d.hipY * 0.55, 0.15 * H], world: true, axis: [0, 0, 1], fingers: [s * 0.3, -1, 0.3] })) as Grip[]);
      }
      setLeg(rot, 'Left', leg(th, kn));
      setLeg(rot, 'Right', leg(th * 0.95, kn * 0.97));
      return { rot, hips: [0, -drop(th, kn), 0] };
    },
  });
  // stepping off a drop (about hip height) and landing a little ahead
  const dropH = 0.55 * H;
  const ddT = [0, 0.3, 0.55, 0.85, 1.05, 1.4, 2.0];
  out.push({
    name: 'DropDown',
    duration: 2.0,
    loop: false,
    travel: [0, -dropH, 0.45 * H],
    info: { dropHeight: dropH, edgeAhead: 0.12 * H, landsAt: [0, -dropH, 0.45 * H] },
    sample: (t) => {
      const fallT = Math.max(0, Math.min(1, (t - 0.3) / 0.55));
      const hy = key(ddT, [0, 0.02 * H, 0.02 * H - dropH * fallT ** 2, -dropH - drop(75, 130), -dropH - drop(55, 95), -dropH - drop(20, 30), -dropH], t);
      const hz = key(ddT, [0, 0.12 * H, 0.32 * H, 0.45 * H, 0.45 * H, 0.45 * H, 0.45 * H], t);
      const th = key(ddT, [2, 40, 30, 75, 55, 20, 2], t);
      const kn = key(ddT, [4, 60, 45, 130, 95, 30, 4], t);
      const { rot } = body(t, { lean: key(ddT, [0, 8, 0, 30, 20, 8, 0], t) });
      setLeg(rot, 'Left', leg(th, kn));
      setLeg(rot, 'Right', leg(key(ddT, [2, -10, 25, 72, 55, 20, 2], t), key(ddT, [4, 20, 50, 125, 95, 30, 4], t)));
      const pose: Pose = { rot, hips: [0, t < 0.3 ? -drop(th, kn) * 0 : hy, hz] };
      if (t >= 0.3) {
        const air = key(ddT, [0, 0, 1, 0.5, 0, 0, 0], t);
        const fr = fallPose(t, 0.4);
        if (air > 0) for (const b of ['LeftUpperArm', 'RightUpperArm', 'LeftLowerArm', 'RightLowerArm']) rot[b] = fr[b];
      }
      return pose;
    },
  });

  // ───────────────────────────────────────────────────────── edging along a wall (narrow ledges)
  const hugT = 1.5;
  const sideStep = 0.2 * H;
  const wallFront = d.chestHD + Math.max(d.breast, d.pecs, d.belly) + 0.04 * u;
  const wallBack = d.chestHD + 0.03 * u;
  /** feet sliding sideways in place: the lead foot steps out, the other closes up */
  const sidestepLegs = (rot: Record<string, Quat>, f: number, dir: number, moving: boolean, knees: number) => {
    for (const s of [1, -1] as const) {
      const S = s > 0 ? 'Left' : 'Right';
      const lead = s === dir;
      const p = (f + (lead ? 0 : 0.5)) % 1;
      // planted 0 … 0.6 (slides back), swing 0.6 … 1 (steps on)
      const back = p < 0.6 ? p / 0.6 : 1 - ease((p - 0.6) / 0.4);
      const lift = p < 0.6 ? 0 : Math.sin(((p - 0.6) / 0.4) * Math.PI);
      const x = moving ? dir * sideStep * (0.5 - back) * 0.5 : 0;
      // abduction that puts the foot at x (sign: out for its own side)
      const ab = (Math.asin(Math.max(-0.5, Math.min(0.5, x / d.hipY))) / DEG) * s + 3;
      setLeg(rot, S, leg(0, knees + (moving ? 18 * lift : 0), 0), ab);
    }
  };
  for (const facing of ['Front', 'Back'] as const) {
    for (const dir of [0, 1, -1] as const) {
      const moving = dir !== 0;
      out.push({
        name: `WallHug${facing}${dir === 0 ? '' : dir > 0 ? 'Left' : 'Right'}`,
        duration: moving ? hugT : 3,
        loop: true,
        info: {
          ...(facing === 'Front' ? { wallAhead: wallFront } : { wallBehind: wallBack }),
          ...(moving ? { speed: Math.round(((sideStep * 0.5) / hugT) * 1000) / 1000, direction: dir > 0 ? '+X (character left)' : '-X (character right)' } : {}),
        },
        sample: (t) => {
          const f = moving ? t / hugT : 0;
          const ph = (TAU * t) / 3;
          const { rot } = body(t, { lean: facing === 'Front' ? 2 : -3 });
          sidestepLegs(rot, f, dir || 1, moving, facing === 'Front' ? 6 : 4);
          // look along the wall (the way we're going, or glancing both ways when still)
          const look = moving ? dir * 65 : 50 * Math.sin(ph * 0.5);
          rot.Neck = qy(look * 0.35 * DEG);
          rot.Head = qMul(qy(look * 0.65 * DEG), rot.Head ?? QI);
          const sway = moving ? 0.01 * u * Math.sin(TAU * f * 2) : 0;
          const pose: Pose = { rot, hips: [dir * sway, -drop(0, facing === 'Front' ? 6 : 4) * 0, 0] };
          // palms flat on the wall, sliding along with the steps
          const hands = ([1, -1] as const).map((s) => {
            const lead = s === (dir || 1);
            const p = (f + (lead ? 0.15 : 0.65)) % 1;
            const back = p < 0.6 ? p / 0.6 : 1 - ease((p - 0.6) / 0.4);
            const x = s * 0.3 * H + (moving ? dir * sideStep * (0.5 - back) * 0.5 : 0);
            return facing === 'Front'
              ? ({ side: s, at: [x, d.shoulderY + 0.02 * H, wallFront - 0.008 * u], world: true, axis: [-s, 0.3, 0], fingers: [s * 0.3, 1, 0], elbow: [0.8, -1, -0.3] } as Grip)
              : ({ side: s, at: [x, d.hipY + 0.06 * H, -wallBack + 0.008 * u], world: true, axis: [-s * 0.8, -0.5, 0], fingers: [s * 0.5, -0.8, 0], elbow: [0.9, -0.3, 0.6] } as Grip);
          });
          grips(pose, rot, hands);
          return pose;
        },
      });
    }
  }
  void norm;
  void add;
  return out;
}
