/**
 * The fighting-game set: a bouncing guard stance and strikes thrown from it with the whole body
 * behind them. Weight shifts into every strike, the hips turn into it, the feet pivot on their balls,
 * kicks chamber, snap and re-chamber, and everything comes back to the guard so the clips chain.
 *
 * Orthodox stance: left foot and left hand lead, the body turned ~30° to its right, eyes on a target
 * straight ahead (+Z). Every clip starts and ends in `FightStance`'s first frame.
 *
 * Built on the natural toolkit (feet on their own timelines, solved with IK, hips riding on the legs);
 * fists and elbows are placed with the same arm IK as the other combat clips.
 */
import type { Clip, Pose } from './anim';
import { footClip, spline, type BodyKeys, type FootKeys, type Keys, type NaturalCtx, type Track } from './natural';
import type { V3 } from './math';

/** a fist: e = 0 at its guard by the chin (moving with the body) … 1 at `at` (world) */
export interface FistSpec {
  e: number;
  at: V3;
  /** which way the palm faces as it lands */
  palm?: 'down' | 'up';
  /** where the elbow points (world; x is outward for either arm) */
  elbow?: V3;
}

export interface FightCtx extends NaturalCtx {
  fists: (pose: Pose, L: FistSpec, R: FistSpec) => void;
  dims: { chinY: number; chestY: number; hipY: number; reach: number; ankleX: number };
}

const val = (tr: Track | undefined, t: number) => (!tr ? 0 : typeof tr === 'function' ? tr(t) : spline(tr, t));
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function fightClips(ctx: FightCtx): Clip[] {
  const L = ctx.legLen;
  const { chinY, chestY, hipY, reach, ankleX } = ctx.dims;
  // the target: straight ahead, a little past where the lead fist can reach (so the arm straightens)
  // (the stance already carries the lead shoulder ~0.3 leg lengths forward and a little down)
  const zT = 0.36 * L + reach;
  // an opponent's jaw, in the same crouched stance
  const headY = 0.885 * chinY;

  // ── the stance (the first frame of every clip)
  const S = {
    hYaw: -30,
    spineYaw: -6,
    hPitch: 8,
    spine: 7,
    head: 6,
    hz: 0.01 * L,
    bend: 0.11 * L,
    lead: { x: -0.005, z: 0.3 * L, yaw: -16, pitch: 6 },
    rear: { x: 0.05, z: -0.28 * L, yaw: -58, pitch: 20 },
  };
  type FootStance = typeof S.lead;
  /** keys from the stance value through `mid` and back */
  const k = (v0: number, T: number, mid: Keys): Keys => [[0, v0], ...mid, [T, v0]];
  /** a foot in its stance spot, with any of its tracks replaced */
  const foot = (st: FootStance, o: Partial<FootKeys> = {}): FootKeys => ({
    x: o.x ?? (() => st.x),
    z: o.z ?? (() => st.z),
    yaw: o.yaw ?? (() => st.yaw),
    pitch: o.pitch ?? (() => st.pitch),
    tuck: () => 0,
    lift: o.lift,
    plant: o.plant ?? (() => 1),
    kneeYaw: o.kneeYaw,
    point: o.point,
  });
  /** a world x for the right foot, as its outward offset from its rest spot */
  const rx = (wx: number) => -(wx + ankleX);
  /** a world x for the left foot, as its outward offset from its rest spot */
  const lx = (wx: number) => wx - ankleX;
  /** a fist that goes out to a world point and back (e keys), on a path (x/y/z keys or a fixed point) */
  const fist = (e: Keys, at: V3 | { x: Keys; y: Keys; z: Keys }, palm: FistSpec['palm'] = 'down', elbow?: (t: number) => V3 | undefined) => (t: number): FistSpec => ({
    e: clamp01(spline(e, t)),
    at: Array.isArray(at) ? (at as V3) : [spline(at.x, t), spline(at.y, t), spline(at.z, t)],
    palm,
    elbow: elbow?.(t),
  });
  const guard = (): FistSpec => ({ e: 0, at: [0, 0, 0] });

  const make = (name: string, T: number, body: Partial<BodyKeys>, feet: { L: FootKeys; R: FootKeys }, fists: { L?: (t: number) => FistSpec; R?: (t: number) => FistSpec }, extra: Partial<Clip> = {}): Clip => {
    const hYaw = body.hYaw ?? (() => S.hYaw);
    const spineYaw = body.spineYaw ?? (() => S.spineYaw);
    const b: BodyKeys = {
      hx: body.hx ?? (() => 0),
      hz: body.hz ?? (() => S.hz),
      hYaw,
      spineYaw,
      hPitch: body.hPitch ?? (() => S.hPitch),
      hRoll: body.hRoll,
      spine: body.spine ?? (() => S.spine),
      chest: body.chest,
      spineRoll: body.spineRoll,
      head: body.head ?? (() => S.head),
      // the eyes stay on the target whatever the hips and shoulders do
      headYaw: body.headYaw ?? ((t: number) => -(val(hYaw, t) + val(spineYaw, t))),
      headRoll: body.headRoll,
      hy: body.hy,
      autoHips: body.autoHips ?? { bend: () => S.bend },
    };
    return footClip(ctx, name, T, b, feet, { info: { fight: 'orthodox (left lead)', targetZ: zT, targetY: headY }, ...extra }, (pose, t) => ctx.fists(pose, fists.L?.(t) ?? guard(), fists.R?.(t) ?? guard()));
  };

  const out: Clip[] = [];

  // ── FightStance: bouncing on the balls of the feet, guard up, a little weave. The bounce comes
  // from the ankles: as the heels rise the legs get longer and lift the body
  {
    const T = 1.4;
    const up = (t: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * 2 * t) / T);
    const w = (t: number, ph = 0) => Math.sin((2 * Math.PI * t) / T + ph);
    out.push(
      make(
        'FightStance',
        T,
        {
          hx: (t) => 0.012 * L * w(t),
          hRoll: (t) => 1.5 * w(t),
          hYaw: (t) => S.hYaw + 2 * (w(t, 0.6) - Math.sin(0.6)),
          spineRoll: (t) => -2 * w(t, -0.4) + 2 * Math.sin(-0.4),
          spine: (t) => S.spine + 1.5 * up(t),
        },
        {
          L: foot(S.lead, { pitch: (t) => S.lead.pitch + 9 * up(t) }),
          R: foot(S.rear, { pitch: (t) => S.rear.pitch + 7 * up(t) }),
        },
        {},
        { loop: true },
      ),
    );
  }

  // ── FightJab: a quick lead straight with a half step in, the rear heel pushing
  {
    const T = 0.5;
    out.push(
      make(
        'FightJab',
        T,
        {
          hz: k(S.hz, T, [[0.07, 0], [0.17, 0.07 * L], [0.28, 0.06 * L], [0.42, 0.02 * L]]),
          hYaw: k(S.hYaw, T, [[0.07, -27], [0.17, -42], [0.27, -38], [0.4, -32]]),
          spineYaw: k(S.spineYaw, T, [[0.17, -14], [0.3, -9]]),
          spine: k(S.spine, T, [[0.17, 10], [0.32, 8]]),
          head: k(S.head, T, [[0.17, 10]]),
        },
        {
          // the lead foot slides in a little and back out
          L: foot(S.lead, {
            z: k(S.lead.z, T, [[0.08, S.lead.z], [0.17, S.lead.z + 0.07 * L], [0.36, S.lead.z + 0.07 * L], [0.46, S.lead.z]]),
            lift: k(0, T, [[0.08, 0], [0.12, 0.018 * L], [0.17, 0], [0.36, 0], [0.41, 0.012 * L], [0.46, 0]]),
            plant: k(1, T, [[0.08, 1], [0.09, 0], [0.17, 0], [0.18, 1], [0.36, 1], [0.37, 0], [0.45, 0], [0.46, 1]]),
          }),
          R: foot(S.rear, { pitch: k(S.rear.pitch, T, [[0.17, 34], [0.3, 30]]) }),
        },
        { L: fist([[0, 0], [0.06, 0], [0.17, 1], [0.22, 1], [0.37, 0], [T, 0]], [0.02, headY, zT + 0.07 * L]) },
      ),
    );
  }

  // ── FightCross: the rear straight: the rear heel turns out, the hips drive square, weight onto
  // the front leg, the fist lands as the hips finish turning
  {
    const T = 0.6;
    out.push(
      make(
        'FightCross',
        T,
        {
          hz: k(S.hz, T, [[0.08, -0.01 * L], [0.24, 0.08 * L], [0.32, 0.07 * L], [0.48, 0.02 * L]]),
          hx: k(0, T, [[0.08, -0.01 * L], [0.24, 0.025 * L], [0.48, 0.005 * L]]),
          hYaw: k(S.hYaw, T, [[0.08, -37], [0.24, 14], [0.31, 12], [0.48, -24]]),
          spineYaw: k(S.spineYaw, T, [[0.08, -9], [0.24, 12], [0.31, 10], [0.5, -3]]),
          hRoll: k(0, T, [[0.24, 3], [0.45, 0]]),
          spine: k(S.spine, T, [[0.24, 13], [0.36, 10]]),
          head: k(S.head, T, [[0.24, 11]]),
        },
        {
          L: foot(S.lead, { pitch: k(S.lead.pitch, T, [[0.24, 3]]), yaw: k(S.lead.yaw, T, [[0.24, -12]]) }),
          R: foot(S.rear, {
            pitch: k(S.rear.pitch, T, [[0.1, 24], [0.24, 50], [0.32, 46], [0.5, 24]]),
            yaw: k(S.rear.yaw, T, [[0.08, -58], [0.24, -8], [0.32, -10], [0.5, -48]]),
          }),
        },
        { R: fist([[0, 0], [0.1, 0], [0.24, 1], [0.29, 1], [0.45, 0], [T, 0]], [-0.01, headY, zT]) },
      ),
    );
  }

  // ── FightHook: the lead hook: a small load onto the lead side, then the hips and the lead foot
  // whip round together, elbow up, the fist swinging in from the side at head height
  {
    const T = 0.6;
    out.push(
      make(
        'FightHook',
        T,
        {
          hx: k(0, T, [[0.1, 0.02 * L], [0.26, -0.012 * L], [0.48, 0.003 * L]]),
          hz: k(S.hz, T, [[0.1, 0.02 * L], [0.26, 0.04 * L], [0.48, 0.015 * L]]),
          hYaw: k(S.hYaw, T, [[0.1, -44], [0.26, 20], [0.32, 22], [0.48, -22]]),
          spineYaw: k(S.spineYaw, T, [[0.1, -12], [0.26, 16], [0.32, 16], [0.5, -3]]),
          spineRoll: k(0, T, [[0.1, 4], [0.26, -6], [0.45, 0]]),
          spine: k(S.spine, T, [[0.1, 9], [0.26, 10]]),
        },
        {
          L: foot(S.lead, {
            yaw: k(S.lead.yaw, T, [[0.1, -24], [0.26, 28], [0.34, 26], [0.5, -14]]),
            pitch: k(S.lead.pitch, T, [[0.1, 10], [0.26, 24], [0.34, 22], [0.5, 9]]),
          }),
          R: foot(S.rear, { yaw: k(S.rear.yaw, T, [[0.26, -40]]), pitch: k(S.rear.pitch, T, [[0.26, 14]]) }),
        },
        {
          L: fist(
            [[0, 0], [0.08, 0], [0.18, 0.75], [0.27, 1], [0.32, 1], [0.47, 0], [T, 0]],
            {
              x: [[0, 0.3 * L], [0.18, 0.34 * L], [0.27, 0.02], [0.32, -0.06], [0.47, 0.1]],
              y: [[0, headY], [T, headY]],
              z: [[0, 0.55 * zT], [0.18, 0.62 * zT], [0.27, 0.8 * zT], [0.32, 0.76 * zT], [0.47, 0.6 * zT]],
            },
            'down',
            () => [1, 0.55, -0.1],
          ),
        },
      ),
    );
  }

  // ── FightUppercut: the rear uppercut: dip and turn onto the rear hip, then drive up through the
  // legs, the fist rising palm-up under the chin
  {
    const T = 0.65;
    out.push(
      make(
        'FightUppercut',
        T,
        {
          autoHips: { bend: k(S.bend, T, [[0.14, 0.15 * L], [0.3, 0.04 * L], [0.38, 0.05 * L]]) },
          hYaw: k(S.hYaw, T, [[0.14, -44], [0.3, 8], [0.36, 6], [0.52, -24]]),
          spineYaw: k(S.spineYaw, T, [[0.14, -10], [0.3, 8], [0.52, -3]]),
          spineRoll: k(0, T, [[0.14, -7], [0.3, 5], [0.5, 0]]),
          spine: k(S.spine, T, [[0.14, 16], [0.3, -2], [0.45, 4]]),
          head: k(S.head, T, [[0.14, 12], [0.3, 2]]),
          hz: k(S.hz, T, [[0.14, -0.01 * L], [0.3, 0.04 * L], [0.5, 0.015 * L]]),
        },
        {
          L: foot(S.lead, { pitch: k(S.lead.pitch, T, [[0.14, 4], [0.3, 12]]) }),
          R: foot(S.rear, {
            pitch: k(S.rear.pitch, T, [[0.14, 16], [0.3, 44], [0.4, 40], [0.55, 22]]),
            yaw: k(S.rear.yaw, T, [[0.14, -58], [0.3, -18], [0.42, -22], [0.56, -50]]),
          }),
        },
        {
          R: fist(
            [[0, 0], [0.13, 0.5], [0.3, 1], [0.35, 1], [0.5, 0], [T, 0]],
            {
              x: [[0, -0.02], [0.13, -0.12], [0.3, -0.02], [0.35, -0.02]],
              y: [[0, chestY - 0.12], [0.13, chestY - 0.14], [0.3, headY + 0.03], [0.35, headY + 0.03]],
              z: [[0, 0.4 * zT], [0.13, 0.42 * zT], [0.3, 0.62 * zT], [0.35, 0.6 * zT]],
            },
            'up',
            () => [0.25, -1, -0.15],
          ),
        },
      ),
    );
  }

  // ── FightFrontKick: the rear-leg push kick: weight onto the lead leg, knee up, hips square and
  // push the ball of the foot out at belly height, leaning back; pull it back and set it down
  {
    const T = 0.85;
    out.push(
      make(
        'FightFrontKick',
        T,
        {
          hz: k(S.hz, T, [[0.12, 0.05 * L], [0.4, 0.03 * L], [0.52, 0.03 * L], [0.72, 0.05 * L]]),
          hx: k(0, T, [[0.12, 0.035 * L], [0.7, 0.035 * L]]),
          hYaw: k(S.hYaw, T, [[0.14, -24], [0.4, -6], [0.52, -6], [0.72, -24]]),
          hPitch: k(S.hPitch, T, [[0.14, 2], [0.4, -12], [0.52, -12], [0.72, 2]]),
          spine: k(S.spine, T, [[0.14, 6], [0.4, -4], [0.52, -4], [0.72, 6]]),
          spineYaw: k(S.spineYaw, T, [[0.4, -12], [0.6, -8]]),
          head: k(S.head, T, [[0.4, 14], [0.52, 14]]),
        },
        {
          L: foot(S.lead, { yaw: k(S.lead.yaw, T, [[0.3, -38], [0.62, -38]]), pitch: k(S.lead.pitch, T, [[0.3, 2], [0.62, 2]]) }),
          R: foot(S.rear, {
            x: k(S.rear.x, T, [[0.12, S.rear.x], [0.3, rx(-0.06 * L)], [0.62, rx(-0.06 * L)], [0.76, S.rear.x]]),
            z: k(S.rear.z, T, [[0.12, S.rear.z], [0.28, 0.08 * L], [0.4, 0.78 * L], [0.5, 0.78 * L], [0.62, 0.08 * L], [0.76, S.rear.z]]),
            lift: k(0, T, [[0.12, 0], [0.28, 0.62 * L], [0.4, 0.92 * L], [0.5, 0.92 * L], [0.62, 0.58 * L], [0.76, 0]]),
            pitch: k(S.rear.pitch, T, [[0.12, 32], [0.28, -10], [0.4, -28], [0.5, -28], [0.62, 0], [0.76, 16]]),
            yaw: k(S.rear.yaw, T, [[0.24, -22], [0.62, -22]]),
            plant: k(1, T, [[0.12, 1], [0.13, 0], [0.75, 0], [0.76, 1]]),
          }),
        },
        {
          // the rear hand drops back a little for balance as the leg goes out
          R: fist([[0, 0], [0.2, 0], [0.42, 0.35], [0.55, 0.35], [0.72, 0], [T, 0]], [-0.32 * L, chestY - 0.05, -0.05]),
        },
      ),
    );
  }

  // ── FightRoundhouse: the rear-leg roundhouse: step out and turn the lead foot until its heel
  // faces the target, the hips turn over, the leg swings round flat at rib height, snaps, and
  // comes back the same way; the rear arm swings down and back against it
  {
    const T = 1.0;
    const hYaw: Keys = k(S.hYaw, T, [[0.2, -18], [0.42, 72], [0.52, 82], [0.64, 66], [0.8, 0], [0.92, -24]]);
    out.push(
      make(
        'FightRoundhouse',
        T,
        {
          hx: k(0, T, [[0.22, 0.05 * L], [0.8, 0.05 * L]]),
          hz: k(S.hz, T, [[0.22, 0.05 * L], [0.8, 0.05 * L]]),
          hYaw,
          hRoll: k(0, T, [[0.25, -8], [0.42, -30], [0.52, -32], [0.65, -24], [0.85, -4]]),
          spineRoll: k(0, T, [[0.42, 20], [0.52, 22], [0.7, 14]]),
          spineYaw: k(S.spineYaw, T, [[0.42, -14], [0.6, -10]]),
          spine: k(S.spine, T, [[0.42, -2], [0.6, 0]]),
          autoHips: { bend: k(S.bend, T, [[0.42, 0.05 * L], [0.62, 0.05 * L]]) },
        },
        {
          // the lead foot steps out a touch and pivots round on its ball
          L: foot(S.lead, {
            x: k(S.lead.x, T, [[0.1, S.lead.x], [0.22, S.lead.x + 0.04], [0.8, S.lead.x + 0.04], [0.92, S.lead.x]]),
            z: k(S.lead.z, T, [[0.1, S.lead.z], [0.22, S.lead.z + 0.06 * L], [0.8, S.lead.z + 0.06 * L], [0.92, S.lead.z]]),
            lift: k(0, T, [[0.1, 0], [0.16, 0.022 * L], [0.22, 0], [0.8, 0], [0.86, 0.018 * L], [0.92, 0]]),
            plant: k(1, T, [[0.1, 1], [0.11, 0], [0.21, 0], [0.22, 1], [0.8, 1], [0.81, 0], [0.91, 0], [0.92, 1]]),
            yaw: k(S.lead.yaw, T, [[0.22, 20], [0.42, 92], [0.62, 92], [0.8, 20], [0.92, -18]]),
            pitch: k(S.lead.pitch, T, [[0.22, 10], [0.42, 18], [0.62, 18], [0.8, 10]]),
          }),
          // the kicking leg: chamber at the side, out flat across the front, back to chamber, down
          R: foot(S.rear, {
            x: k(S.rear.x, T, [[0.12, S.rear.x], [0.3, rx(-0.45 * L)], [0.46, rx(0.0)], [0.52, rx(0.12 * L)], [0.66, rx(-0.35 * L)], [0.84, S.rear.x]]),
            z: k(S.rear.z, T, [[0.12, S.rear.z], [0.3, -0.05 * L], [0.46, 0.8 * L], [0.52, 0.72 * L], [0.66, 0.0], [0.84, S.rear.z]]),
            lift: k(0, T, [[0.12, 0], [0.3, 0.62 * L], [0.46, 1.08 * L], [0.52, 1.08 * L], [0.66, 0.62 * L], [0.84, 0]]),
            pitch: k(S.rear.pitch, T, [[0.12, 36], [0.2, 30], [0.76, 30], [0.84, S.rear.pitch]]),
            point: k(0, T, [[0.14, 0], [0.26, 1], [0.72, 1], [0.82, 0]]),
            kneeYaw: k(0, T, [[0.2, -20], [0.42, -78], [0.52, -84], [0.66, -60], [0.84, 0]]),
            plant: k(1, T, [[0.12, 1], [0.13, 0], [0.83, 0], [0.84, 1]]),
          }),
        },
        {
          R: fist([[0, 0], [0.22, 0], [0.44, 0.75], [0.6, 0.75], [0.82, 0], [T, 0]], [-0.3 * L, hipY + 0.05 * L, -0.25 * L]),
        },
      ),
    );
  }
  void lx;
  return out;
}
