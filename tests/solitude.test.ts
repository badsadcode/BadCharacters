import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { worldPose } from '../src/core/anim';
import { generateCreature } from '../src/creatures/generate';
import { randomCreature } from '../src/creatures/species';
import { modelLength, solitudeProfile } from '../src/creatures/solitude';
import { exportGlb } from '../src/export/gltf';
import { randomRecipe } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';

const require = createRequire(import.meta.url);
const validator = require('gltf-validator');

describe('the Gloam (Solitude)', () => {
  const rc = { ...randomCreature('gloam', 3), length: 24 };
  const g = generateCreature(rc);
  const names = g.skeleton.bones.map((b) => b.name);

  it('is about 24 m long, with the bones Gloam.cs expects', () => {
    expect(modelLength(g)).toBeGreaterThan(22);
    expect(modelLength(g)).toBeLessThan(27);
    for (let i = 0; i < 14; i++) expect(names, `Seg${i}`).toContain(`Seg${i}`);
    // a chain head → tail
    for (let i = 1; i < 14; i++) expect(g.skeleton.bones[g.skeleton.index[`Seg${i}`]].parent).toBe(g.skeleton.index[`Seg${i - 1}`]);
    // paddles on every segment but the head and tail tip, both sides, each on its own segment
    for (let i = 1; i < 13; i++)
      for (const s of ['L', 'R']) {
        const b = g.skeleton.bones[g.skeleton.index[`Paddle${i}_${s}`]];
        expect(b, `Paddle${i}_${s}`).toBeTruthy();
        expect(b.parent).toBe(g.skeleton.index[`Seg${i}`]);
      }
    for (const n of ['Jaw', 'Feeler_L_0', 'Feeler_L_1', 'Feeler_R_0', 'Feeler_R_1']) expect(names).toContain(n);
  });
  it('has six glowing eyes, plates and a pale belly; exports a valid file with Swim / Bite', async () => {
    expect(g.materials.eye.emissive).toBeTruthy();
    expect(g.build.parts.filter((p) => p.name.startsWith('eye.')).length).toBe(6);
    expect(g.build.parts.filter((p) => p.name.startsWith('plate.')).length).toBe(13);
    expect(g.clips.map((c) => c.name)).toEqual(expect.arrayContaining(['Swim', 'SwimFast', 'Idle', 'Bite']));
    const report = await validator.validateBytes(exportGlb(g));
    expect(report.issues.numErrors).toBe(0);
  });
  it('rows its paddles in a wave and stays in one piece while swimming', () => {
    const swim = g.clips.find((c) => c.name === 'Swim')!;
    const sk = g.skeleton;
    const tip = (t: number) => worldPose(sk, swim.sample(t)).pos;
    const a = tip(0);
    const b = tip(swim.duration / 4);
    // paddles move; the segments stay about one spacing apart
    expect(a.some((p, i) => sk.bones[i].name.startsWith('Paddle') && Math.hypot(p[0] - b[i][0], p[1] - b[i][1], p[2] - b[i][2]) > 0)).toBe(true);
    for (let i = 1; i < 14; i++) {
      const p = a[sk.index[`Seg${i}`]];
      const q = a[sk.index[`Seg${i - 1}`]];
      expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeLessThan(3.5);
    }
  });
  it('writes a Solitude hand-off note naming the bones', () => {
    const note = solitudeProfile(g, 'Gloam.glb');
    expect(note).toMatch(/Seg0/);
    expect(note).toMatch(/Paddle\{i\}_L/);
    expect(note).toMatch(/Gloam\.cs/);
  });
});

describe('dead crew', () => {
  const ch = generateCharacter(randomRecipe(5, 'realistic', 'scifi', 'human'));
  const sk = ch.skeleton;
  for (const n of ['CorpseFaceDown', 'CorpseOnBack', 'CorpseOnSide', 'CorpseSlumpedWall', 'CorpseSlumpedDesk', 'CorpseCurled']) {
    it(`${n}: lies or sits on the floor, nothing underground`, () => {
      const c = ch.clips.find((x) => x.name === n)!;
      const wp = worldPose(sk, c.sample(0));
      const ys = wp.pos.map((p) => p[1]);
      expect(Math.min(...ys), n).toBeGreaterThan(-0.06 * sk.dims.H);
      // nobody's standing: the head is well below standing height
      expect(wp.pos[sk.index.Head][1], n).toBeLessThan(0.75 * sk.dims.H);
    });
  }
  it('the wall slump leans on the wall behind it', () => {
    const c = ch.clips.find((x) => x.name === 'CorpseSlumpedWall')!;
    const wp = worldPose(sk, c.sample(0));
    const wall = -(c.info!.wallBehind as number);
    expect(wp.pos[sk.index.UpperChest][2]).toBeGreaterThan(wall);
    expect(wp.pos[sk.index.UpperChest][2]).toBeLessThan(wall + 0.25 * sk.dims.H);
  });
});
