import { describe, expect, it } from 'vitest';
import { buildRawParts, generateCharacter } from '../src/core/character';
import { randomRecipe, type CharacterRecipe, type SlotId } from '../src/core/recipe';
import { buildSkeleton } from '../src/core/skeleton';
import { applyFits, partOfSlot } from '../src/core/fit';

const centre = (rings: { c: number[] }[]) => [0, 1, 2].map((k) => rings.reduce((s, r) => s + r.c[k], 0) / rings.length);
const withFit = (rc: CharacterRecipe, slot: SlotId, fit: object): CharacterRecipe => ({ ...rc, outfit: { ...rc.outfit, [slot]: { ...rc.outfit[slot], fit } } });

describe('garment fit', () => {
  const rc = randomRecipe(3, 'realistic', 'ww2', 'human');
  rc.outfit.head = { ...rc.outfit.head, id: 'sidecap' };
  rc.outfit.feet = { ...rc.outfit.feet, id: 'boots' };
  const sk = buildSkeleton(rc);
  const base = buildRawParts(rc, sk);

  it('no fit (or a fit at its defaults) changes nothing', () => {
    expect(applyFits(rc, sk, base)).toBe(base);
    const zero = withFit(rc, 'head', { x: 0, size: 100, turn: 0 });
    expect(buildRawParts(zero, sk)).toEqual(base);
  });

  it('moves only the parts of its slot, by exactly the move', () => {
    const moved = buildRawParts(withFit(rc, 'head', { y: 3, z: -1 }), sk);
    expect(moved.length).toBe(base.length);
    moved.forEach((p, i) => {
      if (partOfSlot(base[i], 'head')) {
        const a = centre(base[i].rings);
        const b = centre(p.rings);
        expect(b[1] - a[1]).toBeCloseTo(0.03, 5);
        expect(b[2] - a[2]).toBeCloseTo(-0.01, 5);
        expect(p.spec).toBeUndefined();
      } else expect(p).toEqual(base[i]);
    });
  });

  it('pairs mirror: Move X takes both boots outward, Width widens each about its own centre', () => {
    const moved = buildRawParts(withFit(rc, 'feet', { x: 2, width: 120 }), sk);
    const feet = moved.map((p, i) => [base[i], p] as const).filter(([b]) => partOfSlot(b, 'feet'));
    expect(feet.length).toBeGreaterThan(1);
    for (const [b, p] of feet) {
      const cb = centre(b.rings);
      const cp = centre(p.rings);
      expect(Math.abs(cp[0]) - Math.abs(cb[0])).toBeCloseTo(0.02, 4);
      expect(p.rings[0].a).toBeCloseTo(b.rings[0].a * 1.2, 4);
    }
  });

  it('a fitted character still builds, skins and exports', () => {
    const ch = generateCharacter(withFit(withFit(rc, 'head', { size: 110, tilt: -8, y: 1 }), 'top', { width: 105, depth: 108 }));
    expect(ch.stats.triangles).toBeGreaterThan(1000);
  });
});
