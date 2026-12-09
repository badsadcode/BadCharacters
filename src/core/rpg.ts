/**
 * The RPG set: conversation (talking, listening, nodding, bowing, thinking, laughing, threatening),
 * sword and shield, a two-handed greatsword, magic casting, and dodges.
 *
 * Built on the natural toolkit (feet on their own timelines solved with IK, hips riding on the legs,
 * motion flowing through its keys). Weapons are held with the same convention as the other tool
 * clips, so a sword or shield attached to Socket_RightHand_Tool / Socket_LeftHand_Tool sits right:
 * the blade (or a shield's handle) runs along the thumb (+Z of the tool), the fingers wrap along +Y.
 * Weapon and hand paths are keyed in the upper-chest frame (x left, y up, z forward), so the body's
 * turn drives every swing. Sword in the right hand, shield on the left arm, left foot leading.
 */
import type { Clip, Pose } from './anim';
import { footClip, spline, type BodyKeys, type FootKeys, type Keys, type NaturalCtx, type Track } from './natural';
import { mirrorClip } from './soccer';
import type { V3 } from './math';

/** a hand on something, as the other tool clips describe it (upper-chest frame unless `world`) */
export interface RpgGrip {
  side: 1 | -1;
  at: V3;
  axis: V3;
  fingers: V3;
  elbow?: V3;
  world?: boolean;
  slide?: boolean;
}

export interface RpgCtx extends NaturalCtx {
  grips: (pose: Pose, list: RpgGrip[]) => void;
  /** the body's scale unit and the chest's half-depth (m) */
  u: number;
  chestHD: number;
  ankleX: number;
}

/** a keyed path in the upper-chest frame: position, the tool's axis (thumb) and the fingers */
interface HandKey {
  t: number;
  at: V3;
  axis: V3;
  fingers: V3;
}
const path = (keys: HandKey[]) => {
  const ch = (f: (k: HandKey) => V3, i: number): Keys => keys.map((k) => [k.t, f(k)[i]] as [number, number]);
  const tr = (f: (k: HandKey) => V3) => [0, 1, 2].map((i) => ch(f, i));
  const at = tr((k) => k.at);
  const ax = tr((k) => k.axis);
  const fi = tr((k) => k.fingers);
  const ev = (k3: Keys[], t: number): V3 => [spline(k3[0], t), spline(k3[1], t), spline(k3[2], t)];
  return (t: number) => ({ at: ev(at, t), axis: ev(ax, t), fingers: ev(fi, t) });
};

export function rpgClips(ctx: RpgCtx): Clip[] {
  const L = ctx.legLen;
  const { u, chestHD: hd, ankleX: ax } = ctx;
  const c = (v: number): Track => () => v;
  const k = (v0: number, T: number, mid: Keys, v1 = v0): Keys => [[0, v0], ...mid, [T, v1]];
  const lx = (wx: number) => wx - ax;
  void lx;
  const out: Clip[] = [];

  /** a foot in a spot (outward x, forward z), with any of its tracks replaced */
  const foot = (x: number, z: number, o: Partial<FootKeys> = {}): FootKeys => ({
    x: o.x ?? c(x),
    z: o.z ?? c(z),
    pitch: o.pitch ?? c(0),
    yaw: o.yaw,
    tuck: o.tuck ?? c(0),
    lift: o.lift,
    plant: o.plant ?? c(1),
    kneeYaw: o.kneeYaw,
    point: o.point,
  });
  const body = (o: Partial<BodyKeys>): BodyKeys => ({
    hx: o.hx ?? c(0),
    hz: o.hz ?? c(0),
    hYaw: o.hYaw,
    hPitch: o.hPitch ?? c(3),
    hRoll: o.hRoll,
    spine: o.spine ?? c(3),
    chest: o.chest,
    spineRoll: o.spineRoll,
    spineYaw: o.spineYaw,
    head: o.head ?? c(-2),
    headYaw: o.headYaw,
    headRoll: o.headRoll,
    hy: o.hy,
    autoHips: o.autoHips ?? (o.hy ? undefined : { bend: c(0.01 * L) }),
  });
  const make = (name: string, T: number, b: BodyKeys, feet: { L: FootKeys; R: FootKeys }, hands: (t: number) => RpgGrip[], extra: Partial<Clip> = {}) =>
    footClip(ctx, name, T, b, feet, { ...extra, loop: !!extra.loop, info: { rpg: 'yes', ...(extra.info ?? {}) } }, (pose, t) => ctx.grips(pose, hands(t)));

  // ── hands at rest: hanging by the thighs (upper-chest frame)
  const hangAt = (s: 1 | -1, sway = 0): RpgGrip => ({ side: s, at: [s * 0.21 * u, -0.5 * u, 0.02 * u + sway], axis: [0, 0, 1], fingers: [0, -1, 0.1] });

  // ═════════════════════════════════════════════ conversation
  /** a relaxed stance that shifts its weight slowly from leg to leg (as IdleNatural), over T seconds */
  const relaxed = (T: number, o: Partial<BodyKeys> = {}) => {
    const sh = (t: number) => Math.sin((2 * Math.PI * t) / T);
    return {
      body: body({
        hx: (t) => 0.022 * L * sh(t),
        hRoll: (t) => 3 * sh(t),
        hYaw: (t) => -2.5 * sh(t),
        spineRoll: (t) => -2.2 * sh(t),
        autoHips: { bend: c(0.006 * L) },
        ...o,
      }),
      feet: { L: foot(0.005, 0.03 * L), R: foot(0.02, -0.015 * L) },
    };
  };
  /** a hand gesturing in front of the body: open (0..1) spreads it out, up (0..1) raises it, palm up */
  const gesture = (s: 1 | -1, up: number, open: number, fwd = 0): RpgGrip => ({
    side: s,
    at: [s * (0.1 + 0.16 * open) * u, (-0.34 + 0.24 * up) * u, hd + (0.2 + 0.08 * up + fwd) * u],
    axis: [s * (0.4 + 0.5 * open), 0.3, 0.8],
    fingers: [s * 0.2, -0.2 + 0.4 * open, 1],
  });
  const blendGrip = (a: RpgGrip, b: RpgGrip, w: number): RpgGrip => {
    const l = (x: V3, y: V3): V3 => [x[0] + (y[0] - x[0]) * w, x[1] + (y[1] - x[1]) * w, x[2] + (y[2] - x[2]) * w];
    return { side: a.side, at: l(a.at, b.at), axis: l(a.axis, b.axis), fingers: l(a.fingers, b.fingers) };
  };

  // RpgTalk: everyday talking: palms open on the points, small nods, weight shifting
  {
    const T = 6;
    const r = relaxed(T, {
      head: (t) => -2 + 2.5 * Math.sin((2 * Math.PI * t) / 0.75) * Math.max(0, Math.sin((2 * Math.PI * t) / 3)),
      headYaw: (t) => 7 * Math.sin((2 * Math.PI * t) / T + 0.7),
      spineYaw: (t) => 4 * Math.sin((2 * Math.PI * t) / 3),
    });
    const eR = (t: number) => Math.max(0, Math.sin((2 * Math.PI * t) / 3)) ** 0.7;
    const eL = (t: number) => Math.max(0, Math.sin((2 * Math.PI * (t - 1.1)) / 3)) ** 0.7;
    out.push(
      make('RpgTalk', T, r.body, r.feet, (t) => [
        blendGrip(hangAt(-1), gesture(-1, 0.4 + 0.3 * Math.sin((2 * Math.PI * t) / 1.5), 0.3 + 0.4 * Math.sin((2 * Math.PI * t) / 1.2)), eR(t)),
        blendGrip(hangAt(1), gesture(1, 0.3 + 0.2 * Math.sin((2 * Math.PI * t) / 2), 0.4 + 0.3 * Math.sin((2 * Math.PI * t) / 1.5)), 0.6 * eL(t)),
      ], { loop: true }),
    );
  }

  // RpgTalkAnimated: telling a story: both hands busy, a big "this big!", a point, leaning in
  {
    const T = 4.8;
    const r = relaxed(T, {
      hz: (t) => 0.02 * L * Math.sin((2 * Math.PI * t) / T),
      spine: (t) => 5 + 4 * Math.sin((2 * Math.PI * t) / T),
      spineYaw: (t) => 8 * Math.sin((2 * Math.PI * t) / 2.4),
      head: (t) => -3 + 4 * Math.sin((2 * Math.PI * t) / 0.8),
      headYaw: (t) => 10 * Math.sin((2 * Math.PI * t) / T + 1),
    });
    const big = periodicKeys([[0, 0], [1.0, 0], [1.4, 1], [2.0, 1], [2.4, 0], [T, 0]], T);
    const pt = periodicKeys([[0, 0], [2.8, 0], [3.1, 1], [3.7, 1], [4.1, 0], [T, 0]], T);
    out.push(
      make('RpgTalkAnimated', T, r.body, r.feet, (t) => {
        const wob = Math.sin((2 * Math.PI * t) / 0.8);
        const R0 = gesture(-1, 0.6 + 0.3 * wob, 0.5 + 0.3 * wob);
        const L0 = gesture(1, 0.5 - 0.3 * wob, 0.4 + 0.3 * Math.sin((2 * Math.PI * t) / 1.2));
        // "this big!": both hands wide apart; then the right hand points ahead
        const Rb = blendGrip(R0, gesture(-1, 0.7, 1.4), big(t));
        const Lb = blendGrip(L0, gesture(1, 0.7, 1.4), big(t));
        const point: RpgGrip = { side: -1, at: [-0.12 * u, 0.12 * u, hd + 0.5 * u], axis: [0.1, 0.9, 0.3], fingers: [0, 0, 1] };
        return [blendGrip(Rb, point, pt(t)), blendGrip(Lb, hangAt(1), 0.3 * pt(t))];
      }, { loop: true }),
    );
  }

  // RpgArgue: leaning in, chopping the air with one hand, fist into palm, a shake of the head
  {
    const T = 4;
    const r = relaxed(T, {
      hz: c(0.02 * L),
      hPitch: c(5),
      spine: (t) => 8 + 3 * Math.sin((2 * Math.PI * t) / 1),
      head: (t) => 4 + 4 * Math.max(0, Math.sin((2 * Math.PI * t) / 1)),
      headYaw: (t) => 8 * Math.sin((2 * Math.PI * t) / 0.5) * Math.max(0, Math.sin((2 * Math.PI * (t - 2.6)) / T)),
      spineYaw: (t) => -6 * Math.sin((2 * Math.PI * t) / 1),
    });
    const chop = (t: number) => Math.max(0, Math.sin((2 * Math.PI * t) / 0.5)) ** 2;
    const fist = periodicKeys([[0, 0], [2.0, 0], [2.3, 1], [3.2, 1], [3.5, 0], [T, 0]], T);
    out.push(
      make('RpgArgue', T, r.body, r.feet, (t) => {
        const ch = chop(t);
        const R0: RpgGrip = { side: -1, at: [-0.14 * u, (-0.05 - 0.22 * ch) * u, hd + (0.3 + 0.08 * ch) * u], axis: [0.1, 0.4, 0.9], fingers: [0.8, -0.2, 0.6] };
        const L0 = gesture(1, 0.3, 0.2);
        const RF: RpgGrip = { side: -1, at: [-0.02 * u, -0.18 * u, hd + 0.26 * u], axis: [0.3, 0.9, 0.2], fingers: [0.9, -0.3, 0.2] };
        const LF: RpgGrip = { side: 1, at: [0.04 * u, -0.2 * u, hd + 0.26 * u], axis: [0, 0.3, 0.9], fingers: [-0.9, 0.2, 0.2] };
        return [blendGrip(R0, RF, fist(t)), blendGrip(L0, LF, fist(t))];
      }, { loop: true }),
    );
  }

  // RpgListen: hands loosely together in front, attentive, small nods
  {
    const T = 5;
    const r = relaxed(T, {
      head: (t) => 2 + 3 * Math.max(0, Math.sin((2 * Math.PI * t) / 1)) * (0.5 + 0.5 * Math.sin((2 * Math.PI * t) / T)),
      headRoll: (t) => 3 * Math.sin((2 * Math.PI * t) / T),
      headYaw: (t) => 3 * Math.sin((2 * Math.PI * t) / T + 2),
    });
    out.push(
      make('RpgListen', T, r.body, r.feet, () => [
        { side: -1, at: [-0.05 * u, -0.42 * u, hd + 0.1 * u], axis: [0.6, 0.3, 0.7], fingers: [0.7, -0.6, 0.3] },
        { side: 1, at: [0.05 * u, -0.44 * u, hd + 0.08 * u], axis: [-0.6, 0.3, 0.7], fingers: [-0.7, -0.6, 0.3] },
      ], { loop: true }),
    );
  }

  // RpgNodYes / RpgShakeNo: a clear nod / head shake
  for (const [name, yes] of [['RpgNodYes', true], ['RpgShakeNo', false]] as const) {
    const T = 1.6;
    const r = relaxed(T, {
      head: yes ? k(-2, T, [[0.25, 14], [0.5, -4], [0.75, 12], [1.0, -2], [1.2, 6]]) : c(2),
      headYaw: yes ? c(0) : k(0, T, [[0.2, 22], [0.45, -22], [0.7, 18], [0.95, -14], [1.2, 4]]),
      spine: yes ? k(3, T, [[0.25, 6], [0.75, 6]]) : c(3),
    });
    out.push(make(name, T, r.body, r.feet, () => [hangAt(-1), hangAt(1)]));
  }

  // RpgBow: a courteous bow: right hand to the chest, left out behind, back straight
  {
    const T = 2.4;
    const bow = k(0, T, [[0.4, 0], [0.9, 1], [1.4, 1], [1.95, 0]]);
    const w = (t: number) => spline(bow, t);
    out.push(
      make('RpgBow', T, body({ hPitch: (t) => 3 + 30 * w(t), spine: (t) => 3 + 10 * w(t), head: (t) => -2 + 12 * w(t), hz: (t) => -0.04 * L * w(t), autoHips: { bend: c(0.01 * L) } }),
        { L: foot(0.0, 0.0), R: foot(0.01, -0.06 * L, { pitch: (t) => 10 * w(t) }) },
        (t) => {
          const e = Math.min(1, w(t) * 1.6);
          const toChest: RpgGrip = { side: -1, at: [0.04 * u, 0.0, hd + 0.04 * u], axis: [0.7, 0.4, 0.4], fingers: [0.9, 0.2, -0.3] };
          const behind: RpgGrip = { side: 1, at: [0.3 * u, -0.35 * u, -0.18 * u], axis: [0, -0.3, -0.9], fingers: [0.2, -0.8, -0.4] };
          return [blendGrip(hangAt(-1), toChest, e), blendGrip(hangAt(1), behind, e)];
        }),
    );
  }

  // RpgThink: one hand on the chin, the other arm across under its elbow, weight shifting
  {
    const T = 6;
    const r = relaxed(T, { head: (t) => 4 + 2 * Math.sin((2 * Math.PI * t) / T), headYaw: (t) => 10 * Math.sin((2 * Math.PI * t) / T), headRoll: c(4) });
    out.push(
      make('RpgThink', T, r.body, r.feet, (t) => [
        { side: -1, at: [-0.02 * u, (0.3 + 0.01 * Math.sin((2 * Math.PI * t) / 1.5)) * u, hd + 0.16 * u], axis: [0.6, 0.6, 0.5], fingers: [0.4, 0.8, -0.4] },
        { side: 1, at: [-0.12 * u, -0.08 * u, hd + 0.12 * u], axis: [-0.9, 0.1, 0.3], fingers: [-0.3, 0.9, 0.2] },
      ], { loop: true }),
    );
  }

  // RpgLaugh: a big laugh: head back, shoulders bouncing, a hand to the belly, bending over
  {
    const T = 2.8;
    const bob = (t: number) => Math.max(0, Math.sin((2 * Math.PI * t) / 0.28)) * spline(k(0, T, [[0.2, 1], [1.8, 1], [2.4, 0]]), t);
    out.push(
      make('RpgLaugh', T,
        body({
          hPitch: k(3, T, [[0.5, -4], [1.4, 10], [2.2, 4]]),
          spine: (t) => spline(k(3, T, [[0.5, -10], [1.4, 18], [2.2, 4]]), t) + 3 * bob(t),
          head: (t) => spline(k(-2, T, [[0.5, -24], [1.4, 6], [2.2, -4]]), t) - 4 * bob(t),
          chest: (t) => 2 * bob(t),
          autoHips: { bend: k(0.01 * L, T, [[1.4, 0.04 * L]]) },
        }),
        { L: foot(0.01, 0.02 * L), R: foot(0.02, -0.02 * L) },
        (t) => {
          const e = spline(k(0, T, [[0.3, 1], [2.1, 1]]), t);
          return [blendGrip(hangAt(-1), { side: -1, at: [-0.08 * u, -0.38 * u, hd + 0.08 * u], axis: [0.8, 0.3, 0.4], fingers: [0.6, -0.2, -0.7] }, e), blendGrip(hangAt(1), gesture(1, 0.2, 0.6), 0.6 * e)];
        }),
    );
  }

  // RpgThreaten: step in, fist raised and shaken at someone, then back off
  {
    const T = 2.4;
    const inK = k(0, T, [[0.3, 0], [0.6, 1], [1.7, 1], [2.1, 0]]);
    const w = (t: number) => spline(inK, t);
    const shake = (t: number) => Math.sin((2 * Math.PI * t) / 0.22) * Math.max(0, Math.min(1, (t - 0.7) / 0.1)) * Math.max(0, Math.min(1, (1.6 - t) / 0.1));
    out.push(
      make('RpgThreaten', T,
        body({ hz: (t) => 0.1 * L * w(t), hPitch: (t) => 3 + 8 * w(t), spine: (t) => 3 + 8 * w(t), head: (t) => -2 + 6 * w(t), spineYaw: (t) => 10 * w(t), autoHips: { bend: (t) => 0.01 * L + 0.03 * L * w(t) } }),
        {
          L: foot(0.0, 0.0, { z: k(0, T, [[0.3, 0], [0.6, 0.18 * L], [1.7, 0.18 * L], [2.1, 0]]), lift: k(0, T, [[0.3, 0], [0.45, 0.05 * L], [0.6, 0], [1.7, 0], [1.9, 0.04 * L], [2.1, 0]]), plant: k(1, T, [[0.3, 1], [0.31, 0], [0.59, 0], [0.6, 1], [1.7, 1], [1.71, 0], [2.09, 0], [2.1, 1]]) }),
          R: foot(0.02, -0.02 * L, { pitch: (t) => 14 * w(t) }),
        },
        (t) => {
          const fist: RpgGrip = { side: -1, at: [-0.12 * u, (0.2 + 0.03 * shake(t)) * u, hd + (0.34 + 0.02 * shake(t)) * u], axis: [0.2, 0.9, 0.3], fingers: [0.9, -0.2, 0.3] };
          return [blendGrip(hangAt(-1), fist, w(t)), blendGrip(hangAt(1), gesture(1, 0.1, 0.3), 0.5 * w(t))];
        }),
    );
  }

  // ═════════════════════════════════════════════ sword & shield
  // the guard: left foot leading, body turned a little, sword up in front, shield covering the chest
  const ST = {
    lead: { x: 0.0, z: 0.22 * L, yaw: -12, pitch: 4 },
    rear: { x: 0.05, z: -0.22 * L, yaw: -40, pitch: 16 },
    hYaw: -18,
    spineYaw: -4,
    bend: 0.08 * L,
  };
  const swordGuard: Omit<HandKey, 't'> = { at: [-0.14 * u, -0.08 * u, hd + 0.24 * u], axis: [0.2, 0.7, 0.68], fingers: [1, 0, -0.25] };
  const shieldGuard: Omit<HandKey, 't'> = { at: [0.1 * u, -0.06 * u, hd + 0.2 * u], axis: [0, 1, 0.12], fingers: [-1, 0, 0.15] };
  const shieldGrip = (h: Omit<HandKey, 't'>): RpgGrip => ({ side: 1, ...h });
  const swordGrip = (h: Omit<HandKey, 't'>): RpgGrip => ({ side: -1, ...h });
  /** a sword-and-shield clip: body/feet tracks over the guard, sword and shield keyed paths */
  const swordClip = (name: string, T: number, o: { body?: Partial<BodyKeys>; lead?: Partial<FootKeys>; rear?: Partial<FootKeys>; sword: HandKey[]; shield?: HandKey[]; loop?: boolean; travel?: V3; info?: Record<string, number | string> }) => {
    const sw = path(o.sword);
    const sh = path(o.shield ?? [{ t: 0, ...shieldGuard }, { t: T, ...shieldGuard }]);
    return make(name, T,
      body({ hYaw: c(ST.hYaw), spineYaw: c(ST.spineYaw), hPitch: c(6), spine: c(5), head: c(0), autoHips: { bend: c(ST.bend) }, headYaw: (t) => -(val(o.body?.hYaw ?? c(ST.hYaw), t) + val(o.body?.spineYaw ?? c(ST.spineYaw), t)), ...o.body }),
      { L: foot(ST.lead.x, ST.lead.z, { yaw: c(ST.lead.yaw), pitch: c(ST.lead.pitch), ...o.lead }), R: foot(ST.rear.x, ST.rear.z, { yaw: c(ST.rear.yaw), pitch: c(ST.rear.pitch), ...o.rear }) },
      (t) => [swordGrip(sw(t)), shieldGrip(sh(t))],
      { loop: o.loop, travel: o.travel, info: { weapon: 'sword (right hand) + shield (left)', ...(o.info ?? {}) } });
  };
  const G = (t: number, h: Omit<HandKey, 't'> = swordGuard): HandKey => ({ t, ...h });
  const SG = (t: number): HandKey => ({ t, ...shieldGuard });

  // RpgSwordReady: the guard, breathing and shifting, the blade point moving a little
  {
    const T = 2.4;
    const s = (t: number, p = 0) => Math.sin((2 * Math.PI * t) / T + p);
    out.push(
      swordClip('RpgSwordReady', T, {
        loop: true,
        body: { hx: (t) => 0.012 * L * s(t), hRoll: (t) => 1.5 * s(t), spine: (t) => 5 + 1.5 * s(t, 1), hYaw: (t) => ST.hYaw + 2 * s(t, 0.5) },
        sword: [G(0), G(T / 2, { ...swordGuard, at: [-0.15 * u, -0.06 * u, hd + 0.26 * u], axis: [0.25, 0.75, 0.6] }), G(T)],
      }),
    );
  }

  // RpgSwordSlash: forehand: cock the blade over the right shoulder, step in, turn the hips and cut
  // down across to the lower left, recover to the guard
  {
    const T = 1.1;
    out.push(
      swordClip('RpgSwordSlash', T, {
        body: {
          hYaw: k(ST.hYaw, T, [[0.25, -40], [0.48, 22], [0.62, 28], [0.85, -5]]),
          spineYaw: k(ST.spineYaw, T, [[0.25, -20], [0.48, 14], [0.62, 18], [0.85, 0]]),
          hz: k(0, T, [[0.25, -0.02 * L], [0.48, 0.1 * L], [0.65, 0.1 * L], [0.95, 0.02 * L]]),
          spine: k(5, T, [[0.25, 0], [0.48, 14], [0.65, 16], [0.9, 7]]),
          spineRoll: k(0, T, [[0.25, -8], [0.5, 8], [0.7, 6]]),
          autoHips: { bend: k(ST.bend, T, [[0.48, 0.13 * L], [0.7, 0.12 * L]]) },
        },
        lead: { z: k(ST.lead.z, T, [[0.2, ST.lead.z], [0.42, ST.lead.z + 0.12 * L], [0.8, ST.lead.z + 0.12 * L], [1.0, ST.lead.z]]), lift: k(0, T, [[0.2, 0], [0.3, 0.04 * L], [0.42, 0], [0.82, 0], [0.9, 0.03 * L], [1.0, 0]]), plant: k(1, T, [[0.2, 1], [0.21, 0], [0.41, 0], [0.42, 1], [0.82, 1], [0.83, 0], [0.99, 0], [1.0, 1]]) },
        rear: { pitch: k(ST.rear.pitch, T, [[0.48, 40], [0.7, 36]]), yaw: k(ST.rear.yaw, T, [[0.48, -10], [0.7, -14]]) },
        sword: [
          G(0),
          { t: 0.25, at: [-0.3 * u, 0.22 * u, hd + 0.0 * u], axis: [-0.35, 0.75, -0.55], fingers: [0.4, 0.3, 0.85] },
          { t: 0.42, at: [-0.18 * u, 0.1 * u, hd + 0.38 * u], axis: [0.5, 0.45, 0.75], fingers: [0.6, -0.6, 0.0] },
          { t: 0.55, at: [0.12 * u, -0.22 * u, hd + 0.42 * u], axis: [0.85, -0.35, 0.4], fingers: [0.2, -0.95, -0.2] },
          { t: 0.68, at: [0.24 * u, -0.38 * u, hd + 0.2 * u], axis: [0.5, -0.8, -0.3], fingers: [-0.3, -0.5, -0.8] },
          G(1.0),
          G(T),
        ],
        shield: [SG(0), { t: 0.3, at: [0.16 * u, -0.02 * u, hd + 0.16 * u], axis: [0, 1, 0.1], fingers: [-1, 0, 0.1] }, { t: 0.55, at: [0.24 * u, -0.12 * u, hd + 0.08 * u], axis: [0.1, 1, -0.1], fingers: [-0.8, 0, 0.5] }, SG(1.0), SG(T)],
        info: { hitTime: 0.5 },
      }),
    );
  }

  // RpgSwordBackslash: backhand: blade across to the left shoulder, then cut out to the right
  {
    const T = 1.1;
    out.push(
      swordClip('RpgSwordBackslash', T, {
        body: {
          hYaw: k(ST.hYaw, T, [[0.25, 14], [0.5, -42], [0.65, -46], [0.9, -22]]),
          spineYaw: k(ST.spineYaw, T, [[0.25, 14], [0.5, -18], [0.65, -20], [0.9, -6]]),
          hz: k(0, T, [[0.5, 0.06 * L], [0.7, 0.06 * L]]),
          spine: k(5, T, [[0.25, 8], [0.5, 10]]),
          spineRoll: k(0, T, [[0.25, 6], [0.5, -6]]),
          autoHips: { bend: k(ST.bend, T, [[0.5, 0.12 * L], [0.75, 0.11 * L]]) },
        },
        lead: { yaw: k(ST.lead.yaw, T, [[0.5, -30], [0.75, -28]]), pitch: k(ST.lead.pitch, T, [[0.5, 14], [0.75, 12]]) },
        sword: [
          G(0),
          { t: 0.25, at: [0.18 * u, 0.12 * u, hd + 0.08 * u], axis: [0.7, 0.6, -0.3], fingers: [-0.3, 0.3, 0.9] },
          { t: 0.42, at: [0.0, 0.0, hd + 0.42 * u], axis: [-0.3, 0.2, 0.93], fingers: [-0.3, 0.9, -0.1] },
          { t: 0.55, at: [-0.3 * u, -0.06 * u, hd + 0.36 * u], axis: [-0.9, -0.1, 0.4], fingers: [0.1, 0.9, 0.3] },
          { t: 0.7, at: [-0.4 * u, -0.12 * u, hd + 0.1 * u], axis: [-0.7, -0.2, -0.6], fingers: [0.3, 0.8, -0.4] },
          G(1.0),
          G(T),
        ],
        shield: [SG(0), { t: 0.25, at: [0.2 * u, -0.1 * u, hd + 0.12 * u], axis: [0.1, 1, 0], fingers: [-0.7, 0, 0.6] }, SG(0.6), SG(T)],
        info: { hitTime: 0.5 },
      }),
    );
  }

  // RpgSwordOverhead: a big vertical chop: blade up and back, step in, bring it straight down
  {
    const T = 1.25;
    out.push(
      swordClip('RpgSwordOverhead', T, {
        body: {
          hYaw: k(ST.hYaw, T, [[0.35, -10], [0.6, -2], [0.8, -6]]),
          hz: k(0, T, [[0.35, -0.04 * L], [0.6, 0.12 * L], [0.85, 0.11 * L], [1.1, 0.02 * L]]),
          hPitch: k(6, T, [[0.35, -2], [0.6, 16], [0.85, 14]]),
          spine: k(5, T, [[0.35, -12], [0.6, 22], [0.85, 18], [1.1, 7]]),
          head: k(0, T, [[0.35, -10], [0.6, 4]]),
          autoHips: { bend: k(ST.bend, T, [[0.35, 0.06 * L], [0.62, 0.16 * L], [0.9, 0.14 * L]]) },
        },
        lead: { z: k(ST.lead.z, T, [[0.3, ST.lead.z], [0.55, ST.lead.z + 0.14 * L], [0.95, ST.lead.z + 0.14 * L], [1.15, ST.lead.z]]), lift: k(0, T, [[0.3, 0], [0.42, 0.05 * L], [0.55, 0], [0.95, 0], [1.05, 0.03 * L], [1.15, 0]]), plant: k(1, T, [[0.3, 1], [0.31, 0], [0.54, 0], [0.55, 1], [0.95, 1], [0.96, 0], [1.14, 0], [1.15, 1]]) },
        rear: { pitch: k(ST.rear.pitch, T, [[0.6, 34], [0.9, 30]]) },
        sword: [
          G(0),
          { t: 0.35, at: [-0.08 * u, 0.42 * u, hd - 0.02 * u], axis: [0.05, 0.5, -0.86], fingers: [0.9, 0.2, 0.1] },
          { t: 0.5, at: [-0.06 * u, 0.32 * u, hd + 0.3 * u], axis: [0.05, 0.95, 0.3], fingers: [0.9, -0.1, 0.0] },
          { t: 0.62, at: [-0.04 * u, -0.12 * u, hd + 0.46 * u], axis: [0.05, -0.1, 1], fingers: [0.9, -0.3, 0.0] },
          { t: 0.78, at: [-0.06 * u, -0.3 * u, hd + 0.34 * u], axis: [0.05, -0.4, 0.92], fingers: [0.9, -0.2, 0] },
          G(1.1),
          G(T),
        ],
        shield: [SG(0), { t: 0.35, at: [0.24 * u, -0.1 * u, hd + 0.1 * u], axis: [0.2, 1, 0], fingers: [-0.6, 0, 0.7] }, { t: 0.62, at: [0.22 * u, -0.2 * u, hd + 0.02 * u], axis: [0.2, 1, -0.1], fingers: [-0.6, 0, 0.7] }, SG(1.1), SG(T)],
        info: { hitTime: 0.6 },
      }),
    );
  }

  // RpgSwordThrust: drop the point to the target, lunge, extend the arm, recover
  {
    const T = 1.0;
    out.push(
      swordClip('RpgSwordThrust', T, {
        body: {
          hYaw: k(ST.hYaw, T, [[0.2, -30], [0.42, 6], [0.58, 4], [0.85, -12]]),
          spineYaw: k(ST.spineYaw, T, [[0.42, 8], [0.6, 6]]),
          hz: k(0, T, [[0.2, -0.03 * L], [0.42, 0.2 * L], [0.6, 0.2 * L], [0.9, 0.03 * L]]),
          hPitch: k(6, T, [[0.42, 14], [0.6, 14]]),
          spine: k(5, T, [[0.42, 10], [0.6, 10]]),
          autoHips: { bend: k(ST.bend, T, [[0.42, 0.18 * L], [0.6, 0.17 * L]]) },
        },
        lead: { z: k(ST.lead.z, T, [[0.15, ST.lead.z], [0.4, ST.lead.z + 0.28 * L], [0.7, ST.lead.z + 0.28 * L], [0.92, ST.lead.z]]), lift: k(0, T, [[0.15, 0], [0.27, 0.05 * L], [0.4, 0], [0.7, 0], [0.82, 0.04 * L], [0.92, 0]]), pitch: k(ST.lead.pitch, T, [[0.36, -12], [0.42, 0], [0.7, 0]]), plant: k(1, T, [[0.15, 1], [0.16, 0], [0.39, 0], [0.4, 1], [0.7, 1], [0.71, 0], [0.91, 0], [0.92, 1]]) },
        rear: { pitch: k(ST.rear.pitch, T, [[0.42, 30], [0.6, 28]]) },
        sword: [
          G(0),
          { t: 0.2, at: [-0.2 * u, -0.12 * u, hd + 0.06 * u], axis: [0.08, 0.1, 1], fingers: [1, -0.2, 0] },
          { t: 0.42, at: [-0.04 * u, -0.02 * u, hd + 0.6 * u], axis: [0, 0.05, 1], fingers: [1, -0.2, 0] },
          { t: 0.56, at: [-0.04 * u, -0.02 * u, hd + 0.6 * u], axis: [0, 0.05, 1], fingers: [1, -0.2, 0] },
          G(0.88),
          G(T),
        ],
        shield: [SG(0), { t: 0.42, at: [0.22 * u, -0.14 * u, hd + 0.04 * u], axis: [0.2, 1, -0.2], fingers: [-0.6, 0, 0.7] }, SG(0.88), SG(T)],
        info: { hitTime: 0.45 },
      }),
    );
  }

  // RpgShieldBlock: snap the shield up and out, brace, take the hit (rocked back), lower it again
  {
    const T = 1.2;
    out.push(
      swordClip('RpgShieldBlock', T, {
        body: {
          hz: k(0, T, [[0.2, 0.02 * L], [0.45, 0.01 * L], [0.52, -0.04 * L], [0.7, -0.02 * L]]),
          hPitch: k(6, T, [[0.2, 12], [0.45, 12], [0.52, 4], [0.75, 10]]),
          spine: k(5, T, [[0.2, 12], [0.45, 12], [0.52, 2], [0.75, 9]]),
          head: k(0, T, [[0.2, 10], [0.52, 4], [0.8, 8]]),
          autoHips: { bend: k(ST.bend, T, [[0.2, 0.14 * L], [0.52, 0.16 * L], [0.9, 0.12 * L]]) },
        },
        rear: { pitch: k(ST.rear.pitch, T, [[0.2, 26], [0.52, 30]]) },
        sword: [G(0), { t: 0.25, at: [-0.22 * u, -0.14 * u, hd + 0.14 * u], axis: [0.1, 0.8, 0.55], fingers: [1, 0, -0.2] }, { t: 0.9, at: [-0.22 * u, -0.14 * u, hd + 0.14 * u], axis: [0.1, 0.8, 0.55], fingers: [1, 0, -0.2] }, G(T)],
        shield: [SG(0), { t: 0.2, at: [-0.02 * u, 0.2 * u, hd + 0.34 * u], axis: [-0.1, 1, 0.1], fingers: [-1, 0, 0.1] }, { t: 0.45, at: [-0.02 * u, 0.2 * u, hd + 0.34 * u], axis: [-0.1, 1, 0.1], fingers: [-1, 0, 0.1] }, { t: 0.52, at: [0.0, 0.22 * u, hd + 0.24 * u], axis: [-0.1, 1, 0.25], fingers: [-1, 0, 0.1] }, { t: 0.85, at: [-0.02 * u, 0.18 * u, hd + 0.32 * u], axis: [-0.1, 1, 0.1], fingers: [-1, 0, 0.1] }, SG(T)],
        info: { impactTime: 0.48 },
      }),
    );
  }

  // RpgShieldBash: step in behind the shield and drive it out from the shoulder
  {
    const T = 1.0;
    out.push(
      swordClip('RpgShieldBash', T, {
        body: {
          hYaw: k(ST.hYaw, T, [[0.25, -36], [0.45, -6], [0.6, -8], [0.85, -16]]),
          hz: k(0, T, [[0.25, -0.02 * L], [0.45, 0.16 * L], [0.6, 0.15 * L], [0.9, 0.02 * L]]),
          hPitch: k(6, T, [[0.45, 14], [0.6, 12]]),
          spine: k(5, T, [[0.25, 10], [0.45, 14]]),
          autoHips: { bend: k(ST.bend, T, [[0.45, 0.15 * L], [0.6, 0.14 * L]]) },
        },
        lead: { z: k(ST.lead.z, T, [[0.2, ST.lead.z], [0.42, ST.lead.z + 0.2 * L], [0.7, ST.lead.z + 0.2 * L], [0.92, ST.lead.z]]), lift: k(0, T, [[0.2, 0], [0.31, 0.04 * L], [0.42, 0], [0.7, 0], [0.8, 0.03 * L], [0.92, 0]]), plant: k(1, T, [[0.2, 1], [0.21, 0], [0.41, 0], [0.42, 1], [0.7, 1], [0.71, 0], [0.91, 0], [0.92, 1]]) },
        rear: { pitch: k(ST.rear.pitch, T, [[0.45, 34], [0.65, 30]]) },
        sword: [G(0), { t: 0.3, at: [-0.26 * u, -0.1 * u, hd + 0.0], axis: [-0.1, 0.8, 0.5], fingers: [1, 0, -0.2] }, G(0.9), G(T)],
        shield: [SG(0), { t: 0.25, at: [0.18 * u, -0.04 * u, hd + 0.12 * u], axis: [0, 1, 0.1], fingers: [-1, 0, 0.1] }, { t: 0.45, at: [0.06 * u, 0.02 * u, hd + 0.5 * u], axis: [0, 1, 0.1], fingers: [-1, 0, 0.1] }, { t: 0.58, at: [0.06 * u, 0.02 * u, hd + 0.48 * u], axis: [0, 1, 0.1], fingers: [-1, 0, 0.1] }, SG(0.9), SG(T)],
        info: { hitTime: 0.45 },
      }),
    );
  }

  // RpgSwordCombo: slash, backslash, thrust, one flowing sequence with steps
  {
    const T = 2.4;
    out.push(
      swordClip('RpgSwordCombo', T, {
        body: {
          hYaw: k(ST.hYaw, T, [[0.25, -40], [0.48, 22], [0.75, 14], [1.0, -42], [1.25, -30], [1.5, 6], [1.7, 4], [2.1, -12]]),
          spineYaw: k(ST.spineYaw, T, [[0.25, -20], [0.48, 14], [0.75, 12], [1.0, -18], [1.5, 8]]),
          hz: k(0, T, [[0.48, 0.08 * L], [1.0, 0.14 * L], [1.5, 0.3 * L], [1.7, 0.3 * L]], 0.22 * L),
          spine: k(5, T, [[0.48, 14], [0.75, 8], [1.0, 10], [1.5, 10], [2.0, 6]]),
          autoHips: { bend: k(ST.bend, T, [[0.48, 0.13 * L], [1.0, 0.12 * L], [1.5, 0.18 * L], [1.8, 0.15 * L]], ST.bend) },
        },
        lead: { z: k(ST.lead.z, T, [[0.2, ST.lead.z], [0.42, ST.lead.z + 0.1 * L], [1.25, ST.lead.z + 0.1 * L], [1.45, ST.lead.z + 0.32 * L], [2.0, ST.lead.z + 0.32 * L], [2.2, ST.lead.z + 0.22 * L]], ST.lead.z + 0.22 * L), lift: k(0, T, [[0.2, 0], [0.3, 0.04 * L], [0.42, 0], [1.25, 0], [1.35, 0.05 * L], [1.45, 0], [2.0, 0], [2.1, 0.03 * L], [2.2, 0]]), plant: k(1, T, [[0.2, 1], [0.21, 0], [0.41, 0], [0.42, 1], [1.25, 1], [1.26, 0], [1.44, 0], [1.45, 1], [2.0, 1], [2.01, 0], [2.19, 0], [2.2, 1]]) },
        rear: {
          z: k(ST.rear.z, T, [[0.7, ST.rear.z], [0.95, ST.rear.z + 0.12 * L], [1.9, ST.rear.z + 0.12 * L], [2.15, ST.rear.z + 0.22 * L]], ST.rear.z + 0.22 * L),
          lift: k(0, T, [[0.7, 0], [0.82, 0.04 * L], [0.95, 0], [1.9, 0], [2.02, 0.03 * L], [2.15, 0]]),
          pitch: k(ST.rear.pitch, T, [[0.48, 40], [0.65, 30], [1.5, 34]]),
          plant: k(1, T, [[0.7, 1], [0.71, 0], [0.94, 0], [0.95, 1], [1.9, 1], [1.91, 0], [2.14, 0], [2.15, 1]]),
        },
        sword: [
          G(0),
          { t: 0.25, at: [-0.3 * u, 0.22 * u, hd], axis: [-0.35, 0.75, -0.55], fingers: [0.4, 0.3, 0.85] },
          { t: 0.48, at: [0.08 * u, -0.18 * u, hd + 0.42 * u], axis: [0.85, -0.3, 0.45], fingers: [0.2, -0.95, -0.2] },
          { t: 0.75, at: [0.2 * u, 0.1 * u, hd + 0.1 * u], axis: [0.7, 0.6, -0.3], fingers: [-0.3, 0.3, 0.9] },
          { t: 1.0, at: [-0.28 * u, -0.06 * u, hd + 0.36 * u], axis: [-0.9, -0.1, 0.4], fingers: [0.1, 0.9, 0.3] },
          { t: 1.25, at: [-0.2 * u, -0.12 * u, hd + 0.06 * u], axis: [0.08, 0.1, 1], fingers: [1, -0.2, 0] },
          { t: 1.5, at: [-0.04 * u, -0.02 * u, hd + 0.6 * u], axis: [0, 0.05, 1], fingers: [1, -0.2, 0] },
          { t: 1.65, at: [-0.04 * u, -0.02 * u, hd + 0.6 * u], axis: [0, 0.05, 1], fingers: [1, -0.2, 0] },
          G(2.1),
          G(T),
        ],
        travel: [0, 0, 0.22 * L],
        info: { hitTimes: '0.48,1.0,1.55' },
      }),
    );
  }

  // ═════════════════════════════════════════════ greatsword (both hands)
  // the hilt held in both hands (right above left on the grip), the blade along the thumbs
  const gsHands = (h: { at: V3; axis: V3; fingers: V3 }): RpgGrip[] => {
    const a = h.axis;
    const n = Math.hypot(a[0], a[1], a[2]) || 1;
    const A: V3 = [a[0] / n, a[1] / n, a[2] / n];
    const gap = 0.1 * u;
    return [
      { side: -1, at: h.at, axis: A, fingers: h.fingers, slide: true },
      { side: 1, at: [h.at[0] - A[0] * gap, h.at[1] - A[1] * gap, h.at[2] - A[2] * gap], axis: A, fingers: h.fingers, slide: true },
    ];
  };
  const GS = { lead: { x: 0.02, z: 0.26 * L, yaw: -15, pitch: 4 }, rear: { x: 0.06, z: -0.26 * L, yaw: -45, pitch: 14 }, hYaw: -22, bend: 0.1 * L };
  const gsGuard: Omit<HandKey, 't'> = { at: [-0.04 * u, -0.22 * u, hd + 0.26 * u], axis: [0.05, 0.75, 0.66], fingers: [1, 0, -0.1] };
  const gsClip = (name: string, T: number, o: { body?: Partial<BodyKeys>; lead?: Partial<FootKeys>; rear?: Partial<FootKeys>; blade: HandKey[]; loop?: boolean; info?: Record<string, number | string> }) => {
    const bl = path(o.blade);
    return make(name, T,
      body({ hYaw: c(GS.hYaw), spineYaw: c(-4), hPitch: c(7), spine: c(6), head: c(0), autoHips: { bend: c(GS.bend) }, headYaw: (t) => -(val(o.body?.hYaw ?? c(GS.hYaw), t) + val(o.body?.spineYaw ?? c(-4), t)), ...o.body }),
      { L: foot(GS.lead.x, GS.lead.z, { yaw: c(GS.lead.yaw), pitch: c(GS.lead.pitch), ...o.lead }), R: foot(GS.rear.x, GS.rear.z, { yaw: c(GS.rear.yaw), pitch: c(GS.rear.pitch), ...o.rear }) },
      (t) => gsHands(bl(t)),
      { loop: o.loop, info: { weapon: 'greatsword (both hands, right hand on top)', ...(o.info ?? {}) } });
  };
  const GG = (t: number, h: Omit<HandKey, 't'> = gsGuard): HandKey => ({ t, ...h });
  {
    const T = 2.6;
    const s = (t: number, p = 0) => Math.sin((2 * Math.PI * t) / T + p);
    out.push(gsClip('RpgGreatswordReady', T, { loop: true, body: { hx: (t) => 0.012 * L * s(t), hRoll: (t) => 1.5 * s(t), spine: (t) => 6 + 1.5 * s(t, 1) }, blade: [GG(0), GG(T / 2, { ...gsGuard, at: [-0.04 * u, -0.2 * u, hd + 0.28 * u], axis: [0.08, 0.8, 0.6] }), GG(T)] }));
  }
  {
    const T = 1.6;
    out.push(
      gsClip('RpgGreatswordOverhead', T, {
        body: {
          hz: k(0, T, [[0.5, -0.05 * L], [0.82, 0.16 * L], [1.1, 0.15 * L], [1.45, 0.02 * L]]),
          hPitch: k(7, T, [[0.5, -6], [0.82, 22], [1.1, 18]]),
          spine: k(6, T, [[0.5, -16], [0.82, 26], [1.1, 20], [1.4, 8]]),
          spineRoll: k(0, T, [[0.5, 6], [0.82, -2]]),
          head: k(0, T, [[0.5, -12], [0.82, 6]]),
          autoHips: { bend: k(GS.bend, T, [[0.5, 0.06 * L], [0.85, 0.2 * L], [1.15, 0.18 * L]]) },
        },
        lead: { z: k(GS.lead.z, T, [[0.45, GS.lead.z], [0.75, GS.lead.z + 0.16 * L], [1.2, GS.lead.z + 0.16 * L], [1.45, GS.lead.z]]), lift: k(0, T, [[0.45, 0], [0.6, 0.06 * L], [0.75, 0], [1.2, 0], [1.32, 0.03 * L], [1.45, 0]]), plant: k(1, T, [[0.45, 1], [0.46, 0], [0.74, 0], [0.75, 1], [1.2, 1], [1.21, 0], [1.44, 0], [1.45, 1]]) },
        rear: { pitch: k(GS.rear.pitch, T, [[0.82, 36], [1.1, 32]]) },
        blade: [
          GG(0),
          { t: 0.5, at: [-0.08 * u, 0.4 * u, hd - 0.04 * u], axis: [0.15, 0.35, -0.92], fingers: [1, 0.2, 0.2] },
          { t: 0.7, at: [-0.04 * u, 0.3 * u, hd + 0.26 * u], axis: [0.05, 0.98, 0.15], fingers: [1, 0, 0] },
          { t: 0.82, at: [-0.02 * u, -0.14 * u, hd + 0.44 * u], axis: [0.02, -0.15, 1], fingers: [1, -0.2, 0] },
          { t: 1.0, at: [-0.02 * u, -0.4 * u, hd + 0.34 * u], axis: [0.02, -0.45, 0.9], fingers: [1, -0.1, 0] },
          GG(1.45),
          GG(T),
        ],
        info: { hitTime: 0.82 },
      }),
    );
  }
  {
    const T = 1.6;
    out.push(
      gsClip('RpgGreatswordSweep', T, {
        body: {
          hYaw: k(GS.hYaw, T, [[0.45, -70], [0.75, 30], [0.95, 50], [1.35, -10]]),
          spineYaw: k(-4, T, [[0.45, -30], [0.75, 14], [0.95, 22], [1.35, 0]]),
          spine: k(6, T, [[0.45, 4], [0.75, 10]]),
          spineRoll: k(0, T, [[0.45, -6], [0.8, 6]]),
          autoHips: { bend: k(GS.bend, T, [[0.45, 0.12 * L], [0.8, 0.16 * L], [1.1, 0.14 * L]]) },
        },
        lead: { yaw: k(GS.lead.yaw, T, [[0.45, -30], [0.8, 20], [1.1, 18], [1.4, -10]]), pitch: k(GS.lead.pitch, T, [[0.8, 14], [1.1, 12]]) },
        rear: { yaw: k(GS.rear.yaw, T, [[0.45, -70], [0.8, -10], [1.1, -14]]), pitch: k(GS.rear.pitch, T, [[0.45, 10], [0.8, 40], [1.1, 34]]) },
        blade: [
          GG(0),
          { t: 0.45, at: [-0.34 * u, -0.06 * u, hd + 0.04 * u], axis: [-0.8, 0.15, -0.55], fingers: [0.1, 0.95, -0.2] },
          { t: 0.62, at: [-0.2 * u, -0.08 * u, hd + 0.4 * u], axis: [-0.2, 0.0, 0.98], fingers: [0.1, 0.98, 0] },
          { t: 0.78, at: [0.18 * u, -0.1 * u, hd + 0.38 * u], axis: [0.9, -0.05, 0.4], fingers: [0, 0.98, -0.1] },
          { t: 0.98, at: [0.32 * u, -0.12 * u, hd + 0.04 * u], axis: [0.6, -0.1, -0.8], fingers: [0.1, 0.95, 0.1] },
          GG(1.45),
          GG(T),
        ],
        info: { hitTime: 0.7 },
      }),
    );
  }
  {
    const T = 1.4;
    out.push(
      gsClip('RpgGreatswordRising', T, {
        body: {
          hYaw: k(GS.hYaw, T, [[0.35, -40], [0.65, 18], [0.85, 22], [1.2, -10]]),
          hPitch: k(7, T, [[0.35, 20], [0.65, -6], [0.85, -4]]),
          spine: k(6, T, [[0.35, 22], [0.65, -10], [0.85, -6], [1.2, 6]]),
          head: k(0, T, [[0.35, 10], [0.65, -14]]),
          autoHips: { bend: k(GS.bend, T, [[0.35, 0.22 * L], [0.65, 0.06 * L], [0.9, 0.08 * L]]) },
        },
        rear: { pitch: k(GS.rear.pitch, T, [[0.35, 10], [0.65, 38], [0.9, 30]]), yaw: k(GS.rear.yaw, T, [[0.65, -15], [0.9, -18]]) },
        blade: [
          GG(0),
          { t: 0.35, at: [-0.17 * u, -0.26 * u, hd + 0.2 * u], axis: [-0.4, -0.5, -0.75], fingers: [0.8, -0.3, 0.5] },
          { t: 0.55, at: [-0.08 * u, -0.2 * u, hd + 0.42 * u], axis: [0.1, 0.3, 0.95], fingers: [1, -0.1, -0.1] },
          { t: 0.72, at: [0.08 * u, 0.36 * u, hd + 0.2 * u], axis: [0.35, 0.9, -0.2], fingers: [0.9, -0.3, 0.3] },
          GG(1.2),
          GG(T),
        ],
        info: { hitTime: 0.58 },
      }),
    );
  }

  // ═════════════════════════════════════════════ magic
  const castStance = { lead: { x: 0.01, z: 0.16 * L }, rear: { x: 0.04, z: -0.16 * L } };
  // RpgCastBolt: gather the right hand back, then thrust it out, palm forward, the body behind it
  {
    const T = 1.2;
    const e = k(0, T, [[0.12, 0], [0.4, 0.4], [0.55, 1], [0.72, 1], [1.05, 0]]);
    out.push(
      make('RpgCastBolt', T,
        body({
          hYaw: k(-15, T, [[0.4, -40], [0.55, 10], [0.72, 8]], -15),
          spineYaw: k(0, T, [[0.4, -14], [0.55, 6]], 0),
          hz: k(0, T, [[0.4, -0.04 * L], [0.55, 0.08 * L], [0.75, 0.07 * L]], 0),
          spine: k(4, T, [[0.4, 0], [0.55, 10]], 4),
          autoHips: { bend: k(0.05 * L, T, [[0.55, 0.11 * L], [0.8, 0.1 * L]], 0.05 * L) },
          headYaw: (t) => -(spline(k(-15, T, [[0.4, -40], [0.55, 10], [0.72, 8]], -15), t) + spline(k(0, T, [[0.4, -14], [0.55, 6]], 0), t)),
        }),
        { L: foot(castStance.lead.x, castStance.lead.z, { yaw: c(-10) }), R: foot(castStance.rear.x, castStance.rear.z, { yaw: c(-35), pitch: k(10, T, [[0.55, 30], [0.75, 26]]) }) },
        (t) => {
          const w = spline(e, t);
          const back: RpgGrip = { side: -1, at: [-0.26 * u, 0.0, hd - 0.04 * u], axis: [0, 0.9, 0.4], fingers: [0.3, 0.6, 0.7] };
          const push: RpgGrip = { side: -1, at: [-0.02 * u, 0.08 * u, hd + 0.58 * u], axis: [0.9, 0.2, 0.1], fingers: [0, 1, 0.1] };
          const R = t < 0.4 ? blendGrip(hangAt(-1), back, Math.min(1, t / 0.4)) : blendGrip(back, push, Math.min(1, Math.max(0, (w - 0.4) / 0.6)));
          const R2 = t > 0.75 ? blendGrip(push, hangAt(-1), Math.min(1, (t - 0.75) / 0.3)) : R;
          return [R2, blendGrip(hangAt(1), gesture(1, 0.3, 0.6), Math.min(1, 1.5 * w))];
        }, { info: { castTime: 0.55 } }),
    );
  }
  // RpgCastArea: both hands rise overhead gathering power, then slam down to the ground
  {
    const T = 1.8;
    const rise = k(0, T, [[0.15, 0], [0.75, 1], [0.95, 1]], 0);
    const slam = k(0, T, [[0.95, 0], [1.12, 1], [1.4, 1], [1.7, 0]], 0);
    out.push(
      make('RpgCastArea', T,
        body({
          hPitch: (t) => 3 - 6 * spline(rise, t) + 26 * spline(slam, t),
          spine: (t) => 3 - 12 * spline(rise, t) + 24 * spline(slam, t),
          head: (t) => -2 - 14 * spline(rise, t) + 18 * spline(slam, t),
          autoHips: { bend: (t) => 0.02 * L + 0.24 * L * spline(slam, t) },
        }),
        { L: foot(0.04, 0.06 * L), R: foot(0.05, -0.06 * L, { pitch: (t) => 14 * spline(slam, t) }) },
        (t) => {
          const r = spline(rise, t);
          const s = spline(slam, t);
          const up = (side: 1 | -1): RpgGrip => ({ side, at: [side * 0.18 * u, 0.7 * u, hd + 0.08 * u], axis: [0, 0.3, 0.95], fingers: [-side * 0.3, 1, 0] });
          const down = (side: 1 | -1): RpgGrip => ({ side, at: [side * 0.2 * u, -0.6 * u, hd + 0.34 * u], axis: [0, -0.2, 1], fingers: [0, -1, 0.3] });
          return ([1, -1] as const).map((side) => blendGrip(blendGrip(hangAt(side), up(side), r), down(side), s));
        }, { info: { castTime: 1.12 } }),
    );
  }
  // RpgChannel: both hands forward, holding a spell, swaying and straining a little
  {
    const T = 3;
    const sw = (t: number, p = 0) => Math.sin((2 * Math.PI * t) / T + p);
    out.push(
      make('RpgChannel', T,
        body({ hz: (t) => 0.01 * L * sw(t), spine: (t) => 6 + 2 * sw(t, 1), head: c(2), hRoll: (t) => 1.5 * sw(t), autoHips: { bend: c(0.08 * L) } }),
        { L: foot(castStance.lead.x, castStance.lead.z, { yaw: c(-8) }), R: foot(castStance.rear.x, castStance.rear.z, { yaw: c(-25), pitch: c(12) }) },
        (t) => ([1, -1] as const).map((side) => ({ side, at: [side * (0.12 + 0.015 * sw(t * 2, side)) * u, (0.02 + 0.02 * sw(t * 2)) * u, hd + 0.44 * u], axis: [0, 0.95, 0.3], fingers: [-side * 0.5, 0.6, 0.6] }) as RpgGrip),
        { loop: true }),
    );
  }
  // RpgHeal: hands raised to the sky, head up, then brought down to the chest
  {
    const T = 2.6;
    const up = k(0, T, [[0.2, 0], [0.9, 1], [1.5, 1], [2.2, 0]], 0);
    out.push(
      make('RpgHeal', T,
        body({ spine: (t) => 3 - 10 * spline(up, t), head: (t) => -2 - 24 * spline(up, t), hPitch: (t) => 3 - 4 * spline(up, t), autoHips: { bend: c(0.01 * L) } }),
        { L: foot(0.01, 0.02 * L), R: foot(0.02, -0.02 * L, { pitch: (t) => 10 * spline(up, t) }) },
        (t) => {
          const w = spline(up, t);
          const tail = spline(k(0, T, [[1.5, 0], [2.0, 1], [2.4, 0]], 0), t);
          const sky = (side: 1 | -1): RpgGrip => ({ side, at: [side * 0.32 * u, 0.62 * u, hd + 0.1 * u], axis: [0, 0.3, 0.95], fingers: [side * 0.4, 1, 0.2] });
          const chest = (side: 1 | -1): RpgGrip => ({ side, at: [side * 0.06 * u, 0.0, hd + 0.08 * u], axis: [-side * 0.6, 0.6, 0.5], fingers: [-side * 0.8, 0.5, -0.2] });
          return ([1, -1] as const).map((side) => blendGrip(blendGrip(hangAt(side), sky(side), w), chest(side), tail));
        }, { info: { castTime: 1.2 } }),
    );
  }

  // ═════════════════════════════════════════════ dodges
  // RpgDodgeBack: a quick crouch and a hop back, landing ready
  {
    const T = 1.0;
    const D = -0.75 * L;
    out.push(
      make('RpgDodgeBack', T,
        body({
          hy: [[0, -0.06 * L], [0.12, -0.16 * L], [0.24, -0.02 * L], [0.38, 0.04 * L], [0.52, -0.06 * L], [0.62, -0.2 * L], [0.8, -0.12 * L], [T, -0.06 * L]],
          hz: [[0, 0], [0.12, 0.02 * L], [0.24, -0.1 * L], [0.52, D + 0.05 * L], [0.65, D], [T, D]],
          hPitch: k(8, T, [[0.12, 16], [0.35, 6], [0.62, 18], [0.85, 10]], 8),
          spine: k(6, T, [[0.12, 14], [0.35, 4], [0.62, 16]], 6),
          head: k(-6, T, [[0.12, 0], [0.62, -10]], -6),
          autoHips: undefined,
        }),
        {
          L: foot(0.03, 0.08 * L, { z: [[0, 0.08 * L], [0.22, 0.08 * L], [0.5, D + 0.1 * L], [T, D + 0.08 * L]], pitch: k(6, T, [[0.12, 4], [0.22, 40], [0.4, 30], [0.5, 20], [0.6, 6]], 6), tuck: k(0, T, [[0.24, 0], [0.38, 0.06 * L], [0.5, 0]], 0) }),
          R: foot(0.04, -0.08 * L, { z: [[0, -0.08 * L], [0.24, -0.08 * L], [0.48, D - 0.06 * L], [T, D - 0.08 * L]], pitch: k(12, T, [[0.12, 8], [0.24, 40], [0.4, 30], [0.48, 24], [0.6, 14]], 12), tuck: k(0, T, [[0.26, 0], [0.38, 0.05 * L], [0.48, 0]], 0) }),
        },
        () => [
          { side: -1, at: [-0.2 * u, -0.1 * u, hd + 0.22 * u], axis: [0.2, 0.8, 0.5], fingers: [0.8, 0, -0.3] },
          { side: 1, at: [0.18 * u, -0.08 * u, hd + 0.22 * u], axis: [-0.2, 0.8, 0.5], fingers: [-0.8, 0, -0.3] },
        ],
        { travel: [0, 0, D] }),
    );
  }
  // RpgDodgeLeft (and Right, mirrored): a low side-hop to the left
  {
    const T = 0.95;
    const D = 0.8 * L;
    const left = make('RpgDodgeLeft', T,
      body({
        hy: [[0, -0.06 * L], [0.12, -0.16 * L], [0.24, -0.04 * L], [0.36, 0.0], [0.5, -0.1 * L], [0.6, -0.2 * L], [0.78, -0.12 * L], [T, -0.06 * L]],
        hx: [[0, 0], [0.12, -0.03 * L], [0.24, 0.1 * L], [0.5, D - 0.05 * L], [0.62, D], [T, D]],
        hRoll: k(0, T, [[0.12, -6], [0.32, 12], [0.6, 6]], 0),
        spineRoll: k(0, T, [[0.32, -8], [0.6, -4]], 0),
        hPitch: k(8, T, [[0.12, 14], [0.6, 16]], 8),
        spine: k(6, T, [[0.12, 12], [0.6, 14]], 6),
        autoHips: undefined,
      }),
      {
        L: foot(0.06, 0.04 * L, { x: [[0, 0.06], [0.2, 0.06], [0.46, 0.06 + D], [T, 0.06 + D]], pitch: k(8, T, [[0.12, 6], [0.22, 30], [0.4, 20], [0.48, 10]], 8), tuck: k(0, T, [[0.22, 0], [0.34, 0.06 * L], [0.46, 0]], 0) }),
        R: foot(0.06, -0.04 * L, { x: [[0, 0.06], [0.24, 0.06], [0.52, 0.06 - D], [T, 0.06 - D]], pitch: k(8, T, [[0.12, 6], [0.24, 36], [0.42, 20], [0.52, 10]], 8), tuck: k(0, T, [[0.26, 0], [0.38, 0.05 * L], [0.52, 0]], 0) }),
      },
      () => [
        { side: -1, at: [-0.2 * u, -0.1 * u, hd + 0.22 * u], axis: [0.2, 0.8, 0.5], fingers: [0.8, 0, -0.3] },
        { side: 1, at: [0.24 * u, -0.12 * u, hd + 0.16 * u], axis: [-0.2, 0.8, 0.5], fingers: [-0.8, 0, -0.3] },
      ],
      { travel: [D, 0, 0] });
    out.push(left, mirrorClip(left, 'RpgDodgeRight'));
  }

  return out;
}

const val = (tr: Track | undefined, t: number) => (!tr ? 0 : typeof tr === 'function' ? tr(t) : spline(tr, t));
/** keys that wrap (for looping gestures) */
function periodicKeys(kk: Keys, T: number) {
  return (t: number) => spline(kk, ((t % T) + T) % T);
}
