import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe, type CharacterRecipe } from '../src/core/recipe';
import { torsoProfile, armSink } from '../src/core/torso';
import { worldPose } from '../src/core/anim';
import { TWIST_CLIPS } from '../src/core/twist';

/** the tool and fighting clips that get arm room */
const GROUP = /^(Punch(Left|Right)|Kick|Sword|Staff|AxeChop|ShovelDig|Saw$|Hammer|Weld|Fish)/;
/** these should come out completely clear */
const CLEAR = /^(Punch(Left|Right)|Kick|Sword|Hammer)/;

const bodies: [string, CharacterRecipe][] = [
  ['realistic', randomRecipe(5, 'realistic', 'casual', 'human')],
  ['fat', (() => { const r = randomRecipe(5, 'realistic', 'casual', 'human'); r.body.fat = 1; r.body.muscle = 0.6; return r; })()],
  ['blocky, arms out', (() => { const r = randomRecipe(7, 'blocky', 'casual', 'human'); r.body.fat = 0.39; r.body.muscle = 0.53; r.body.shape = { ...r.body.shape, shoulderJoints: 1, armLength: 1, armThickness: -1, forearms: 1 }; return r; })()],
  ['boxy', randomRecipe(11, 'boxy', 'casual', 'human')],
];

describe('arm room (tool and fighting clips keep the arms out of the body)', () => {
  for (const [label, rc] of bodies) {
    const on = generateCharacter(rc);
    const off = generateCharacter({ ...rc, mesh: { ...rc.mesh, armRoom: false } });
    const sk = on.skeleton;
    const prof = torsoProfile(sk, on.primitives.map((p) => p.mesh));
    const deepest = (c: (typeof on.clips)[number]) => {
      let m = 0;
      const K = Math.max(1, Math.round(c.duration * 30));
      for (let i = 0; i <= K; i++) {
        const p = c.sample((i / K) * c.duration);
        m = Math.max(m, armSink(sk, prof, p, 1), armSink(sk, prof, p, -1));
      }
      return m;
    };
    const group = on.clips.filter((c) => GROUP.test(c.name));
    it(`${label}: the arms sink far less into the body`, () => {
      let before = 0;
      let after = 0;
      for (const c of group) {
        before += deepest(off.clips.find((x) => x.name === c.name)!);
        after += deepest(c);
      }
      expect(after, `${(before * 100).toFixed(0)} → ${(after * 100).toFixed(0)} cm`).toBeLessThan(before * 0.45);
    });
    it(`${label}: punches, kicks, swords and hammering come out clear`, () => {
      for (const c of group.filter((c) => CLEAR.test(c.name))) expect(deepest(c), c.name).toBeLessThan(0.02 * sk.dims.H);
    });
    it(`${label}: elbows move no faster than they did before`, () => {
      const jump = (c: (typeof on.clips)[number]) => {
        let m = 0;
        let prev: number[][] | undefined;
        const K = Math.max(1, Math.round(c.duration * 30));
        for (let i = 0; i <= K; i++) {
          const w = worldPose(sk, c.sample((i / K) * c.duration));
          const e = ['LeftLowerArm', 'RightLowerArm'].map((b) => w.pos[sk.index[b]]);
          if (prev) m = Math.max(m, ...e.map((p, k) => Math.hypot(p[0] - prev![k][0], p[1] - prev![k][1], p[2] - prev![k][2])));
          prev = e;
        }
        return m;
      };
      const worst = (cs: typeof on.clips) => Math.max(...cs.map(jump));
      expect(worst(group)).toBeLessThanOrEqual(worst(off.clips.filter((c) => GROUP.test(c.name))) * 1.05);
    });
  }
  it('the clips outside the group (and not body-twisted, whose arms also keep out) are untouched', () => {
    const rc = bodies[3][1];
    const on = generateCharacter(rc);
    const off = generateCharacter({ ...rc, mesh: { ...rc.mesh, armRoom: false } });
    for (const c of on.clips.filter((c) => !GROUP.test(c.name) && !TWIST_CLIPS[c.name] && !/^Upper_/.test(c.name))) {
      const o = off.clips.find((x) => x.name === c.name)!;
      for (const t of [0, 0.37, 0.81]) expect(c.sample(t * c.duration), c.name).toEqual(o.sample(t * o.duration));
    }
  });
});
