import { describe, expect, it } from 'vitest';
import { randomRecipe, SLOTS, StyleId } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { qRotate } from '../src/core/math';

const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('gear sockets', () => {
  for (const style of ['realistic', 'chibi', 'blocky', 'stylized', 'brick', 'segments'] as StyleId[]) {
    it(`${style}: every gear socket sits just outside the skin, facing out`, () => {
      // undressed, so the ray meets the skin and not a jacket
      const r = randomRecipe(5, style, 'base', 'human');
      for (const s of SLOTS) r.outfit[s] = { ...r.outfit[s], id: 'none' };
      r.face.ears = false;
      r.face.nose = false;
      const ch = generateCharacter(r);
      const tris: number[][][] = [];
      for (const p of ch.primitives) {
        const P = p.mesh.positions;
        const I = p.mesh.indices;
        for (let i = 0; i < I.length; i += 3) tris.push([0, 1, 2].map((k) => [P[I[i + k] * 3], P[I[i + k] * 3 + 1], P[I[i + k] * 3 + 2]]));
      }
      const gear = ch.skeleton.sockets.filter((s) => (s.rot || s.snap) && !s.name.includes('Hand'));
      expect(gear.length).toBeGreaterThanOrEqual(39);
      for (const s of gear) {
        // from 40 cm out, straight back in along the socket's +Z: the first surface hit
        const n = s.snap ?? qRotate(s.rot!, [0, 0, 1]);
        const o = [s.world[0] + n[0] * 0.4 + 0.0013, s.world[1] + n[1] * 0.4, s.world[2] + n[2] * 0.4];
        const dir = [-n[0], -n[1], -n[2]];
        let tmin = Infinity;
        for (const [a, b, c] of tris) {
          const e1 = sub(b, a);
          const e2 = sub(c, a);
          const pv = cross(dir, e2);
          const det = dot(e1, pv);
          if (Math.abs(det) < 1e-12) continue;
          const tv = sub(o, a);
          const uu = dot(tv, pv) / det;
          if (uu < 0 || uu > 1) continue;
          const qv = cross(tv, e1);
          const vv = dot(dir, qv) / det;
          if (vv < 0 || uu + vv > 1) continue;
          const t = dot(e2, qv) / det;
          if (t > 0 && t < tmin) tmin = t;
        }
        const outside = tmin - 0.4;
        expect(outside, s.name).toBeGreaterThan(-0.005);
        expect(outside, s.name).toBeLessThan(0.045);
      }
    });
  }
});
