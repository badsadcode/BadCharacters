/**
 * Costume pieces that aren't any particular era: mummy wraps (a bandaged head with two glowing
 * eyes peering out). Shells of the head, like every other mask.
 */
import { box } from './clothing';
import { wardrobeKit, WardrobeCtx } from './military';

export function buildCostume(c: WardrobeCtx) {
  const k = wardrobeKit(c);
  const { out, d, hh, hw, mat, id, e, at } = k;
  if (id('mask') === 'wraps') {
    k.headShell('mask.wraps', mat('mask'), 0, 1, 1.6 * e);
    // glowing eyes in a dark gap between two wraps
    const ey = d.chinY + d.eyeLine * hh;
    const r = at(d.eyeLine);
    const gap = 0.42 * d.headHW * d.eyeSpacing;
    const front = (x: number) => {
      const xn = Math.min(0.95, Math.abs(x) / r.a);
      return r.c[2] + r.b * (1 - xn ** r.n) ** (1 / r.n) + 1.7 * e;
    };
    out.push(box('mask.wraps.slit', 'prop.dark', [0, ey, front(0)], [r.a * 0.62, 0.035 * hh, 0.006 * hh], hw, 2.6));
    for (const s of [1, -1]) out.push(box(`mask.wraps.eye.${s}`, 'eyeglow', [s * gap, ey, front(gap) + 0.004 * hh], [0.035 * hh, 0.02 * hh, 0.006 * hh], hw, 2.4));
  }
}
