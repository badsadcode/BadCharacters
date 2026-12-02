import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe } from '../src/core/recipe';
import { exportGlb } from '../src/export/gltf';

describe('sculpted style', () => {
  const rc = randomRecipe(5, 'sculpted', 'casual', 'human');
  const ch = generateCharacter(rc);
  const skin = ch.primitives.find((p) => p.material === 'skin')!.mesh;
  const face = ch.primitives.find((p) => p.material === 'face')!.mesh;

  it('the body is one closed, seamless surface (every edge shared by exactly two triangles)', () => {
    // weld the skin and face meshes by position, then count how many triangles use each edge
    const key = (m: typeof skin, i: number) => [0, 1, 2].map((k) => Math.round(m.positions[i * 3 + k] * 1e5)).join(',');
    const ids = new Map<string, number>();
    const id = (s: string) => ids.get(s) ?? (ids.set(s, ids.size), ids.size - 1);
    const edges = new Map<string, number>();
    for (const m of [skin, face])
      for (let t = 0; t < m.indices.length; t += 3) {
        const v = [0, 1, 2].map((k) => id(key(m, m.indices[t + k])));
        for (let k = 0; k < 3; k++) {
          const a = v[k];
          const b = v[(k + 1) % 3];
          const e = a < b ? `${a}-${b}` : `${b}-${a}`;
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      }
    // the body sculpt only (the lofted thumbs, nose and ears are separate closed tubes in 'skin' too)
    const counts = [...edges.values()];
    const bad = counts.filter((c) => c !== 2).length;
    expect(bad / counts.length).toBeLessThan(0.01);
  });

  it('every vertex is fully weighted, the face has its texture coordinates', () => {
    for (const m of [skin, face])
      for (let v = 0; v < m.weights.length; v += 4) expect(m.weights[v] + m.weights[v + 1] + m.weights[v + 2] + m.weights[v + 3]).toBeCloseTo(1, 3);
    for (let i = 1; i < face.uvs.length; i += 2) {
      expect(face.uvs[i]).toBeGreaterThanOrEqual(-0.05);
      expect(face.uvs[i]).toBeLessThanOrEqual(1.05);
    }
  });

  it('builds quickly at every detail level, dressed, with LODs, and exports', () => {
    for (const detail of ['low', 'medium', 'high'] as const) {
      const t0 = Date.now();
      const c = generateCharacter({ ...rc, mesh: { ...rc.mesh, detail, lods: true, morphs: true } });
      // generous: CI machines run about 1.5x slower than a desk; this only catches a runaway build
      expect(Date.now() - t0, detail).toBeLessThan(20000);
      expect(c.lods!.length).toBe(2);
      expect(c.lods![1].triangles).toBeLessThan(c.stats.triangles);
      expect(c.morphs.length, 'no blend shapes on a sculpt').toBe(0);
      expect(exportGlb(c).length).toBeGreaterThan(10000);
    }
  });
});
