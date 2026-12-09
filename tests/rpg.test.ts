import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe, type StyleId } from '../src/core/recipe';
import { worldPose, type Clip } from '../src/core/anim';
import { clipCategory } from '../src/core/categories';

export const RPG = [
  'RpgTalk', 'RpgTalkAnimated', 'RpgArgue', 'RpgListen', 'RpgNodYes', 'RpgShakeNo', 'RpgBow', 'RpgThink', 'RpgLaugh', 'RpgThreaten',
  'RpgSwordReady', 'RpgSwordSlash', 'RpgSwordBackslash', 'RpgSwordOverhead', 'RpgSwordThrust', 'RpgShieldBlock', 'RpgShieldBash', 'RpgSwordCombo',
  'RpgGreatswordReady', 'RpgGreatswordOverhead', 'RpgGreatswordSweep', 'RpgGreatswordRising',
  'RpgCastBolt', 'RpgCastArea', 'RpgChannel', 'RpgHeal', 'RpgDodgeBack', 'RpgDodgeLeft', 'RpgDodgeRight',
];
const LOOPS = ['RpgTalk', 'RpgTalkAnimated', 'RpgArgue', 'RpgListen', 'RpgThink', 'RpgSwordReady', 'RpgGreatswordReady', 'RpgChannel'];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the RPG set', () => {
  for (const style of ['realistic', 'blocky'] as StyleId[])
    it(`${style}: every clip is there, in RPG, finite, and keeps its feet on (never in) the floor`, () => {
      const ch = generateCharacter(randomRecipe(5, style, 'casual', 'human'));
      const sk = ch.skeleton;
      const rest = worldPose(sk, { rot: {}, hips: [0, 0, 0] });
      const feet = ['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map((b) => sk.index[b]);
      const restLow = Math.min(...feet.map((i) => rest.pos[i][1]));
      for (const n of RPG) {
        const c = ch.clips.find((x) => x.name === n) as Clip;
        expect(c, n).toBeTruthy();
        expect(clipCategory(n), n).toBe('rpg');
        for (let i = 0; i <= 48; i++) {
          const w = worldPose(sk, c.sample((i / 48) * c.duration));
          expect(w.pos.every((p) => p.every(Number.isFinite)), `${n} finite`).toBe(true);
          expect(Math.min(...feet.map((k) => w.pos[k][1])) - restLow, `${n} at ${i}/48`).toBeGreaterThan(-0.01);
        }
      }
    });

  const ch = generateCharacter(randomRecipe(5, 'realistic', 'casual', 'human'));
  const sk = ch.skeleton;
  const clip = (n: string) => ch.clips.find((c) => c.name === n)!;
  const at = (n: string, t: number, b: string) => worldPose(sk, clip(n).sample(t)).pos[sk.index[b]];

  it('the loops join up, and the one-shot clips end where they started (or where they say they travel)', () => {
    for (const n of RPG) {
      const c = clip(n);
      expect(c.loop, n).toBe(LOOPS.includes(n));
      const a = worldPose(sk, c.sample(0));
      const b = worldPose(sk, c.sample(c.duration));
      const tr = c.travel ?? [0, 0, 0];
      for (let i = 0; i < a.pos.length; i++) {
        if (sk.bones[i].name === 'Root') continue; // the root stays put; the hips carry the travel
        const moved = [b.pos[i][0] - tr[0], b.pos[i][1] - tr[1], b.pos[i][2] - tr[2]];
        expect(dist(a.pos[i], moved), `${n} ${sk.bones[i].name}`).toBeLessThan(0.02);
      }
    }
  });

  it('strikes reach out: the thrust and the bash drive forward, the cuts sweep the hand across', () => {
    const fwd = (n: string, b: string, t: number) => at(n, t, b)[2] - at(n, 0, b)[2];
    expect(fwd('RpgSwordThrust', 'RightHand', 0.5), 'thrust').toBeGreaterThan(0.35);
    expect(fwd('RpgShieldBash', 'LeftHand', 0.5), 'bash').toBeGreaterThan(0.3);
    const across = (n: string, t0: number, t1: number) => Math.abs(at(n, t1, 'RightHand')[0] - at(n, t0, 'RightHand')[0]);
    expect(across('RpgSwordSlash', 0.25, 0.68), 'slash').toBeGreaterThan(0.25);
    expect(across('RpgSwordBackslash', 0.25, 0.7), 'backslash').toBeGreaterThan(0.25);
    // the overhead goes up above the head before it comes down
    expect(at('RpgSwordOverhead', 0.35, 'RightHand')[1], 'overhead wind-up').toBeGreaterThan(at('RpgSwordOverhead', 0, 'Head')[1] - 0.1);
  });

  it('both hands stay on the greatsword\'s grip', () => {
    for (const n of RPG.filter((x) => x.startsWith('RpgGreatsword'))) {
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * clip(n).duration;
        // a greatsword's grip is 25–30 cm long: both wrists stay within it
        expect(dist(at(n, t, 'RightHand'), at(n, t, 'LeftHand')), `${n} at ${i}`).toBeLessThan(0.26);
      }
    }
  });

  it('dodges cover ground and land ready', () => {
    expect(clip('RpgDodgeBack').travel![2]).toBeLessThan(-0.4);
    expect(clip('RpgDodgeLeft').travel![0]).toBeGreaterThan(0.4);
    expect(clip('RpgDodgeRight').travel![0]).toBeCloseTo(-clip('RpgDodgeLeft').travel![0], 5);
  });
});
