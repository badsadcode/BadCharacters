/**
 * Costume pieces that aren't any particular era: mummy wraps (a bandaged head with two glowing
 * eyes peering out). Shells of the head, like every other mask.
 */
import { box, slab } from './clothing';
import { wardrobeKit, WardrobeCtx } from './military';

export function buildCostume(c: WardrobeCtx) {
  const k = wardrobeKit(c);
  const { out, d, hh, hw, mat, id, e, at } = k;
  // ── 1890s hats: flat cap, bowler, wide-brimmed slouch hat
  const hd = id('head');
  if (hd === 'flatcap') {
    const h = k.dome('head.flatcap', mat('head'), 0.58, 0.06 * hh + k.hairPad + e, 3, -0.25);
    // the crown pulled forward over a short stiff peak
    out.push(slab('head.flatcap.top', mat('head'), [0, h.y0 + 0.36 * hh, h.B * 0.25], h.A * 1.06, h.B * 0.95, 0.06 * hh, hw, 2.6));
    out.push(slab('head.flatcap.peak', mat('head'), [0, h.y0 + 0.02 * hh, h.B * 0.92], h.A * 0.72, h.B * 0.38, 0.022 * hh, hw, 2.4));
  } else if (hd === 'bowler') {
    const h = k.dome('head.bowler', mat('head'), 0.58, 0.06 * hh + k.hairPad + e, 3, -0.25);
    out.push(slab('head.bowler.brim', mat('head'), [0, h.y0 - 0.005 * hh, 0], h.A * 1.26, h.B * 1.28, 0.025 * hh, hw, 2.4));
    out.push(slab('head.bowler.band', mat('head', true), [0, h.y0 + 0.045 * hh, 0], h.A * 1.005, h.B * 1.005, 0.06 * hh, hw, 3));
  } else if (hd === 'slouch') {
    const h = k.dome('head.slouch', mat('head'), 0.58, 0.06 * hh + k.hairPad + e, 3, -0.25);
    out.push(slab('head.slouch.brim', mat('head'), [0, h.y0 - 0.015 * hh, 0], h.A * 1.75, h.B * 1.7, 0.022 * hh, hw, 2.3));
    out.push(slab('head.slouch.band', mat('head', true), [0, h.y0 + 0.04 * hh, 0], h.A * 1.005, h.B * 1.005, 0.05 * hh, hw, 3));
  }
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
