import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe, type StyleId } from '../src/core/recipe';
import { worldPose, type Clip } from '../src/core/anim';

const FIGHT = ['FightStance', 'FightJab', 'FightCross', 'FightHook', 'FightUppercut', 'FightFrontKick', 'FightRoundhouse'];

describe('the fighting-game set', () => {
  for (const style of ['realistic', 'chibi', 'blocky'] as StyleId[])
    it(`${style}: every clip starts and ends in the stance (so they chain), feet never in the floor`, () => {
      const ch = generateCharacter(randomRecipe(9, style, 'athlete', 'human'));
      const sk = ch.skeleton;
      const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
      const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map((b) => sk.index[b]);
      const restLow = Math.min(...feet.map((i) => rest.pos[i][1]));
      const stance = worldPose(sk, ch.clips.find((c) => c.name === 'FightStance')!.sample(0));
      for (const n of FIGHT) {
        const c = ch.clips.find((x) => x.name === n) as Clip;
        expect(c, n).toBeTruthy();
        for (const t of [0, c.duration]) {
          const w = worldPose(sk, c.sample(t));
          for (let i = 0; i < w.pos.length; i++) {
            const d = Math.hypot(w.pos[i][0] - stance.pos[i][0], w.pos[i][1] - stance.pos[i][1], w.pos[i][2] - stance.pos[i][2]);
            expect(d, `${n} t=${t} ${sk.bones[i].name}`).toBeLessThan(0.006);
          }
        }
        for (let i = 0; i <= 60; i++) {
          const w = worldPose(sk, c.sample((i / 60) * c.duration));
          expect(Math.min(...feet.map((k) => w.pos[k][1])) - restLow, `${n} at ${i}/60`).toBeGreaterThan(-0.01);
        }
      }
    });

  const ch = generateCharacter(randomRecipe(9, 'realistic', 'athlete', 'human'));
  const sk = ch.skeleton;
  const clip = (n: string) => ch.clips.find((c) => c.name === n)!;
  const at = (n: string, t: number, b: string) => worldPose(sk, clip(n).sample(t)).pos[sk.index[b]];
  const peak = (n: string, b: string, f: (p: number[]) => number) => {
    let best = -Infinity;
    for (let i = 0; i <= 80; i++) best = Math.max(best, f(at(n, (i / 80) * clip(n).duration, b)));
    return best;
  };

  it('straight punches shoot the fist well out in front, at head height, with the arm nearly straight', () => {
    const reach = sk.dims.upperArmLen + sk.dims.foreArmLen;
    for (const [n, side] of [['FightJab', 'Left'], ['FightCross', 'Right']] as const) {
      const guardZ = at(n, 0, `${side}Hand`)[2];
      expect(peak(n, `${side}Hand`, (p) => p[2]) - guardZ, n).toBeGreaterThan(0.6 * reach);
      // at the moment of the hit (furthest forward), the arm is long and the fist near jaw height
      let tHit = 0;
      let z = -Infinity;
      for (let i = 0; i <= 80; i++) {
        const t = (i / 80) * clip(n).duration;
        const p = at(n, t, `${side}Hand`);
        if (p[2] > z) [z, tHit] = [p[2], t];
      }
      const w = worldPose(sk, clip(n).sample(tHit));
      const sh = w.pos[sk.index[`${side}UpperArm`]];
      const wr = w.pos[sk.index[`${side}Hand`]];
      expect(Math.hypot(wr[0] - sh[0], wr[1] - sh[1], wr[2] - sh[2]), n).toBeGreaterThan(0.88 * reach);
      expect(Math.abs(wr[1] - 0.885 * sk.dims.chinY), n).toBeLessThan(0.15);
    }
  });

  it('kicks get the foot up: a front kick to the belly, a roundhouse to the ribs', () => {
    const L = sk.dims.hipY;
    expect(peak('FightFrontKick', 'RightFoot', (p) => p[1]), 'front kick').toBeGreaterThan(0.85 * L);
    expect(peak('FightFrontKick', 'RightFoot', (p) => p[2]), 'front kick reach').toBeGreaterThan(0.6 * L);
    expect(peak('FightRoundhouse', 'RightFoot', (p) => p[1]), 'roundhouse').toBeGreaterThan(1.0 * L);
  });

  it('the standing foot turns on its ball without sliding', () => {
    for (const [n, t0, t1] of [['FightRoundhouse', 0.3, 0.7], ['FightFrontKick', 0.2, 0.6], ['FightCross', 0.05, 0.5]] as const) {
      const side = n === 'FightCross' ? 'Right' : 'Left';
      const a = at(n, t0, `${side}Toes`);
      for (let t = t0; t <= t1; t += 0.05) {
        const p = at(n, t, `${side}Toes`);
        expect(Math.hypot(p[0] - a[0], p[2] - a[2]), `${n} ${side} at ${t.toFixed(2)}`).toBeLessThan(0.01);
      }
    }
  });

  it('the stance loops', () => {
    const c = clip('FightStance');
    expect(c.loop).toBe(true);
    const a = worldPose(sk, c.sample(0));
    const b = worldPose(sk, c.sample(c.duration));
    for (let i = 0; i < a.pos.length; i++) expect(Math.hypot(a.pos[i][0] - b.pos[i][0], a.pos[i][1] - b.pos[i][1], a.pos[i][2] - b.pos[i][2])).toBeLessThan(0.004);
  });
});
