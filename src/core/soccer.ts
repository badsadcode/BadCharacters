/**
 * The soccer set: moving (ready stance, jog, sprint, dribble, backpedal, side shuffle), kicking (pass,
 * shot, chip, cross, volley), heading and ball control, the throw-in, tackles, a celebration, and the
 * goalkeeper's set (ready, dives, catches, punt, throw).
 *
 * Built on the natural toolkit: feet on their own timelines solved with IK, hips riding on the legs,
 * motion flowing through its keys. Right-footed; the character starts facing +Z. Every clip that
 * touches the ball says where the ball is and when (`extras.props.ballAt` in metres from the start,
 * `ballTime` in seconds) so the game can put the ball there. Kicks and slides that move the player
 * report `extras.travel` like the other traversal clips.
 */
import type { Clip, Pose } from './anim';
import { worldPose } from './anim';
import { frameMap, solveArm } from './hold';
import { cross, norm, qNorm, Quat, V3 } from './math';
import { footClip, gaitClip, gaitFoot, spline, type ArmKeys, type BodyKeys, type FootKeys, type Keys, type NaturalCtx, type Track } from './natural';

const BALL_R = 0.11;
const val = (tr: Track | undefined, t: number) => (!tr ? 0 : typeof tr === 'function' ? tr(t) : spline(tr, t));
const nlerp = (a: Quat, b: Quat, w: number): Quat => {
  const sg = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qNorm([a[0] + (sg * b[0] - a[0]) * w, a[1] + (sg * b[1] - a[1]) * w, a[2] + (sg * b[2] - a[2]) * w, a[3] + (sg * b[3] - a[3]) * w]);
};

/** a hand target: palm centre (world), the way the palm faces and the fingers point, and how much it applies */
export interface HandSpec {
  w: number;
  at: V3;
  palm: V3;
  fingers: V3;
  elbow?: V3;
}

/** the same clip mirrored left ↔ right (a dive to the other side, a shuffle the other way) */
export function mirrorClip(clip: Clip, name: string): Clip {
  const flip = (q: Quat): Quat => [q[0], -q[1], -q[2], q[3]];
  const swap = (n: string) => (n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n);
  const mirrorV = (v: number[] | undefined) => (v ? [-v[0], v[1], v[2]] : v);
  const info = clip.info ? { ...clip.info } : undefined;
  if (info?.ballAt && Array.isArray(info.ballAt)) info.ballAt = mirrorV(info.ballAt as number[]) as number[];
  return {
    ...clip,
    name,
    info,
    travel: clip.travel ? (mirrorV(clip.travel) as V3) : undefined,
    sample: (t) => {
      const p = clip.sample(t);
      const rot: Record<string, Quat> = {};
      for (const [k, q] of Object.entries(p.rot)) rot[swap(k)] = flip(q);
      return { ...p, rot, hips: [-p.hips[0], p.hips[1], p.hips[2]] };
    },
  };
}

export function soccerClips(ctx: NaturalCtx): Clip[] {
  const { sk } = ctx;
  const L = ctx.legLen;
  const d = sk.dims;
  const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
  const ax = Math.abs(rest.pos[sk.index.LeftFoot][0]); // ankles' distance from the centre line
  const ankleY = rest.pos[sk.index.LeftFoot][1];
  const chestY = rest.pos[sk.index.UpperChest][1];
  const topY = d.H; // top of the head
  const k = (v0: number, T: number, mid: Keys, v1 = v0): Keys => [[0, v0], ...mid, [T, v1]];
  const c = (v: number): Track => () => v;
  /** world x → each foot's outward offset from its rest spot */
  const lx = (wx: number) => wx - ax;
  const rx = (wx: number) => -(wx + ax);
  /** world ankle height → lift above the floor spot */
  const up = (y: number) => y - ankleY;

  // ── hands placed by IK (holding the ball, catching), blended over the body's own arms by w
  const hand = (pose: Pose, side: 1 | -1, h: HandSpec) => {
    if (h.w <= 0) return;
    const S = side > 0 ? 'Left' : 'Right';
    const before: Record<string, Quat> = { u: pose.rot[`${S}UpperArm`], l: pose.rot[`${S}LowerArm`], h: pose.rot[`${S}Hand`] };
    const f = norm(h.fingers);
    let p = norm(h.palm);
    p = norm([p[0] - f[0] * (p[0] * f[0] + p[1] * f[1] + p[2] * f[2]), p[1] - f[1] * (p[0] * f[0] + p[1] * f[1] + p[2] * f[2]), p[2] - f[2] * (p[0] * f[0] + p[1] * f[1] + p[2] * f[2])]);
    const thumb = side > 0 ? cross(p, f) : cross(f, p);
    const restDir = norm([d.armDir[0] * side, d.armDir[1], 0]);
    const hq = frameMap(restDir, [0, 0, 1], f, thumb);
    const back = d.handLen * 0.45;
    const wrist: V3 = [h.at[0] - f[0] * back - p[0] * 0.02, h.at[1] - f[1] * back - p[1] * 0.02, h.at[2] - f[2] * back - p[2] * 0.02];
    solveArm(sk, pose, side, wrist, hq, pose.rot, h.elbow);
    if (h.w < 1 && before.u) {
      pose.rot[`${S}UpperArm`] = nlerp(before.u, pose.rot[`${S}UpperArm`], h.w);
      pose.rot[`${S}LowerArm`] = nlerp(before.l ?? [0, 0, 0, 1], pose.rot[`${S}LowerArm`], h.w);
      pose.rot[`${S}Hand`] = nlerp(before.h ?? [0, 0, 0, 1], pose.rot[`${S}Hand`], h.w);
    }
  };
  /** both hands on a ball whose centre follows `ball(t)`, holding it with weight w(t) */
  const holdBall = (ball: (t: number) => V3, w: (t: number) => number, fingers: V3 = [0, 1, 0.3]) => (pose: Pose, t: number) => {
    const b = ball(t);
    const ww = Math.max(0, Math.min(1, w(t)));
    for (const s of [1, -1] as const) {
      const at: V3 = [b[0] + s * (BALL_R + 0.015), b[1], b[2]];
      hand(pose, s, { w: ww, at, palm: [-s, 0, 0], fingers, elbow: [0.6, -0.6, -0.5] });
    }
  };

  // ── arms by direction (body frame): handy sets
  const arm = (x: Track, y: Track, z: Track, elbow: Track): ArmKeys => ({ x, y, z, elbow });
  const hangArms = { L: arm(c(0.25), c(-0.95), c(0.06), c(18)), R: arm(c(0.25), c(-0.95), c(0.06), c(18)) };

  /** a ready, athletic body (knees soft, weight forward), with any tracks replaced */
  const body = (o: Partial<BodyKeys>): BodyKeys => ({
    hx: o.hx ?? c(0),
    hz: o.hz ?? c(0),
    hYaw: o.hYaw,
    hPitch: o.hPitch ?? c(5),
    hRoll: o.hRoll,
    spine: o.spine ?? c(5),
    chest: o.chest,
    spineRoll: o.spineRoll,
    spineYaw: o.spineYaw,
    head: o.head ?? c(-4),
    headYaw: o.headYaw,
    headRoll: o.headRoll,
    hy: o.hy,
    autoHips: o.autoHips ?? (o.hy ? undefined : { bend: c(0.04 * L) }),
    arms: o.arms ?? hangArms,
  });
  /** a foot on its rest spot, with any tracks replaced */
  const foot = (o: Partial<FootKeys> = {}): FootKeys => ({
    x: o.x ?? c(0),
    z: o.z ?? c(0),
    pitch: o.pitch ?? c(0),
    tuck: o.tuck ?? c(0),
    lift: o.lift,
    yaw: o.yaw,
    plant: o.plant ?? c(1),
    kneeYaw: o.kneeYaw,
    point: o.point,
  });
  const info = (more: Record<string, number | number[] | string>) => ({ soccer: 'right-footed', ...more });
  const out: Clip[] = [];
  const add = (cl: Clip) => out.push(cl);

  // ═════════════════════════════════════════════ moving
  // SoccerIdle: ready on the balls of the feet, a small shift from foot to foot, eyes up
  {
    const T = 2.4;
    const s = (t: number) => Math.sin((2 * Math.PI * t) / T);
    const b2 = (t: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * 2 * t) / T);
    add(
      footClip(
        ctx,
        'SoccerIdle',
        T,
        body({
          hx: (t) => 0.02 * L * s(t),
          hRoll: (t) => 2 * s(t),
          hPitch: c(8),
          spine: (t) => 8 + b2(t),
          head: c(-8),
          headYaw: (t) => 8 * Math.sin((2 * Math.PI * t) / T + 1),
          autoHips: { bend: c(0.07 * L) },
          arms: { L: arm(c(0.35), c(-0.85), c(0.2), (t) => 35 + 4 * b2(t)), R: arm(c(0.35), c(-0.85), c(0.2), (t) => 35 + 4 * b2(t)) },
        }),
        { L: foot({ x: c(0.04), z: c(0.04 * L), pitch: (t) => 8 + 6 * b2(t) }), R: foot({ x: c(0.04), z: c(-0.03 * L), pitch: (t) => 10 + 6 * b2(t) }) },
        { loop: true, info: info({}) },
      ),
    );
  }

  // SoccerJog / SoccerSprint: the natural run's gait with a footballer's numbers
  add(gaitClip(ctx, 'SoccerJog', { P: 0.8, stance: 0.38, travel: 1.7 * L, strike: 0.24 * L, lift: 0.22 * L, liftPeak: 0.45, bend: 0.045, run: true }, undefined, { info: info({ inPlace: 'like Run', speed: (1.7 * L) / 0.8 }) }));
  add(
    gaitClip(
      ctx,
      'SoccerSprint',
      { P: 0.62, stance: 0.3, travel: 2.85 * L, strike: 0.3 * L, lift: 0.42 * L, liftPeak: 0.42, bend: 0.055, run: true },
      (b) => {
        const hp = b.hPitch!;
        const sp = b.spine;
        b.hPitch = (t) => val(hp, t) + 5;
        b.spine = (t) => val(sp, t) + 6;
      },
      { info: info({ inPlace: 'like Run', speed: (2.85 * L) / 0.62 }) },
    ),
  );

  // SoccerDribble: a jog with the ball close; the right foot pushes it on with its laces every stride
  {
    const P = 0.8;
    const touchAt = 0.62; // phase of the right foot's swing where it meets the ball
    add(
      gaitClip(
        ctx,
        'SoccerDribble',
        { P, stance: 0.38, travel: 1.5 * L, strike: 0.2 * L, lift: 0.14 * L, liftPeak: 0.5, bend: 0.06, run: true },
        (b, f) => {
          const hp = b.hPitch!;
          const sp = b.spine;
          b.hPitch = (t) => val(hp, t) + 3;
          b.spine = (t) => val(sp, t) + 5;
          b.head = c(14); // eyes on the ball
          const rz = f.R.z;
          const rp = f.R.pitch;
          // the right foot reaches a little further forward and points at the touch
          const bump = (t: number) => {
            const u = (((t / P - 0.505) % 1) + 1) % 1;
            return Math.exp(-((u - touchAt) ** 2) / (2 * 0.06 ** 2));
          };
          f.R.z = (t) => val(rz, t) + 0.1 * L * bump(t);
          f.R.pitch = (t) => val(rp, t) + 25 * bump(t);
          f.R.yaw = (t) => -12 * bump(t);
        },
        { info: info({ inPlace: 'like Run', speed: (1.5 * L) / P, ballAt: [-0.02, BALL_R, 0.45 * L], ballTime: P * ((0.505 + touchAt) % 1), touchEvery: P }) },
      ),
    );
  }

  // SoccerBackpedal: running backwards on the balls of the feet, leaning forward
  {
    const P = 0.7;
    const st = 0.45;
    const travel = -1.1 * L;
    const ft = (offset: number, kk: number): FootKeys =>
      gaitFoot({ period: P, offset, stance: st, travel, strikeZ: -0.2 * L * kk, lift: 0.1 * L, liftPeak: 0.5, pitch: [[0, 22], [0.12, 10], [0.3, 6], [st, 18], [0.6, 25], [0.85, 30], [1, 22]] });
    add(
      footClip(
        ctx,
        'SoccerBackpedal',
        P,
        body({
          hPitch: c(14),
          spine: c(8),
          head: c(-16),
          hRoll: (t) => 3 * Math.cos((2 * Math.PI * t) / P),
          hx: (t) => 0.012 * L * Math.cos((2 * Math.PI * t) / P),
          autoHips: { bend: c(0.08 * L) },
          arms: {
            L: arm(c(0.3), c(-0.75), (t) => 0.15 - 0.25 * Math.cos((2 * Math.PI * t) / P), c(70)),
            R: arm(c(0.3), c(-0.75), (t) => 0.15 + 0.25 * Math.cos((2 * Math.PI * t) / P), c(70)),
          },
        }),
        { L: ft(0, 1), R: ft(0.5, 0.96) },
        { loop: true, info: info({ inPlace: 'like Run', speed: travel / P }) },
      ),
    );
  }

  // SoccerShuffleLeft (and Right, mirrored): side-steps without crossing the feet, low, arms out
  {
    const P = 0.6;
    const st = 0.6;
    const travel = 0.5 * L;
    const side = (offset: number, s: 1 | -1): FootKeys => {
      const g = gaitFoot({ period: P, offset, stance: st, travel, strikeZ: 0.12 * L, lift: 0.06 * L, liftPeak: 0.5, pitch: [[0, 12], [0.5, 10], [1, 12]] });
      // the gait's forward motion becomes sideways (toward +X, the character's left)
      const gz = g.z;
      // each foot's range is set so they come together but never cross: the leading foot reaches
      // out, the trailing one closes up to it
      const base = s > 0 ? 0.14 : 0.09;
      return { ...g, x: (t) => base + s * val(gz, t), z: c(0) };
    };
    const left = footClip(
      ctx,
      'SoccerShuffleLeft',
      P,
      body({
        hPitch: c(10),
        spine: c(6),
        head: c(-10),
        hy: undefined,
        autoHips: { bend: c(0.1 * L) },
        hRoll: (t) => 2.5 * Math.sin((2 * Math.PI * t) / P),
        arms: { L: arm(c(0.6), c(-0.6), c(0.25), c(40)), R: arm(c(0.6), c(-0.6), c(0.25), c(40)) },
      }),
      { L: side(0, 1), R: side(0.45, -1) },
      { loop: true, info: info({ inPlace: 'like Run (sideways, toward the character’s left)', speed: travel / P }) },
    );
    add(left);
    add(mirrorClip(left, 'SoccerShuffleRight'));
  }

  // ═════════════════════════════════════════════ kicking
  /**
   * a right-footed kick from standing: the left foot steps in beside the ball, the right leg swings
   * back, through the ball and on, lands ahead and the left steps up to it.
   */
  interface KickOpts {
    T: number;
    /** ball centre (world, from the start) */
    ball: V3;
    /** when the left foot plants, and when the right foot meets the ball */
    plant: number;
    contact: number;
    /** right ankle at the top of the backswing, at contact and at the end of the follow-through: [x, y, z] world */
    back: V3;
    hit: V3;
    follow: V3;
    /** inside of the foot (pass): the foot turned out; otherwise the laces (toes pointed) */
    inside?: boolean;
    /** body lean back at contact (deg, + back) and the arms' spread */
    leanBack: number;
    arms: number;
    /** where both feet end (z) */
    endZ: number;
    /** plant foot sideways distance from the ball (m) and how far behind it */
    plantSide: number;
    plantBack: number;
    /** sideways lean away from the kicking leg (deg) */
    sideLean?: number;
  }
  const kick = (name: string, o: KickOpts): Clip => {
    const { T, plant: tp, contact: tc } = o;
    const tb = tc - 0.14; // top of the backswing
    const tf = tc + 0.16; // end of the follow-through
    const tl = tc + 0.42; // right foot lands
    const te = Math.min(T - 0.12, tl + 0.3); // left foot up beside it
    const plantX = o.ball[0] + o.plantSide;
    const plantZ = o.ball[2] - o.plantBack;
    const hzHit = plantZ - 0.12 * L;
    const lean = o.leanBack;
    const sideLean = o.sideLean ?? 6;
    const bodyK = body({
      hz: k(0, T, [[0.12, -0.02 * L], [tp, plantZ - 0.25 * L], [tc, hzHit], [tf, hzHit + 0.12 * L], [tl, o.endZ - 0.1 * L], [te, o.endZ - 0.02 * L]], o.endZ),
      hx: k(0, T, [[0.12, -0.03 * L], [tp, plantX - 0.08 * L], [tc, plantX - 0.06 * L], [tl, -0.03 * L], [te, 0.01 * L]], 0),
      hYaw: k(0, T, [[tp - 0.08, -6], [tb, -18], [tc, 4], [tf, 14], [tl, 4]], 0),
      hPitch: k(5, T, [[tp, 8], [tb, 6 - lean * 0.3], [tc, 6 - lean], [tf, 4 - lean * 0.8], [tl, 6]], 3),
      hRoll: k(0, T, [[tp, 4], [tb, 6 + sideLean * 0.5], [tc, sideLean], [tf, sideLean * 0.6], [tl, 0]], 0),
      spine: k(5, T, [[tp, 10], [tb, 8], [tc, 14 - lean * 0.6], [tf, 8 - lean * 0.6], [tl, 6]], 4),
      spineRoll: k(0, T, [[tb, -sideLean * 0.6], [tc, -sideLean * 0.4], [tl, 0]], 0),
      spineYaw: k(0, T, [[tb, 16], [tc, -6], [tf, -18], [tl, -4]], 0),
      head: k(-4, T, [[tp, 14], [tc, 20], [tf, 6], [tl, -4]], -4),
      autoHips: { bend: k(0.03 * L, T, [[tp, 0.06 * L], [tc, 0.07 * L], [tl, 0.07 * L], [te, 0.04 * L]], 0.02 * L) },
      arms: {
        // the left arm swings out and forward against the kick, the right back and out
        L: arm(k(0.25, T, [[tb, 0.55 + 0.25 * o.arms], [tc, 0.75 * o.arms + 0.2], [tf, 0.5], [tl, 0.3]]), k(-0.95, T, [[tb, -0.4], [tc, -0.25], [tf, -0.5], [tl, -0.85]]), k(0.06, T, [[tb, 0.35], [tc, 0.25], [tf, -0.1], [tl, 0.05]]), k(18, T, [[tc, 30], [tl, 20]])),
        R: arm(k(0.25, T, [[tb, 0.45], [tc, 0.65 * o.arms + 0.15], [tf, 0.55], [tl, 0.3]]), k(-0.95, T, [[tb, -0.65], [tc, -0.45], [tf, -0.6], [tl, -0.9]]), k(0.06, T, [[tb, -0.35], [tc, -0.2], [tf, 0.25], [tl, 0.08]]), k(18, T, [[tc, 25], [tl, 18]])),
      },
    });
    const L1 = foot({
      x: k(0, T, [[0.14, 0], [tp, lx(plantX)], [te - 0.2, lx(plantX)], [te, 0]], 0),
      z: k(0, T, [[0.14, 0], [tp, plantZ], [te - 0.2, plantZ], [te, o.endZ]], o.endZ),
      lift: k(0, T, [[0.14, 0], [(0.14 + tp) / 2, 0.08 * L], [tp, 0], [te - 0.2, 0], [te - 0.1, 0.05 * L], [te, 0]], 0),
      pitch: k(0, T, [[0.12, 14], [tp - 0.04, -14], [tp, -10], [tp + 0.06, 0], [tc, 10], [tf, 22], [te - 0.2, 26], [te - 0.08, 0], [te, 0]], 0),
      yaw: k(0, T, [[tp, -8], [tf, 12], [te, 0]], 0),
      plant: k(1, T, [[0.14, 1], [0.15, 0], [tp - 0.01, 0], [tp, 1], [te - 0.2, 1], [te - 0.19, 0], [te - 0.01, 0], [te, 1]], 1),
    });
    const kx = (p: V3) => rx(p[0]);
    const R1 = foot({
      x: k(0, T, [[tp - 0.06, 0], [tb, kx(o.back)], [tc, kx(o.hit)], [tf, kx(o.follow)], [tl, rx(-ax)]], rx(-ax)),
      z: k(0, T, [[tp - 0.06, 0], [tb, o.back[2]], [tc, o.hit[2]], [tf, o.follow[2]], [tl, o.endZ]], o.endZ),
      lift: k(0, T, [[tp - 0.06, 0], [tb, up(o.back[1])], [tc, up(o.hit[1])], [tf, up(o.follow[1])], [tl - 0.08, 0.06 * L], [tl, 0]], 0),
      pitch: k(0, T, [[tp - 0.12, 0], [tp - 0.04, 34], [tp, 0], [tl - 0.04, -4], [tl, 0]], 0),
      yaw: o.inside ? k(0, T, [[tp, 0], [tb, -40], [tc, -80], [tf, -60], [tl, 0]], 0) : undefined,
      point: o.inside ? undefined : k(0, T, [[tp - 0.02, 0], [tb, 0.6], [tc, 1], [tf, 0.8], [tl - 0.06, 0]], 0),
      plant: k(1, T, [[tp - 0.07, 1], [tp - 0.06, 0], [tl - 0.01, 0], [tl, 1]], 1),
    });
    return footClip(ctx, name, T, bodyK, { L: L1, R: R1 }, { travel: [0, 0, o.endZ], info: info({ ballAt: o.ball, ballTime: tc }) });
  };
  const zb = 0.62 * L;
  // a pointed foot reaches below the ankle by about its length: laces kicks meet the ball that high
  const fl = d.footLen;
  const ball: V3 = [-0.03, BALL_R, zb];
  // pass: inside of the foot, a short swing, the body over the ball
  add(kick('SoccerPass', { T: 1.5, ball, plant: 0.42, contact: 0.6, back: [-ax - 0.02, ankleY + 0.12 * L, zb - 0.45 * L], hit: [-0.03 - 0.02, ankleY + 0.035, zb - 0.1], follow: [0.05, ankleY + 0.22 * L, zb + 0.55 * L], inside: true, leanBack: 0, arms: 0.4, endZ: zb + 0.25 * L, plantSide: 0.19, plantBack: 0.04 }));
  // shot: laces through the middle of the ball, a big swing, landing on the kicking foot
  add(kick('SoccerShot', { T: 1.65, ball, plant: 0.44, contact: 0.6, back: [-ax, ankleY + 0.55 * L, zb - 0.68 * L], hit: [-0.04, ankleY + 0.5 * fl, zb - 0.17], follow: [0.1, ankleY + 0.95 * L, zb + 0.85 * L], leanBack: -4, arms: 1, endZ: zb + 0.45 * L, plantSide: 0.21, plantBack: 0.06 }));
  // chip: a stab under the ball, short follow-through, leaning back
  add(kick('SoccerChip', { T: 1.5, ball, plant: 0.42, contact: 0.58, back: [-ax, ankleY + 0.32 * L, zb - 0.5 * L], hit: [-0.03, ankleY + 0.45 * fl, zb - 0.15], follow: [-0.03, ankleY + 0.42 * L, zb + 0.4 * L], leanBack: 12, arms: 0.7, endZ: zb + 0.2 * L, plantSide: 0.22, plantBack: 0.12 }));
  // cross: a long lofted ball: leaning back, the leg wrapping across the body
  add(kick('SoccerCross', { T: 1.7, ball, plant: 0.44, contact: 0.62, back: [-ax - 0.08 * L, ankleY + 0.45 * L, zb - 0.55 * L], hit: [-0.06, ankleY + 0.45 * fl, zb - 0.16], follow: [0.35 * L, ankleY + 0.9 * L, zb + 0.65 * L], leanBack: 14, arms: 1, endZ: zb + 0.35 * L, plantSide: 0.25, plantBack: 0.1, sideLean: 12 }));
  // volley: the ball at knee height, struck from the side, leaning right away from it
  {
    const vb: V3 = [-0.08, 0.5 * L, 0.55 * L];
    add(kick('SoccerVolley', { T: 1.6, ball: vb, plant: 0.4, contact: 0.6, back: [-ax - 0.35 * L, ankleY + 0.4 * L, zb - 0.45 * L], hit: [-0.05 - 0.05 * L, vb[1] - 0.02, vb[2] - 0.12], follow: [0.35 * L, ankleY + 0.55 * L, zb + 0.1 * L], leanBack: 6, arms: 1.2, endZ: zb + 0.25 * L, plantSide: 0.3, plantBack: 0.05, sideLean: 26 }));
  }

  // ═════════════════════════════════════════════ heading & control
  // SoccerHeader: standing: arch back, eyes on the ball, snap the forehead through it
  {
    const T = 1.2;
    const tc = 0.55;
    add(
      footClip(
        ctx,
        'SoccerHeader',
        T,
        body({
          hz: k(0, T, [[0.35, -0.04 * L], [tc, 0.05 * L], [0.8, 0.02 * L]], 0),
          hPitch: k(5, T, [[0.35, -6], [tc, 12], [0.75, 8]], 5),
          spine: k(5, T, [[0.35, -16], [tc, 18], [0.75, 10]], 5),
          chest: k(2, T, [[0.35, -8], [tc, 8]], 2),
          head: k(-4, T, [[0.2, -26], [0.4, -30], [tc, 4], [0.75, 0]], -4),
          autoHips: { bend: k(0.04 * L, T, [[0.35, 0.09 * L], [tc, 0.03 * L], [0.8, 0.05 * L]], 0.04 * L) },
          arms: {
            L: arm(k(0.25, T, [[0.35, 0.75], [tc, 0.65], [0.85, 0.35]]), k(-0.95, T, [[0.35, -0.1], [tc, -0.35], [0.85, -0.85]]), k(0.06, T, [[0.35, 0.2], [tc, 0.35], [0.85, 0.1]]), k(18, T, [[0.35, 45], [tc, 30]])),
            R: arm(k(0.25, T, [[0.38, 0.72], [tc + 0.03, 0.62], [0.88, 0.35]]), k(-0.95, T, [[0.38, -0.15], [tc + 0.03, -0.4], [0.88, -0.85]]), k(0.06, T, [[0.38, 0.15], [tc + 0.03, 0.3], [0.88, 0.1]]), k(18, T, [[0.38, 42], [tc, 28]])),
          },
        }),
        { L: foot({ z: c(0.12 * L), pitch: k(0, T, [[tc, 8], [0.8, 0]]) }), R: foot({ z: c(-0.1 * L), pitch: k(0, T, [[0.35, 0], [tc, 24], [0.8, 6]]) }) },
        { info: info({ ballAt: [0, topY - 0.08, 0.16 * L], ballTime: tc }) },
      ),
    );
  }

  // SoccerJumpHeader: a two-footed leap, arched back at the top, the head snapping through the ball
  {
    const T = 1.75;
    const tOffL = 0.48;
    const tOffR = 0.5;
    const tLand = 1.0;
    const tc = 0.72;
    const hTake = 0.03 * L;
    // ballistic flight
    const flightKeys: Keys = [];
    const Tf = tLand - tOffL;
    const v0 = (0.02 * L - hTake + (9.81 * Tf * Tf) / 2) / Tf;
    for (let i = 1; i < 6; i++) {
      const tau = (i / 6) * Tf;
      flightKeys.push([tOffL + tau, hTake + v0 * tau - (9.81 * tau * tau) / 2]);
    }
    add(
      footClip(
        ctx,
        'SoccerJumpHeader',
        T,
        body({
          hy: [[0, 0], [0.12, -0.03 * L], [0.36, -0.24 * L], [0.42, -0.18 * L], [tOffL, hTake], ...flightKeys, [tLand, 0.02 * L], [1.12, -0.2 * L], [1.24, -0.25 * L], [1.45, -0.08 * L], [T, 0]],
          hz: k(0, T, [[0.36, -0.05 * L], [tc, 0.04 * L], [1.2, 0.03 * L]], 0),
          hPitch: k(0, T, [[0.36, 10], [0.6, -8], [tc, 10], [1.2, 8]], 0),
          spine: k(0, T, [[0.36, 22], [0.62, -18], [tc, 20], [0.9, 8], [1.2, 18]], 0),
          chest: k(0, T, [[0.62, -8], [tc, 8]], 0),
          head: k(0, T, [[0.36, -16], [0.6, -30], [tc, 6], [1.2, -10]], 0),
          hRoll: k(0, T, [[0.6, 2], [tc, -2], [1.1, 1]], 0),
          arms: {
            // arms swing back for the jump, up and out in the air (elbows out for space), then down
            L: arm(k(0.25, T, [[0.36, 0.25], [0.55, 0.7], [tc, 0.6], [1.1, 0.5]]), k(-0.95, T, [[0.36, -0.6], [0.55, 0.25], [tc, 0.05], [1.1, -0.3]]), k(0.06, T, [[0.36, -0.7], [0.55, 0.45], [tc, 0.35], [1.1, 0.4]]), k(18, T, [[0.55, 60], [tc, 70], [1.1, 30]])),
            R: arm(k(0.25, T, [[0.38, 0.25], [0.57, 0.68], [tc, 0.62], [1.12, 0.5]]), k(-0.95, T, [[0.38, -0.6], [0.57, 0.2], [tc, 0.0], [1.12, -0.35]]), k(0.06, T, [[0.38, -0.65], [0.57, 0.4], [tc, 0.3], [1.12, 0.35]]), k(18, T, [[0.57, 58], [tc, 72], [1.12, 30]])),
          },
        }),
        {
          L: foot({ pitch: k(0, T, [[0.32, 0], [0.42, 24], [tOffL, 40], [0.65, 30], [0.92, 16], [tLand + 0.02, 8], [1.1, 0]]), tuck: k(0, T, [[tOffL, 0], [0.6, 0.12 * L], [0.8, 0.16 * L], [0.94, 0.04 * L], [tLand + 0.02, 0]]), z: k(0, T, [[0.8, 0.03], [tLand, 0.04 * L], [1.4, 0.04 * L]], 0) }),
          R: foot({ pitch: k(0, T, [[0.34, 0], [0.44, 20], [tOffR, 44], [0.67, 34], [0.92, 14], [tLand - 0.02, 6], [1.08, 0]]), tuck: k(0, T, [[tOffR, 0], [0.62, 0.08 * L], [0.82, 0.1 * L], [0.94, 0.02 * L], [tLand - 0.02, 0]]) }),
        },
        { info: info({ ballAt: [0, topY + 0.25 * L, 0.18 * L], ballTime: tc }) },
      ),
    );
  }

  // SoccerTrapFoot: the right foot rises to meet a dropping ball and gives with it, settling it dead
  {
    const T = 1.3;
    const tc = 0.5;
    add(
      footClip(
        ctx,
        'SoccerTrapFoot',
        T,
        body({
          hz: k(0, T, [[0.3, -0.03 * L], [tc, -0.04 * L], [0.8, 0.0]], 0),
          hx: k(0, T, [[0.2, 0.04 * L], [0.85, 0.04 * L]], 0),
          hPitch: k(5, T, [[0.3, 2], [tc, 8], [0.85, 6]], 5),
          hRoll: k(0, T, [[0.3, 5], [0.8, 4]], 0),
          spine: k(5, T, [[0.3, 6], [tc, 12], [0.85, 8]], 5),
          head: k(-4, T, [[0.2, 10], [tc, 28], [0.85, 16]], -4),
          autoHips: { bend: k(0.04 * L, T, [[0.3, 0.06 * L], [0.85, 0.06 * L]], 0.04 * L) },
          arms: { L: arm(k(0.25, T, [[0.3, 0.55], [0.9, 0.35]]), k(-0.95, T, [[0.3, -0.55], [0.9, -0.85]]), k(0.06, T, [[0.3, 0.2]]), k(18, T, [[0.3, 35]])), R: arm(k(0.25, T, [[0.32, 0.6], [0.92, 0.35]]), k(-0.95, T, [[0.32, -0.5], [0.92, -0.85]]), k(0.06, T, [[0.32, 0.0]]), k(18, T, [[0.32, 30]])) },
        }),
        {
          L: foot({ pitch: k(0, T, [[0.3, 4], [0.85, 4]]) }),
          R: foot({
            z: k(0, T, [[0.18, 0], [0.38, 0.3 * L], [tc, 0.28 * L], [0.68, 0.18 * L], [0.95, 0.06 * L], [1.1, 0]], 0),
            lift: k(0, T, [[0.18, 0], [0.38, 0.32 * L], [tc, 0.3 * L], [0.68, 0.12 * L], [0.95, 0.02 * L], [1.1, 0]], 0),
            pitch: k(0, T, [[0.16, 20], [0.3, -10], [tc, -20], [0.7, -6], [1.0, 0]], 0),
            yaw: k(0, T, [[0.3, -30], [tc, -45], [0.9, -15]], 0),
            plant: k(1, T, [[0.17, 1], [0.18, 0], [1.09, 0], [1.1, 1]], 1),
          }),
        },
        { info: info({ ballAt: [-0.05, ankleY + 0.32 * L + 0.08, 0.32 * L], ballTime: tc }) },
      ),
    );
  }

  // SoccerTrapChest: lean back, arms wide, chest up to take the ball, then let it drop with a turn
  {
    const T = 1.6;
    const tc = 0.55;
    add(
      footClip(
        ctx,
        'SoccerTrapChest',
        T,
        body({
          hz: k(0, T, [[0.35, -0.03 * L], [tc, -0.06 * L], [0.9, -0.01 * L]], 0),
          hPitch: k(5, T, [[0.35, -6], [tc, -10], [0.85, 6], [1.1, 4]], 5),
          spine: k(5, T, [[0.35, -14], [tc, -18], [0.8, 10], [1.1, 8]], 5),
          chest: k(2, T, [[0.35, -10], [tc, -12], [0.8, 6]], 2),
          hYaw: k(0, T, [[tc, 0], [0.9, -14], [1.2, -8]], 0),
          spineYaw: k(0, T, [[0.9, -10]], 0),
          head: k(-4, T, [[0.3, -10], [tc, 24], [0.85, 26], [1.1, 10]], -4),
          autoHips: { bend: k(0.04 * L, T, [[0.35, 0.08 * L], [0.9, 0.08 * L]], 0.04 * L) },
          arms: {
            L: arm(k(0.25, T, [[0.35, 0.85], [tc, 0.9], [0.95, 0.4]]), k(-0.95, T, [[0.35, -0.3], [tc, -0.35], [0.95, -0.8]]), k(0.06, T, [[0.35, -0.2], [tc, -0.3], [0.95, 0.1]]), k(18, T, [[0.35, 25]])),
            R: arm(k(0.25, T, [[0.37, 0.85], [tc + 0.02, 0.9], [0.97, 0.4]]), k(-0.95, T, [[0.37, -0.3], [tc + 0.02, -0.35], [0.97, -0.8]]), k(0.06, T, [[0.37, -0.2], [tc + 0.02, -0.3], [0.97, 0.1]]), k(18, T, [[0.37, 25]])),
          },
        }),
        { L: foot({ z: c(0.1 * L), pitch: k(0, T, [[tc, 6]]) }), R: foot({ z: c(-0.12 * L), pitch: k(0, T, [[tc, 14], [1.0, 4]]) }) },
        { info: info({ ballAt: [0, chestY + 0.02, 0.22], ballTime: tc }) },
      ),
    );
  }

  // ═════════════════════════════════════════════ set pieces & defending
  // SoccerThrowIn: ball up behind the head, step in, arch, whip both arms over, both feet down
  {
    const T = 1.7;
    const tr = 0.92; // release
    const ballPath = (t: number): V3 => [
      0,
      spline([[0, chestY - 0.05], [0.25, chestY + 0.1], [0.62, topY + 0.1], [0.78, topY + 0.12], [tr, topY + 0.02], [1.1, chestY + 0.15]], t),
      spline([[0, 0.25], [0.25, 0.15], [0.62, -0.12], [0.78, -0.2], [tr, 0.28], [1.1, 0.5]], t),
    ];
    const relZ = ballPath(tr)[2];
    add(
      footClip(
        ctx,
        'SoccerThrowIn',
        T,
        body({
          hz: k(0, T, [[0.25, 0], [0.62, 0.12 * L], [0.78, 0.1 * L], [tr, 0.22 * L], [1.2, 0.22 * L]], 0.2 * L),
          hPitch: k(3, T, [[0.62, -6], [0.78, -10], [tr, 10], [1.15, 12]], 3),
          spine: k(3, T, [[0.62, -14], [0.78, -20], [tr, 16], [1.15, 18]], 3),
          chest: k(0, T, [[0.78, -10], [tr, 8]], 0),
          head: k(0, T, [[0.62, -10], [tr, 6], [1.2, 0]], 0),
          autoHips: { bend: k(0.02 * L, T, [[0.78, 0.08 * L], [tr, 0.06 * L], [1.2, 0.04 * L]], 0.02 * L) },
        }),
        {
          // the left foot steps forward; the right drags its toe but never leaves the ground
          L: foot({ z: k(0, T, [[0.3, 0], [0.62, 0.38 * L]], 0.38 * L), lift: k(0, T, [[0.3, 0], [0.46, 0.07 * L], [0.62, 0]], 0), pitch: k(0, T, [[0.58, -12], [0.66, 0], [tr, 4]], 0), plant: k(1, T, [[0.3, 1], [0.31, 0], [0.61, 0], [0.62, 1]], 1) }),
          R: foot({ z: k(0, T, [[tr, 0], [1.2, 0.06 * L]], 0.04 * L), pitch: k(0, T, [[0.62, 14], [tr, 46], [1.2, 40], [1.5, 6]], 0) }),
        },
        { travel: [0, 0, 0.2 * L], info: info({ ballAt: [0, topY + 0.02, relZ], ballTime: tr }) },
        holdBall(ballPath, (t) => spline([[0, 1], [tr, 1], [tr + 0.12, 0], [T, 0]], t), [0, 0.2, 1]),
      ),
    );
  }

  // SoccerTackle: a lunging block: the right leg reaches out, inside of the foot to the ball
  {
    const T = 1.25;
    const tc = 0.45;
    add(
      footClip(
        ctx,
        'SoccerTackle',
        T,
        body({
          hz: k(0, T, [[0.2, 0.05 * L], [tc, 0.22 * L], [0.75, 0.2 * L], [1.0, 0.08 * L]], 0),
          hx: k(0, T, [[tc, -0.06 * L], [0.8, -0.04 * L]], 0),
          hPitch: k(5, T, [[tc, 18], [0.8, 14]], 5),
          spine: k(5, T, [[tc, 14], [0.8, 10]], 5),
          head: k(-4, T, [[tc, 18], [0.8, 10]], -4),
          hRoll: k(0, T, [[tc, -6], [0.8, -3]], 0),
          autoHips: { bend: k(0.04 * L, T, [[tc, 0.2 * L], [0.8, 0.18 * L]], 0.04 * L) },
          arms: { L: arm(k(0.25, T, [[tc, 0.75]]), k(-0.95, T, [[tc, -0.25]]), k(0.06, T, [[tc, -0.15]]), k(18, T, [[tc, 25]])), R: arm(k(0.25, T, [[tc, 0.5]]), k(-0.95, T, [[tc, -0.6]]), k(0.06, T, [[tc, 0.35]]), k(18, T, [[tc, 25]])) },
        }),
        {
          L: foot({ pitch: k(0, T, [[tc, 22], [0.85, 16]]) }),
          R: foot({
            x: k(0, T, [[0.15, 0], [tc, rx(-0.18 * L)], [0.8, rx(-0.16 * L)], [1.05, 0]], 0),
            z: k(0, T, [[0.15, 0], [tc, 0.65 * L], [0.8, 0.62 * L], [1.05, 0]], 0),
            lift: k(0, T, [[0.15, 0], [0.3, 0.12 * L], [tc, 0.01], [0.8, 0.01], [0.92, 0.08 * L], [1.05, 0]], 0),
            yaw: k(0, T, [[0.3, -40], [tc, -75], [0.8, -70], [1.05, 0]], 0),
            plant: k(1, T, [[0.15, 1], [0.16, 0], [tc - 0.01, 0], [tc, 1], [0.8, 1], [0.81, 0], [1.04, 0], [1.05, 1]], 1),
          }),
        },
        { info: info({ ballAt: [-0.18 * L - ax + 0.04, BALL_R, 0.68 * L], ballTime: tc }) },
      ),
    );
  }

  // SoccerSlideTackle: two quick steps, drop onto the left hip and slide with the right leg out along
  // the ground, then tuck and push back up
  {
    const T = 2.6;
    const tDown = 0.62;
    const tStop = 1.2;
    const D = 1.9 * L; // where it ends up
    const sl = (z0: number, z1: number) => [[tDown, z0], [0.9, z0 + 0.75 * (z1 - z0)], [tStop, z1]] as Keys;
    const zA = 0.7 * L;
    const zB = 1.75 * L;
    add(
      footClip(
        ctx,
        'SoccerSlideTackle',
        T,
        body({
          hy: [[0, 0], [0.15, -0.03 * L], [0.35, -0.06 * L], [0.5, -0.25 * L], [tDown, -0.72 * L], [tStop, -0.74 * L], [1.55, -0.6 * L], [1.85, -0.3 * L], [2.2, -0.05 * L], [T, 0]],
          hz: [[0, 0], [0.35, 0.35 * L], [tDown, zA], ...sl(zA, zB).slice(1), [1.55, zB + 0.05 * L], [2.2, D - 0.02 * L], [T, D]],
          hx: k(0, T, [[tDown, 0.1 * L], [tStop, 0.1 * L], [1.8, 0.04 * L]], 0),
          hPitch: k(5, T, [[0.35, 10], [0.5, -10], [tDown, -45], [tStop, -42], [1.55, -10], [1.9, 10]], 3),
          hRoll: k(0, T, [[0.5, -10], [tDown, -40], [tStop, -38], [1.55, -20], [1.9, -4]], 0),
          spine: k(5, T, [[tDown, 18], [tStop, 20], [1.55, 24], [1.9, 18], [2.3, 6]], 4),
          spineRoll: k(0, T, [[tDown, 20], [tStop, 18], [1.6, 8]], 0),
          head: k(-4, T, [[tDown, 30], [tStop, 26], [1.6, 10]], -4),
          arms: {
            // the left hand goes down and back to the ground; the right out for balance
            L: arm(k(0.25, T, [[0.5, 0.5], [tDown, 0.6], [tStop, 0.6], [1.6, 0.5], [2.2, 0.3]]), k(-0.95, T, [[0.5, -0.8], [tDown, -0.75], [tStop, -0.75], [1.6, -0.9]]), k(0.06, T, [[0.5, -0.4], [tDown, -0.55], [tStop, -0.5], [1.6, -0.3], [2.2, 0.05]]), k(18, T, [[tDown, 10], [1.6, 25]])),
            R: arm(k(0.25, T, [[0.5, 0.6], [tDown, 0.75], [tStop, 0.7], [1.6, 0.5]]), k(-0.95, T, [[0.5, -0.2], [tDown, 0.0], [tStop, -0.1], [1.6, -0.6]]), k(0.06, T, [[tDown, 0.3], [1.6, 0.2]]), k(18, T, [[tDown, 40], [1.6, 30]])),
          },
        }),
        {
          // left leg folds under, on the ground; right leg straight out, its studs up
          L: foot({
            x: k(0, T, [[0.35, 0], [tDown, lx(0.05 * L)], [tStop, lx(0.05 * L)], [1.7, lx(ax + 0.02)], [2.2, 0]], 0),
            z: [[0, 0], [0.2, 0.18 * L], [0.35, 0.18 * L], [0.5, 0.45 * L], [tDown, zA - 0.25 * L], ...sl(zA - 0.25 * L, zB - 0.25 * L).slice(1), [1.6, zB - 0.25 * L], [2.0, D - 0.1 * L], [2.3, D], [T, D]],
            lift: k(0, T, [[0.08, 0], [0.14, 0.08 * L], [0.2, 0], [0.35, 0], [0.42, 0.1 * L], [0.52, 0.04 * L], [tDown, 0.02], [tStop, 0.02], [1.7, 0.02], [1.85, 0.1 * L], [2.0, 0]], 0),
            pitch: k(0, T, [[0.35, 20], [tDown, 50], [tStop, 50], [1.7, 20], [2.0, 0]], 0),
            tuck: c(0),
            plant: k(1, T, [[0.07, 1], [0.08, 0], [0.2, 0], [0.21, 1], [0.35, 1], [0.36, 0], [2.0, 0], [2.01, 1]], 1),
          }),
          R: foot({
            x: k(0, T, [[0.35, 0], [tDown, rx(-0.05 * L)], [tStop, rx(-0.05 * L)], [1.8, 0]], 0),
            z: [[0, 0], [0.28, 0], [0.36, 0.35 * L], [tDown, zA + 0.55 * L], ...sl(zA + 0.55 * L, zB + 0.55 * L).slice(1), [1.45, zB + 0.35 * L], [1.8, zB + 0.05 * L], [2.2, D], [T, D]],
            lift: k(0, T, [[0.28, 0], [0.4, 0.15 * L], [tDown, 0.06 * L], [tStop, 0.05 * L], [1.45, 0.08 * L], [1.8, 0], [2.2, 0]], 0),
            pitch: k(0, T, [[0.28, 30], [0.4, 0], [tDown, -40], [tStop, -38], [1.5, -10], [1.8, 0]], 0),
            plant: k(1, T, [[0.27, 1], [0.28, 0], [1.79, 0], [1.8, 1]], 1),
          }),
        },
        { travel: [0, 0, D], info: info({ ballAt: [-0.05, BALL_R, zB + 0.75 * L], ballTime: 0.95 }) },
      ),
    );
  }

  // SoccerCelebrate: a leap with both fists up, land, two fist pumps, arms out wide, settle
  {
    const T = 2.8;
    add(
      footClip(
        ctx,
        'SoccerCelebrate',
        T,
        body({
          hy: [[0, 0], [0.2, -0.18 * L], [0.32, 0.02 * L], [0.45, 0.14 * L], [0.58, 0.02 * L], [0.72, -0.16 * L], [0.95, -0.05 * L], [1.2, -0.1 * L], [1.45, -0.04 * L], [1.7, -0.1 * L], [2.0, -0.03 * L], [T, 0]],
          hPitch: k(3, T, [[0.2, 10], [0.45, -8], [0.72, 8], [1.2, 14], [1.7, 14], [2.2, -4]], 3),
          spine: k(3, T, [[0.2, 14], [0.45, -14], [0.72, 10], [1.2, 18], [1.45, 6], [1.7, 18], [2.2, -10], [2.5, 0]], 3),
          head: k(-4, T, [[0.45, -24], [0.72, 0], [1.2, 10], [2.2, -20]], -4),
          autoHips: undefined,
          arms: {
            L: arm(k(0.25, T, [[0.2, 0.3], [0.45, 0.25], [1.2, 0.4], [1.45, 0.35], [1.7, 0.4], [2.2, 1], [2.6, 0.4]]), k(-0.95, T, [[0.2, -0.7], [0.45, 1], [0.72, 0.6], [1.2, -0.4], [1.45, 0.2], [1.7, -0.4], [2.2, 0.1], [2.6, -0.85]]), k(0.06, T, [[0.2, -0.4], [0.45, 0.1], [1.2, 0.3], [1.7, 0.3], [2.2, 0]]), k(18, T, [[0.45, 30], [1.2, 110], [1.45, 70], [1.7, 110], [2.2, 15]])),
            R: arm(k(0.25, T, [[0.22, 0.3], [0.47, 0.25], [1.22, 0.4], [1.47, 0.35], [1.72, 0.4], [2.22, 1], [2.62, 0.4]]), k(-0.95, T, [[0.22, -0.7], [0.47, 1], [0.74, 0.6], [1.22, -0.4], [1.47, 0.2], [1.72, -0.4], [2.22, 0.1], [2.62, -0.85]]), k(0.06, T, [[0.22, -0.4], [0.47, 0.1], [1.22, 0.3], [1.72, 0.3], [2.22, 0]]), k(18, T, [[0.47, 30], [1.22, 110], [1.47, 70], [1.72, 110], [2.22, 15]])),
          },
        }),
        {
          L: foot({ pitch: k(0, T, [[0.15, 0], [0.3, 40], [0.45, 30], [0.6, 10], [0.7, 0]]), tuck: k(0, T, [[0.32, 0], [0.45, 0.1 * L], [0.6, 0]]), x: c(0.02) }),
          R: foot({ pitch: k(0, T, [[0.15, 0], [0.32, 44], [0.47, 30], [0.62, 10], [0.72, 0]]), tuck: k(0, T, [[0.34, 0], [0.47, 0.14 * L], [0.6, 0]]), x: c(0.02) }),
        },
        { info: info({}) },
      ),
    );
  }

  // ═════════════════════════════════════════════ goalkeeper
  // GKReady: wide, low, on the toes, hands out in front ready to catch
  {
    const T = 1.6;
    const b2 = (t: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * 2 * t) / T);
    add(
      footClip(
        ctx,
        'GKReady',
        T,
        body({
          hPitch: c(14),
          spine: (t) => 12 + b2(t),
          head: c(-18),
          hx: (t) => 0.015 * L * Math.sin((2 * Math.PI * t) / T),
          hRoll: (t) => 1.5 * Math.sin((2 * Math.PI * t) / T),
          autoHips: { bend: c(0.2 * L) },
          arms: { L: arm(c(0.6), c(-0.1), c(0.8), (t) => 45 + 5 * b2(t)), R: arm(c(0.6), c(-0.1), c(0.8), (t) => 45 + 5 * b2(t)) },
        }),
        { L: foot({ x: c(0.15), pitch: (t) => 10 + 8 * b2(t), yaw: c(8) }), R: foot({ x: c(0.15), pitch: (t) => 10 + 8 * b2(t), yaw: c(-8) }) },
        { loop: true, info: info({ keeper: 'yes' }) },
      ),
    );
  }
  const gkStance = { L: { x: 0.15, yaw: 8, pitch: 10 }, R: { x: 0.15, yaw: -8, pitch: 10 } };

  // GKDiveLeft (and Right, mirrored): a step and a full-length dive, arms stretched, landing on the side
  {
    const T = 1.6;
    const tPush = 0.32;
    const tLand = 0.78;
    const X = 1.45 * L;
    add(
      (() => {
        const left = footClip(
          ctx,
          'GKDiveLeft',
          T,
          body({
            hy: [[0, 0], [0.12, -0.04 * L], [0.26, -0.1 * L], [tPush, -0.02 * L], [0.5, 0.1 * L], [0.65, -0.2 * L], [tLand, -0.78 * L], [T, -0.8 * L]],
            hx: [[0, 0], [0.18, 0.08 * L], [tPush, 0.25 * L], [0.55, 0.85 * L], [tLand, X], [0.95, X + 0.08 * L], [T, X + 0.08 * L]],
            hz: k(0, T, [[0.5, 0.05 * L], [tLand, 0.05 * L]], 0.05 * L),
            hRoll: [[0, 0], [0.15, -4], [tPush, -15], [0.5, -55], [tLand, -82], [T, -84]],
            hPitch: k(14, T, [[tPush, 6], [0.55, 0], [tLand, -4]], -4),
            spine: k(12, T, [[tPush, 4], [0.55, -4], [tLand, -2]], 0),
            spineRoll: k(0, T, [[tPush, -6], [0.55, -10], [tLand, -6]], -6),
            head: k(-18, T, [[0.5, -10], [tLand, -6]], -6),
            autoHips: undefined,
            arms: {
              L: arm(k(0.55, T, [[tPush, 0.4], [0.5, 0.25], [tLand, 0.2]], 0.2), k(-0.35, T, [[tPush, 0.4], [0.5, 1], [tLand, 1]], 1), k(0.75, T, [[tPush, 0.5], [0.5, 0.25], [tLand, 0.25]], 0.25), k(40, T, [[0.5, 10]], 10)),
              R: arm(k(0.55, T, [[tPush, 0.1], [0.5, -0.1], [tLand, -0.15]], -0.15), k(-0.35, T, [[tPush, 0.3], [0.5, 1], [tLand, 1]], 1), k(0.75, T, [[tPush, 0.55], [0.5, 0.35], [tLand, 0.35]], 0.35), k(40, T, [[0.5, 15]], 15)),
            },
          }),
          {
            // the left foot steps out, the right drives off, then both trail and land
            L: foot({
              x: [[0, gkStance.L.x], [0.18, lx(ax + 0.35 * L)], [tPush, lx(ax + 0.35 * L)], [0.55, lx(ax + 0.75 * L)], [tLand, lx(ax + 0.95 * L)], [T, lx(ax + 0.98 * L)]],
              lift: k(0, T, [[0.06, 0], [0.12, 0.05 * L], [0.18, 0], [tPush + 0.02, 0], [0.5, 0.25 * L], [tLand, 0.04 * L]], 0.04 * L),
              pitch: k(gkStance.L.pitch, T, [[0.18, 0], [tPush, 30], [0.5, 30], [tLand, 30]], 30),
              yaw: k(gkStance.L.yaw, T, [[0.18, 30], [tLand, 20]], 20),
              plant: k(1, T, [[0.05, 1], [0.06, 0], [0.17, 0], [0.18, 1], [tPush + 0.04, 1], [tPush + 0.05, 0]], 0),
            }),
            R: foot({
              x: [[0, gkStance.R.x], [0.2, rx(-ax + 0.05 * L)], [tPush + 0.05, rx(-ax + 0.1 * L)], [0.55, rx(0.5 * L)], [tLand, rx(0.8 * L)], [T, rx(0.82 * L)]],
              lift: k(0, T, [[tPush + 0.05, 0], [0.55, 0.2 * L], [tLand, 0.06 * L]], 0.06 * L),
              pitch: k(gkStance.R.pitch, T, [[0.2, 20], [tPush + 0.04, 50], [0.55, 30], [tLand, 30]], 30),
              yaw: k(gkStance.R.yaw, T, [[0.25, 20], [tLand, 10]], 10),
              plant: k(1, T, [[tPush + 0.05, 1], [tPush + 0.06, 0]], 0),
            }),
          },
          { travel: [X, 0, 0], info: info({ keeper: 'yes', ballAt: [X + 0.55 * L, 0.65 * L, 0.2], ballTime: 0.6, endsLying: 'on its side' }) },
        );
        return left;
      })(),
    );
    add(mirrorClip(out[out.length - 1], 'GKDiveRight'));
  }

  // GKCatchHigh: a hop up, hands up in a W behind the ball, pull it down into the chest
  {
    const T = 1.5;
    const tc = 0.5;
    const ballPath = (t: number): V3 => [0, spline([[0, chestY], [0.3, topY + 0.15], [tc, topY + 0.22], [0.85, chestY + 0.02], [T, chestY]], t), spline([[0, 0.55], [0.3, 0.4], [tc, 0.32], [0.85, 0.2], [T, 0.2]], t)];
    add(
      footClip(
        ctx,
        'GKCatchHigh',
        T,
        body({
          hy: [[0, -0.12 * L], [0.18, -0.2 * L], [0.32, 0.02 * L], [tc, 0.08 * L], [0.68, 0.0], [0.82, -0.12 * L], [1.1, -0.08 * L], [T, -0.12 * L]],
          hPitch: k(14, T, [[0.18, 18], [tc, 0], [0.85, 12]], 14),
          spine: k(12, T, [[0.18, 16], [tc, -6], [0.85, 14]], 12),
          head: k(-18, T, [[tc, -30], [0.85, -6]], -18),
          autoHips: undefined,
        }),
        {
          L: foot({ x: c(gkStance.L.x), yaw: c(gkStance.L.yaw), pitch: k(gkStance.L.pitch, T, [[0.2, 6], [0.32, 40], [tc, 36], [0.66, 14], [0.8, 8]]), tuck: k(0, T, [[0.34, 0], [tc, 0.06 * L], [0.66, 0]]) }),
          R: foot({ x: c(gkStance.R.x), yaw: c(gkStance.R.yaw), pitch: k(gkStance.R.pitch, T, [[0.2, 6], [0.32, 42], [tc, 36], [0.66, 14], [0.8, 8]]), tuck: k(0, T, [[0.34, 0], [tc, 0.05 * L], [0.66, 0]]) }),
        },
        { info: info({ keeper: 'yes', ballAt: ballPath(tc), ballTime: tc }) },
        (pose, t) => {
          const b = ballPath(t);
          const w = Math.max(0, Math.min(1, spline([[0, 0], [0.12, 0.6], [0.3, 1], [1.2, 1], [T, 0.4]], t)));
          for (const s of [1, -1] as const) {
            // behind and around the ball: palms forward (high) turning in (cradled at the chest)
            const cradle = Math.max(0, Math.min(1, (t - tc) / 0.3));
            const at: V3 = [b[0] + s * (BALL_R * (0.55 + 0.45 * cradle) + 0.01), b[1] - 0.02 * cradle, b[2] - BALL_R * (1 - cradle) * 0.8];
            const palm: V3 = [-s * (0.4 + 0.6 * cradle), 0, 1 - cradle];
            hand(pose, s, { w, at, palm, fingers: [s * 0.2 * (1 - cradle), 1 - 0.6 * cradle, 0.3 + 0.6 * cradle], elbow: [0.8, -0.5, -0.2] });
          }
        },
      ),
    );
  }

  // GKCatchLow: drop low with the feet together, scoop the ball up the forearms into the chest
  {
    const T = 1.6;
    const tc = 0.5;
    const ballPath = (t: number): V3 => [0, spline([[0, BALL_R], [tc, BALL_R], [0.8, chestY - 0.25], [1.05, chestY - 0.05], [T, chestY]], t), spline([[0, 0.55 * L], [tc, 0.4 * L], [0.8, 0.3], [1.05, 0.2], [T, 0.2]], t)];
    add(
      footClip(
        ctx,
        'GKCatchLow',
        T,
        body({
          hz: k(0, T, [[tc, -0.05 * L]], 0),
          hPitch: k(14, T, [[0.25, 30], [tc, 40], [0.8, 28], [1.1, 16]], 14),
          spine: k(12, T, [[0.25, 30], [tc, 40], [0.8, 26], [1.1, 14]], 12),
          head: k(-18, T, [[tc, 6], [0.9, -10]], -18),
          autoHips: { bend: k(0.14 * L, T, [[0.25, 0.3 * L], [tc, 0.38 * L], [0.8, 0.3 * L], [1.15, 0.16 * L]], 0.14 * L) },
          arms: hangArms,
        }),
        {
          L: foot({ x: k(gkStance.L.x, T, [[0.3, 0.0], [1.1, 0.0]]), yaw: k(gkStance.L.yaw, T, [[0.3, 0]]), pitch: k(gkStance.L.pitch, T, [[0.3, 4], [1.1, 4]]) }),
          R: foot({ x: k(gkStance.R.x, T, [[0.3, 0.0], [1.1, 0.0]]), yaw: k(gkStance.R.yaw, T, [[0.3, 0]]), pitch: k(gkStance.R.pitch, T, [[0.3, 4], [1.1, 4]]) }),
        },
        { info: info({ keeper: 'yes', ballAt: [0, BALL_R, 0.4 * L], ballTime: tc }) },
        (pose, t) => {
          const b = ballPath(t);
          const w = Math.max(0, Math.min(1, spline([[0, 0], [0.3, 1], [1.3, 1], [T, 0.3]], t)));
          const sc = Math.max(0, Math.min(1, (t - tc) / 0.5));
          for (const s of [1, -1] as const) {
            const at: V3 = [b[0] + s * (BALL_R * 0.8 + 0.01), b[1] - BALL_R * 0.4 * (1 - sc), b[2] - 0.02];
            hand(pose, s, { w, at, palm: [-s * 0.6, 0.5 + 0.3 * sc, 0.4 - 0.6 * sc], fingers: [0, -0.6 + 1.4 * sc, 1 - 0.6 * sc], elbow: [0.5, -0.8, -0.2] });
          }
        },
      ),
    );
  }

  // GKPunt: ball held out in front, step, drop it and volley it out of the hands, high follow-through
  {
    const T = 1.8;
    const tDrop = 0.55;
    const tc = 0.78;
    const zc = 0.5 * L;
    const ballPath = (t: number): V3 => {
      if (t <= tDrop) return [0, spline([[0, chestY - 0.05], [tDrop, chestY - 0.12]], t), spline([[0, 0.25], [tDrop, 0.38 * L]], t)];
      const tau = t - tDrop;
      return [0, chestY - 0.12 - 0.5 * 9.81 * tau * tau, 0.38 * L + 0.4 * tau];
    };
    const hit = ballPath(tc);
    const kk = kick('GKPunt', {
      T,
      ball: hit,
      plant: 0.55,
      contact: tc,
      back: [-ax, ankleY + 0.35 * L, -0.4 * L],
      hit: [-0.03, hit[1] - 0.05, hit[2] - 0.12],
      follow: [0.05, ankleY + 0.95 * L, zc + 0.35 * L],
      leanBack: 14,
      arms: 1,
      endZ: zc + 0.25 * L,
      plantSide: 0.18,
      plantBack: 0.2 * L,
    });
    const base = kk.sample;
    add({
      ...kk,
      info: info({ keeper: 'yes', ballAt: hit, ballTime: tc, ballDropped: tDrop }),
      sample: (t) => {
        const p = base(t);
        holdBall(ballPath, (tt) => spline([[0, 1], [tDrop, 1], [tDrop + 0.1, 0], [T, 0]], tt), [0, 0.3, 1])(p, t);
        return p;
      },
    });
  }

  // GKThrow: an overarm throw: ball cocked back in the right hand, step, whip it over the top
  {
    const T = 1.6;
    const tr = 0.82;
    const ballPath = (t: number): V3 => [
      spline([[0, -0.05], [0.25, -0.2], [0.6, -0.32], [tr, -0.18], [1.0, 0.05]], t),
      spline([[0, chestY], [0.25, chestY + 0.15], [0.6, topY + 0.05], [tr, topY + 0.15], [1.0, chestY + 0.1]], t),
      spline([[0, 0.25], [0.25, 0.0], [0.6, -0.35], [tr, 0.35], [1.0, 0.55]], t),
    ];
    add(
      footClip(
        ctx,
        'GKThrow',
        T,
        body({
          hz: k(0, T, [[0.6, 0.1 * L], [tr, 0.22 * L], [1.1, 0.25 * L]], 0.25 * L),
          hYaw: k(0, T, [[0.6, -40], [tr, 10], [1.0, 25], [1.3, 5]], 0),
          spineYaw: k(0, T, [[0.6, -25], [tr, 15], [1.0, 20]], 0),
          hPitch: k(5, T, [[0.6, -4], [tr, 12], [1.0, 16]], 5),
          spine: k(5, T, [[0.6, -10], [tr, 14], [1.0, 20], [1.3, 8]], 5),
          spineRoll: k(0, T, [[0.6, 12], [tr, -6], [1.0, -10]], 0),
          head: k(-4, T, [[0.6, -8], [tr, 4]], -4),
          arms: {
            L: arm(k(0.25, T, [[0.6, 0.6], [tr, 0.5], [1.0, 0.3]]), k(-0.95, T, [[0.6, 0.1], [tr, -0.3], [1.0, -0.8]]), k(0.06, T, [[0.6, 0.7], [tr, 0.2], [1.0, -0.3]]), k(18, T, [[0.6, 20], [1.0, 40]])),
            R: hangArms.R,
          },
        }),
        {
          L: foot({ z: k(0, T, [[0.35, 0], [0.6, 0.42 * L]], 0.42 * L), lift: k(0, T, [[0.35, 0], [0.48, 0.1 * L], [0.6, 0]], 0), pitch: k(0, T, [[0.56, -12], [0.66, 0], [1.0, 6], [1.3, 0]], 0), plant: k(1, T, [[0.35, 1], [0.36, 0], [0.59, 0], [0.6, 1]], 1) }),
          R: foot({ z: k(0, T, [[tr, 0], [1.05, 0.15 * L], [1.35, 0.42 * L]], 0.42 * L), pitch: k(0, T, [[0.6, 10], [tr, 40], [1.0, 45], [1.2, 0]], 0), lift: k(0, T, [[1.05, 0], [1.2, 0.06 * L], [1.35, 0]], 0), plant: k(1, T, [[1.04, 1], [1.05, 0], [1.34, 0], [1.35, 1]], 1) }),
        },
        { travel: [0, 0, 0.42 * L], info: info({ keeper: 'yes', ballAt: ballPath(tr), ballTime: tr }) },
        (pose, t) => {
          const b = ballPath(t);
          const w = Math.max(0, Math.min(1, spline([[0, 1], [tr, 1], [tr + 0.15, 0], [T, 0]], t)));
          // the ball sits in the right palm, fingers spread behind it
          hand(pose, -1, { w, at: [b[0] - 0.02, b[1] - BALL_R * 0.3, b[2] - BALL_R * 0.6], palm: [0.2, 0.6, 0.8], fingers: [0, 0.8, -0.4], elbow: [0.9, 0.2, -0.4] });
        },
      ),
    );
  }

  return out;
}
