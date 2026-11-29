import { describe, expect, it } from 'vitest';
import { randomRecipe, StyleId } from '../src/core/recipe';
import { generateCharacter } from '../src/core/character';
import { worldPose } from '../src/core/anim';
import { autoSpread } from '../src/core/spread';
import { SPREAD } from '../src/core/races';

describe('arm and leg spread', () => {
  for (const style of ['realistic', 'blocky', 'stylized'] as StyleId[]) {
    it(`${style}: auto-fit takes hanging elbows out of a heavy body, and leaves held things alone`, () => {
      const rc = randomRecipe(3, style, 'casual', 'human');
      rc.body.fat = 1;
      rc.body.muscle = 0.6;
      const ch0 = generateCharacter(rc);
      const sk = ch0.skeleton;
      const d = sk.dims;
      const a = autoSpread(sk, ch0.clips);
      expect(a.arms).toBeGreaterThan(0);
      const ch1 = generateCharacter({ ...rc, body: { ...rc.body, shape: { ...rc.body.shape, armSpread: Math.min(1, a.arms / SPREAD.arms), legSpread: Math.min(1, a.legs / SPREAD.legs) } } });
      const clearance = (ch: typeof ch0, clip: string) => {
        const c = ch.clips.find((x) => x.name === clip)!;
        let mn = Infinity;
        for (let i = 0; i < 12; i++) {
          const wp = worldPose(sk, c.sample((i / 12) * c.duration));
          for (const S of ['Left', 'Right']) mn = Math.min(mn, Math.abs(wp.pos[sk.index[`${S}LowerArm`]][0]) - d.elbowR - (d.waistHW + d.belly * 0.55));
        }
        return mn;
      };
      const before = clearance(ch0, 'Idle');
      expect(before).toBeLessThan(0);
      // clear of the body, or (short arms on a very wide body, capped at 30°) at least 3/4 of the way
      expect(clearance(ch1, 'Idle')).toBeGreaterThan(Math.min(-0.002, before * 0.25));
      expect(clearance(ch1, 'Walk')).toBeGreaterThan(clearance(ch0, 'Walk') + 0.02);
      // clips with the hands or feet placed on something are untouched
      for (const name of ['AxeChop', 'SitIdle', 'DriveCar', 'OpenDoor']) {
        const c0 = ch0.clips.find((c) => c.name === name)!;
        const c1 = ch1.clips.find((c) => c.name === name)!;
        expect(JSON.stringify(c1.sample(c1.duration * 0.4)), name).toBe(JSON.stringify(c0.sample(c0.duration * 0.4)));
      }
    });
  }
  it('at 0 nothing changes', () => {
    const rc = randomRecipe(5, 'realistic', 'casual', 'human');
    const a = generateCharacter(rc);
    const b = generateCharacter({ ...rc, body: { ...rc.body, shape: { ...rc.body.shape, armSpread: 0, legSpread: 0 } } });
    for (const n of ['Idle', 'Walk', 'Run']) {
      const ca = a.clips.find((c) => c.name === n)!;
      const cb = b.clips.find((c) => c.name === n)!;
      expect(JSON.stringify(cb.sample(0.3))).toBe(JSON.stringify(ca.sample(0.3)));
    }
  });
  it('a slim body needs little or no spread', () => {
    const rc = randomRecipe(5, 'realistic', 'athlete', 'human');
    rc.body.fat = 0;
    const ch = generateCharacter(rc);
    expect(autoSpread(ch.skeleton, ch.clips).arms).toBeLessThan(4);
  });
});
