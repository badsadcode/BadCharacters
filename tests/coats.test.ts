import { describe, expect, it } from 'vitest';
import { buildRawParts, generateCharacter } from '../src/core/character';
import { randomRecipe, type CharacterRecipe, type StyleId } from '../src/core/recipe';
import { buildSkeleton } from '../src/core/skeleton';
import { exportGlb } from '../src/export/gltf';
import { ringPoint, sampleRing } from '../src/core/loft';
import type { Part, Ring } from '../src/core/loft';

/** the coats and robe that hang in two tails (one per leg) instead of one stiff tube */
const SPLIT = ['trench', 'duster', 'greatcoat', 'robesplit'];
const STYLES: StyleId[] = ['realistic', 'blocky', 'chibi', 'boxy', 'ps1', 'stylized'];

const dressed = (style: StyleId, top: string, seed: number): CharacterRecipe => {
  const r = randomRecipe(seed, style, 'casual', 'human');
  r.outfit.top = { ...r.outfit.top, id: top };
  r.outfit.bottom = { ...r.outfit.bottom, id: 'pants' };
  return r;
};

/** is point (x, z) inside ring r's cross-section (a superellipse in its own p/q axes, which here are X/Z)? */
function inside(r: Ring, x: number, z: number, slack: number): boolean {
  const dx = Math.abs(x - r.c[0]) / (r.a + slack);
  const dz = Math.abs(z - r.c[2]) / (r.b + slack);
  return dx ** r.n + dz ** r.n <= 1;
}

describe('coats with split tails', () => {
  for (const top of SPLIT)
    it(`${top}: builds and exports in every style`, () => {
      for (const [i, style] of STYLES.entries()) {
        const ch = generateCharacter(dressed(style, top, 70 + i));
        expect(ch.primitives.length).toBeGreaterThan(0);
        expect(exportGlb(ch).length).toBeGreaterThan(10000);
      }
    });

  for (const top of SPLIT)
    it(`${top}: the legs (and trousers) are inside the tails wherever the tails hang`, () => {
      for (const [i, style] of STYLES.entries()) {
        const rc = dressed(style, top, 70 + i);
        const sk = buildSkeleton(rc);
        const parts = buildRawParts(rc, sk);
        const tails = parts.filter((p) => p.name.startsWith('top.tail.'));
        expect(tails.length, `${style} ${top}`).toBe(2);
        const yTop = Math.min(...tails.map((t) => t.rings[0].c[1]));
        const yHem = Math.max(...tails.map((t) => t.rings[t.rings.length - 2].c[1]));
        // the tails' ring at height y (their rings run straight down)
        const tailAt = (t: Part, y: number): Ring | undefined => {
          const rs = t.rings.slice(0, -1);
          for (let k = 0; k < rs.length - 1; k++)
            if (y <= rs[k].c[1] && y >= rs[k + 1].c[1]) return sampleRing(rs, k + (rs[k].c[1] - y) / Math.max(1e-9, rs[k].c[1] - rs[k + 1].c[1]));
          return undefined;
        };
        const legs = parts.filter((p) => /^(leg\.[LR]|bottom\.leg\.[LR])$/.test(p.name));
        let checked = 0;
        for (const leg of legs)
          for (const r of leg.rings) {
            if (r.c[1] > yTop - 0.02 || r.c[1] < yHem + 0.02) continue;
            for (let k = 0; k < 12; k++) {
              const [px, pz] = ringPoint(r, (k / 12) * Math.PI * 2);
              const P = [r.c[0] + r.p[0] * px + r.q[0] * pz, r.c[1] + r.p[1] * px + r.q[1] * pz, r.c[2] + r.p[2] * px + r.q[2] * pz];
              const ok = tails.some((t) => {
                const tr = tailAt(t, P[1]);
                return tr && inside(tr, P[0], P[2], 0.002 * sk.dims.H);
              });
              expect(ok, `${style} ${top}: ${leg.name} at y=${P[1].toFixed(2)}`).toBe(true);
              checked++;
            }
          }
        expect(checked, `${style} ${top}`).toBeGreaterThan(0);
      }
    });

  it('the old long coat, robe and the rest are still there, unchanged in name', () => {
    for (const id of ['coat', 'robe', 'tunic']) {
      const rc = dressed('realistic', id, 80);
      const parts = buildRawParts(rc, buildSkeleton(rc));
      expect(parts.some((p) => p.name === 'top.skirt'), id).toBe(true);
    }
  });
});
