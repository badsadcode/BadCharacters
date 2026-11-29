import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { randomRecipe } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { buildGltf, exportGlb } from '../src/export/gltf';

const require = createRequire(import.meta.url);
const validator = require('gltf-validator');

describe('separate clothes', () => {
  it('one skinned mesh per clothing slot, a whole body underneath, a valid file', async () => {
    const rc = randomRecipe(8, 'realistic', 'soldier', 'human');
    rc.mesh = { ...rc.mesh, morphs: true };
    const plain = generateCharacter(rc);
    const split = generateCharacter({ ...rc, mesh: { ...rc.mesh, splitGarments: true } });
    // nothing culled: the body is whole, so more triangles than the normal (culled) export
    expect(split.stats.triangles).toBeGreaterThan(plain.stats.triangles);
    const { json } = buildGltf(split);
    const nodes = json.nodes.filter((n: any) => n.skin === 0);
    const names = nodes.map((n: any) => n.extras?.badcharacters?.garment);
    expect(names[0]).toBe('body');
    for (const slot of ['top', 'bottom', 'feet']) expect(names, slot).toContain(slot);
    // every mesh keeps the same morph targets, all nodes share the one skin
    for (const n of nodes) expect(json.meshes[n.mesh].primitives.every((p: any) => p.targets?.length === plain.morphs.length)).toBe(true);
    const report = await validator.validateBytes(exportGlb(split));
    expect(report.issues.numErrors, JSON.stringify(report.issues.messages.slice(0, 3))).toBe(0);
  });
  it('off by default: one mesh, exactly as before', () => {
    const rc = randomRecipe(8, 'realistic', 'soldier', 'human');
    const { json } = buildGltf(generateCharacter(rc));
    expect(json.nodes.filter((n: any) => n.skin === 0).length).toBe(1);
  });
});
