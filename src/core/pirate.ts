/**
 * The pirate wardrobe: tricorn and bicorne hats, an eye patch, a waistcoat, a cutlass and a
 * parrot on the shoulder. Built like everything else: shells of the body, lofted tubes and boxes,
 * skinned to the bones under them.
 */
import { box } from './clothing';
import { Part, ring, Ring } from './loft';
import { add, lerp, norm, qRotate, scale, V3 } from './math';
import { handToolFrame } from './hold';
import { wardrobeKit, WardrobeCtx } from './military';

const X: V3 = [1, 0, 0];
const Z: V3 = [0, 0, 1];

export function buildPirate(c: WardrobeCtx) {
  const k = wardrobeKit(c);
  const { out, d, hh, hw, mat, id, e, W, at, sk } = k;

  /**
   * A brim lofted around the crown: radius r(θ), width w(θ), turned up by tilt(θ) (radians from
   * flat). θ = π/2 is the front (+Z).
   */
  const brim = (name: string, y0: number, A: number, B: number, rf: (th: number) => number, wf: (th: number) => number, tf: (th: number) => number): Part => {
    const rings: Ring[] = [];
    const M = 36;
    for (let i = 0; i <= M; i++) {
      const th = (i / M) * Math.PI * 2;
      const rr = rf(th);
      const base: V3 = [A * rr * Math.cos(th), y0, B * rr * Math.sin(th)];
      const out1: V3 = norm([B * Math.cos(th), 0, A * Math.sin(th)]);
      const t = tf(th);
      const w = wf(th);
      // the brim's cross-section: from the crown outward, tipped up by t
      const dirUp: V3 = norm(add(scale(out1, Math.cos(t)), [0, Math.sin(t), 0]));
      const centre = add(base, scale(dirUp, w / 2));
      // p across the brim (outward/up), q its thickness; travel goes around the hat
      const q: V3 = norm([-out1[0] * Math.sin(t), Math.cos(t), -out1[2] * Math.sin(t)]);
      rings.push(ring(centre, dirUp, q, w / 2, 0.012 * hh, 3, hw));
    }
    return { name, material: mat('head'), capStart: true, capEnd: true, rings };
  };

  // ───────────────────────────────────────────────────────── hats
  const hd = id('head');
  if (hd === 'tricorn') {
    const h = k.dome('head.tricorn', mat('head'), 0.58, 0.06 * hh + k.hairPad + e, 3, -0.25);
    // three corners: front, back left, back right; the brim turned up steeply all round
    const corner = (th: number) => Math.max(0, Math.cos(3 * (th - Math.PI / 2))) ** 3;
    out.push(brim('head.tricorn.brim', h.y0 + 0.005 * hh, h.A, h.B, (th) => 1.05 + 0.42 * corner(th), (th) => (0.3 + 0.08 * corner(th)) * hh, (th) => 1.3 - 0.3 * corner(th)));
  } else if (hd === 'bicorne') {
    const h = k.dome('head.bicorne', mat('head'), 0.58, 0.06 * hh + k.hairPad + e, 3, -0.25);
    // worn athwart: tall flaps front and back meeting in points over each ear
    out.push(brim('head.bicorne.brim', h.y0, h.A, h.B, (th) => 1.02 + 0.75 * Math.abs(Math.cos(th)) ** 1.5, (th) => (0.06 + 0.52 * Math.abs(Math.sin(th)) ** 1.2) * hh, () => 1.5));
    // a cockade on the side
    out.push(box('head.bicorne.cockade', mat('head', true), [h.A * 0.2, h.y0 + 0.2 * hh, h.B * 1.05 + 0.02 * hh], [0.05 * hh, 0.05 * hh, 0.012 * hh], hw, 2.4));
  }

  // ───────────────────────────────────────────────────────── eye patch (over the right eye)
  if (id('mask') === 'eyepatch') {
    const ey = d.chinY + d.eyeLine * hh;
    const r = at(d.eyeLine);
    const ex = -0.42 * d.headHW * d.eyeSpacing;
    const xn = Math.min(0.95, Math.abs(ex) / r.a);
    const ez = r.c[2] + r.b * (1 - xn ** r.n) ** (1 / r.n);
    out.push({
      name: 'mask.eyepatch',
      material: mat('mask'),
      capStart: true,
      capEnd: true,
      lod: 'small',
      rings: [0, 1].map((t) => ring([ex, ey, ez + e * 0.5 + t * 0.012 * hh], X, [0, 1, 0], 0.09 * hh * (1 - 0.15 * t), 0.075 * hh * (1 - 0.15 * t), 2.2, hw)),
    });
    // the string: a thin band round the head, slanting up toward the back
    const band: Ring[] = [];
    const ring0 = at(d.eyeLine + 0.08);
    for (let i = 0; i <= 24; i++) {
      const th = (i / 24) * Math.PI * 2;
      const tilt = 0.08 * hh * (1 - Math.sin(th)) * 0.5;
      const P: V3 = [(ring0.a + e) * Math.cos(th), ey + 0.01 * hh + tilt, ring0.c[2] + (ring0.b + e) * Math.sin(th)];
      band.push(ring(P, norm([Math.cos(th), 0, Math.sin(th)]), [0, 1, 0], 0.004 * hh, 0.01 * hh, 2, hw));
    }
    out.push({ name: 'mask.eyepatch.string', material: mat('mask'), capStart: true, capEnd: true, lod: 'small', rings: band });
  }

  // ───────────────────────────────────────────────────────── waistcoat
  if (id('armor') === 'waistcoat') {
    k.torsoShell('armor.waistcoat', mat('armor'), 'lowWaist', -0.4, 'armpit', 0.6, 4.2 * e, { nBoost: 0.5 });
    // a row of buttons down the front
    const k0 = k.tk('waist', 0);
    const k1 = k.tk('chest', 0.5);
    for (let i = 0; i < 5; i++) {
      const f = k.frontZ(lerp(k0, k1, i / 4), 0, 4.6 * e);
      out.push(box(`armor.waistcoat.button.${i}`, mat('armor', true), [f.x, f.y, f.z], [0.012 * d.u, 0.012 * d.u, 0.006 * d.u], k.chestW, 2.4));
    }
  }

  // ───────────────────────────────────────────────────────── parrot (on the left shoulder)
  if (id('back') === 'parrot') {
    const sh = sk.bones[sk.index.LeftUpperArm].world;
    const top = d.shoulderY + 0.035 * d.u + 4 * e;
    const base: V3 = [sh[0] * 0.78, top, -0.01 * d.u];
    const pw = W(['UpperChest', 0.55], ['LeftShoulder', 0.45]);
    const s = 0.11 * d.u; // body length unit
    const R = (p: V3, a: number, b: number, n = 2.2) => ring(p, X, Z, a, b, n, pw);
    // body: an upright egg; head on top, leaning forward
    out.push({ name: 'back.parrot.body', material: mat('back'), capStart: true, capEnd: true, lod: 'small', rings: [R(add(base, [0, 0.02 * s, -0.05 * s]), 0.25 * s, 0.3 * s), R(add(base, [0, 0.45 * s, 0]), 0.42 * s, 0.48 * s), R(add(base, [0, 1.0 * s, 0.08 * s]), 0.36 * s, 0.4 * s), R(add(base, [0, 1.3 * s, 0.12 * s]), 0.2 * s, 0.22 * s)] });
    const hc = add(base, [0, 1.55 * s, 0.18 * s]);
    out.push({ name: 'back.parrot.head', material: mat('back'), capStart: true, capEnd: true, lod: 'small', rings: [R(add(hc, [0, -0.3 * s, 0]), 0.18 * s, 0.2 * s), R(add(hc, [0, -0.05 * s, 0]), 0.3 * s, 0.32 * s), R(add(hc, [0, 0.22 * s, -0.02 * s]), 0.2 * s, 0.22 * s), R(add(hc, [0, 0.32 * s, -0.03 * s]), 0.05 * s, 0.05 * s)] });
    // hooked beak and two dot eyes
    out.push({ name: 'back.parrot.beak', material: mat('back', true), capStart: true, capEnd: true, lod: 'small', rings: [ring(add(hc, [0, 0, 0.26 * s]), X, [0, 1, 0], 0.12 * s, 0.13 * s, 2.2, pw), ring(add(hc, [0, -0.08 * s, 0.42 * s]), X, [0, 1, 0], 0.06 * s, 0.07 * s, 2.2, pw), ring(add(hc, [0, -0.2 * s, 0.46 * s]), X, [0, 1, 0], 0.015 * s, 0.015 * s, 2.2, pw)] });
    for (const side of [1, -1]) out.push(box(`back.parrot.eye.${side}`, 'prop.dark', add(hc, [side * 0.29 * s, 0.05 * s, 0.1 * s]), [0.03 * s, 0.045 * s, 0.045 * s], pw, 2.4));
    // wings folded along the sides, tail hanging down behind the shoulder
    for (const side of [1, -1]) {
      out.push({
        name: `back.parrot.wing.${side}`,
        material: mat('back', true),
        capStart: true,
        capEnd: true,
        lod: 'small',
        rings: [ring(add(base, [side * 0.4 * s, 1.15 * s, 0]), X, Z, 0.08 * s, 0.3 * s, 2.4, pw), ring(add(base, [side * 0.45 * s, 0.5 * s, -0.12 * s]), X, Z, 0.09 * s, 0.32 * s, 2.4, pw), ring(add(base, [side * 0.3 * s, -0.25 * s, -0.35 * s]), X, Z, 0.04 * s, 0.12 * s, 2.4, pw)],
      });
    }
    out.push({
      name: 'back.parrot.tail',
      material: mat('back'),
      capStart: true,
      capEnd: true,
      lod: 'small',
      rings: [ring(add(base, [0, 0.1 * s, -0.25 * s]), X, Z, 0.16 * s, 0.1 * s, 2.4, pw), ring(add(base, [0, -0.8 * s, -0.55 * s]), X, Z, 0.13 * s, 0.05 * s, 2.4, pw), ring(add(base, [0, -1.6 * s, -0.75 * s]), X, Z, 0.05 * s, 0.02 * s, 2.4, pw)],
    });
    // feet gripping the shoulder
    for (const side of [1, -1]) out.push(box(`back.parrot.foot.${side}`, 'prop.dark', add(base, [side * 0.15 * s, -0.03 * s, 0.12 * s]), [0.05 * s, 0.03 * s, 0.12 * s], pw, 2.4));
  }

  // ───────────────────────────────────────────────────────── cutlass (right hand, along the tool socket)
  if (id('prop') === 'cutlass' && c.rc.mesh.exportProps) {
    const f = handToolFrame(sk, -1);
    const hand = sk.bones[sk.index.RightHand].world;
    const origin = add(hand, f.offset);
    const ax = qRotate(f.rot, [0, 0, 1]); // toward the blade tip
    const fing = qRotate(f.rot, [0, 1, 0]); // the edge faces the way the fingers point
    const hwgt = W(['RightHand', 1]);
    const L = 0.62 * d.u;
    const P = (t: number, curve = 0): V3 => add(origin, add(scale(ax, t), scale(fing, curve)));
    const cr = (t: number) => 0.06 * L * (t / L) ** 2;
    // blade: a flat, slightly curved strip (wide along the fingers, thin across)
    const side = norm([ax[1] * fing[2] - ax[2] * fing[1], ax[2] * fing[0] - ax[0] * fing[2], ax[0] * fing[1] - ax[1] * fing[0]]);
    const bl: Ring[] = [0.08, 0.3, 0.55, 0.8, 0.95, 1].map((u) => ring(P(u * L, cr(u * L)), fing, side, (u > 0.94 ? 0.012 : 0.028 - 0.006 * u) * d.u, 0.004 * d.u, 2.6, hwgt));
    out.push({ name: 'prop.cutlass.blade', material: 'prop.metal', capStart: true, capEnd: true, lod: 'small', rings: bl });
    // basket guard and grip
    out.push({ name: 'prop.cutlass.guard', material: 'prop.2', capStart: true, capEnd: true, lod: 'small', rings: [ring(P(0.05 * L), fing, side, 0.05 * d.u, 0.035 * d.u, 2.2, hwgt), ring(P(0.08 * L), fing, side, 0.055 * d.u, 0.04 * d.u, 2.2, hwgt)] });
    out.push({ name: 'prop.cutlass.grip', material: 'prop', capStart: true, capEnd: true, lod: 'small', rings: [ring(P(-0.12 * L), fing, side, 0.014 * d.u, 0.012 * d.u, 2.4, hwgt), ring(P(0.04 * L), fing, side, 0.016 * d.u, 0.013 * d.u, 2.4, hwgt)] });
  }
}
