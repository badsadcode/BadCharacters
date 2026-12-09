import { describe, expect, it } from 'vitest';
import { generateCharacter } from '../src/core/character';
import { randomRecipe, type CharacterRecipe } from '../src/core/recipe';
import { torsoProfile, armSink } from '../src/core/torso';
import { worldPose } from '../src/core/anim';
import { TWIST_CLIPS } from '../src/core/twist';

/** the tool / fighting clips, and the gestures and everyday actions, that get arm room */
/** [name, clips, the ones that should come out clear, at most this fraction of the old sinking left] */
const GROUPS: [string, RegExp, RegExp, number][] = [
  ['tools and fighting', /^(Punch(Left|Right)|Kick|Sword|Staff|AxeChop|ShovelDig|Saw$|Hammer|Weld|Fish)/, /^(Punch(Left|Right)|Kick|SwordOverhead|SwordThrust|Hammer)/, 0.45],
  ['gestures and everyday', /^(SitDown|StandUp|SitIdle|SitEat|SitDrink|SitType|Eat|Drink|Talk|SitGround|Sleep|CrossArms|Listen|HandsInPockets|HandsInPocketsWalk|LeanWall|Point|Shrug|Clap|Yawn|ScratchHead|CheckWatch|KnockDoor|PhoneCall|PhoneText|Read)$/, /^(SitEat|SitDrink|Eat|Drink|Read|PhoneText)$/, 0.45],
  ['boats and carrying', /^(SweepOar|SweepOarHold|PoleRaft|DropAnchor|RaiseAnchor|ClimbOutOfWater|CarryLantern|CarryLanternWalk|CarryBagIdle|CarryBagWalk|CarryDuffleIdle|CarryDuffleWalk|CarryBoxIdle|CarryBoxWalk|OpenDoor|CloseDoor)$/, /^(CarryDuffleIdle|CarryDuffleWalk|CarryBoxIdle|CarryBoxWalk|CarryLantern|CarryLanternWalk|SweepOarHold)$/, 0.6], // the oar, the pole and the deck hold the hands in place
];
const ALL = new RegExp(GROUPS.map(([, g]) => g.source).join('|'));

const bodies: [string, CharacterRecipe][] = [
  ['realistic', randomRecipe(5, 'realistic', 'casual', 'human')],
  ['fat', (() => { const r = randomRecipe(5, 'realistic', 'casual', 'human'); r.body.fat = 1; r.body.muscle = 0.6; return r; })()],
  ['blocky, arms out', (() => { const r = randomRecipe(7, 'blocky', 'casual', 'human'); r.body.fat = 0.39; r.body.muscle = 0.53; r.body.shape = { ...r.body.shape, shoulderJoints: 1, armLength: 1, armThickness: -1, forearms: 1 }; return r; })()],
  ['boxy', randomRecipe(11, 'boxy', 'casual', 'human')],
];

describe('arm room (tool, fighting, everyday, boat and carrying clips keep the arms out of the body)', () => {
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
    // an arm hanging beside the chest touches it under the armpit: that much is how bodies look,
    // so each clip is judged by how much deeper than standing still it sinks
    const idleOn = deepest(on.clips.find((c) => c.name === 'Idle')!);
    const idleOff = deepest(off.clips.find((c) => c.name === 'Idle')!);
    const excess = (c: (typeof on.clips)[number], idle: number) => Math.max(0, deepest(c) - idle);
    for (const [gname, GROUP, CLEAR, LEFT] of GROUPS) {
      const group = on.clips.filter((c) => GROUP.test(c.name));
      it(`${label}, ${gname}: the arms sink far less into the body`, () => {
        let before = 0;
        let after = 0;
        for (const c of group) {
          before += excess(off.clips.find((x) => x.name === c.name)!, idleOff);
          after += excess(c, idleOn);
        }
        expect(after, `${(before * 100).toFixed(0)} → ${(after * 100).toFixed(0)} cm`).toBeLessThan(before * LEFT);
      });
      it(`${label}, ${gname}: the ones that should come out clear do`, () => {
        for (const c of group.filter((c) => CLEAR.test(c.name))) expect(excess(c, idleOn), c.name).toBeLessThan(0.015 * sk.dims.H);
      });
      it(`${label}, ${gname}: elbows move about as fast as they did before (no snapping)`, () => {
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
        // at their fastest, at most a few centimetres a frame quicker than before
        const was = worst(off.clips.filter((c) => GROUP.test(c.name)));
        expect(worst(group)).toBeLessThanOrEqual(Math.max(was * 1.06, was + 0.03 * sk.dims.H));
      });
    }
  }
  it('the clips outside the group (and not body-twisted, whose arms also keep out) are untouched', () => {
    const rc = bodies[3][1];
    const on = generateCharacter(rc);
    const off = generateCharacter({ ...rc, mesh: { ...rc.mesh, armRoom: false } });
    // (the fighting-game set was made with arm room on, like the other fighting clips)
    for (const c of on.clips.filter((c) => !ALL.test(c.name) && !TWIST_CLIPS[c.name] && !/^(Upper_|Fight|Rpg)/.test(c.name))) {
      const o = off.clips.find((x) => x.name === c.name)!;
      for (const t of [0, 0.37, 0.81]) expect(c.sample(t * c.duration), c.name).toEqual(o.sample(t * o.duration));
    }
  });
});
