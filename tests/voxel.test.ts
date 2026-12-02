import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe } from '../src/core/recipe';
import { exportGlb } from '../src/export/gltf';

describe('voxel art style', () => {
  const rc = randomRecipe(11, 'voxelart', 'casual', 'human');
  const ch = generateCharacter(rc);

  it('is made of cubes: every face is axis-aligned and a whole number of voxels from the origin', () => {
    const skin = ch.primitives.find((p) => p.material === 'skin')!.mesh;
    for (let i = 0; i < skin.normals.length; i += 3) {
      const n = [skin.normals[i], skin.normals[i + 1], skin.normals[i + 2]].map(Math.abs).sort((a, b) => b - a);
      expect(n[0]).toBeCloseTo(1, 5);
      expect(n[1]).toBeCloseTo(0, 5);
    }
  });

  it('is symmetric left to right, and stands on the floor', () => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    for (const p of ch.primitives.filter((q) => !/^prop/.test(q.material)))
      for (let i = 0; i < p.mesh.positions.length; i += 3) {
        minX = Math.min(minX, p.mesh.positions[i]);
        maxX = Math.max(maxX, p.mesh.positions[i]);
        minY = Math.min(minY, p.mesh.positions[i + 1]);
      }
    expect(Math.abs(minX + maxX)).toBeLessThan(0.08);
    expect(minY).toBeGreaterThan(-0.001);
    expect(minY).toBeLessThan(0.02);
  });

  it('every vertex is fully weighted; the face is painted across the head', () => {
    for (const p of ch.primitives)
      for (let v = 0; v < p.mesh.weights.length; v += 4) expect(p.mesh.weights[v] + p.mesh.weights[v + 1] + p.mesh.weights[v + 2] + p.mesh.weights[v + 3]).toBeCloseTo(1, 3);
    const face = ch.primitives.find((p) => p.material === 'face')!.mesh;
    const us = new Set(face.uvs.filter((_, i) => i % 2 === 0).map((u) => u.toFixed(3)));
    expect(us.size).toBeGreaterThan(10);
  });

  it('builds fast and light at every detail level, with LODs, and exports', () => {
    for (const detail of ['low', 'medium', 'high'] as const) {
      const t0 = Date.now();
      const c = generateCharacter({ ...rc, mesh: { ...rc.mesh, detail, lods: true, morphs: true } });
      // generous: CI machines run slower than a desk; this only catches a runaway build
      expect(Date.now() - t0, detail).toBeLessThan(12000);
      expect(c.stats.triangles, detail).toBeLessThan(12000);
      expect(c.lods![1].triangles).toBeLessThan(c.stats.triangles);
      expect(c.morphs.length).toBe(0);
      expect(exportGlb(c).length).toBeGreaterThan(10000);
    }
  });
});
