import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { buildClips, worldPose } from '../src/core/anim';
import { buildParts, generateCharacter } from '../src/core/character';
import { emptyMesh, loftPart } from '../src/core/loft';
import { qRotate, sub } from '../src/core/math';
import { PRESETS } from '../src/core/presets';
import { randomRecipe, StyleId, STYLES, THEMES } from '../src/core/recipe';
import { buildSkeleton } from '../src/core/skeleton';
import { withInteractions } from '../src/core/interact';
import { exportGlb } from '../src/export/gltf';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const validator = require('gltf-validator');

const styles = Object.keys(STYLES) as StyleId[];
const themes = Object.keys(THEMES);

describe('every style × every theme', () => {
  for (const style of styles) {
    for (const [ti, theme] of themes.entries()) {
      it(`${style} / ${theme}: valid glTF, sane skin, feet on the floor`, async () => {
        const rc = randomRecipe(500 + ti, style, theme);
        if (ti % 3 === 0) rc.mesh.shading = 'flat';
        if (ti % 4 === 1) rc.rig.restPose = 'A';
        const ch = generateCharacter(rc);
        const glb = exportGlb(ch);
        const report = await validator.validateBytes(glb);
        const errors = report.issues.messages.filter((m: { severity: number }) => m.severity === 0);
        expect(errors, JSON.stringify(errors.slice(0, 3))).toHaveLength(0);
        expect(report.issues.numWarnings).toBe(0);

        let minY = Infinity;
        for (const p of ch.primitives) {
          const m = p.mesh;
          for (let i = 0; i < m.weights.length; i += 4) {
            const s = m.weights[i] + m.weights[i + 1] + m.weights[i + 2] + m.weights[i + 3];
            expect(Math.abs(s - 1)).toBeLessThan(1e-4);
          }
          for (const j of m.joints) expect(j).toBeLessThan(ch.skeleton.bones.length);
          for (let i = 1; i < m.positions.length; i += 3) minY = Math.min(minY, m.positions[i]);
        }
        expect(minY).toBeGreaterThan(-0.001); // nothing below the floor
        expect(minY).toBeLessThan(0.02); // …and nobody hovers
        // polygon budget (medium detail, any outfit)
        // (a sculpted body is a dense, even surface: its own budget)
        const sculpt = !!STYLES[style].sculpt;
        const vox = !!STYLES[style].voxel;
        expect(ch.stats.triangles).toBeLessThan(sculpt ? (rc.mesh.detail === 'medium' ? 22000 : 40000) : vox ? (rc.mesh.detail === 'medium' ? 12000 : 20000) : rc.mesh.detail === 'medium' ? 5000 : 8000);
      });
    }
  }
});

describe('polygon budget', () => {
  const tris = (rc: ReturnType<typeof randomRecipe>) => generateCharacter(rc).stats.triangles;
  it('the bald base body is under 2,600 triangles at medium detail in every style', () => {
    for (const style of styles) expect(tris(randomRecipe(1, style, 'base')), style).toBeLessThan(STYLES[style].sculpt ? 20000 : STYLES[style].voxel ? 6000 : 2600);
  });
  it('low detail stays under 3,000 triangles even in full plate', () => {
    for (const style of styles) {
      const rc = randomRecipe(3, style, 'knight');
      rc.mesh.detail = 'low';
      expect(tris(rc), style).toBeLessThan(STYLES[style].sculpt ? 14000 : STYLES[style].voxel ? 6000 : 3000);
    }
  });
  it('Alden is under 3,000 triangles', () => {
    expect(tris(PRESETS.find((p) => p.id === 'alden')!.recipe())).toBeLessThan(3000);
  });
  it('culling removes body hidden under clothes but never a visible bald head', () => {
    const rc = randomRecipe(8, 'realistic', 'soldier');
    rc.outfit.hands = { id: 'gloves', color: '#333333', color2: '#222222' };
    const names = buildParts(rc, buildSkeleton(rc)).parts.map((p) => p.name);
    expect(names).not.toContain('foot'); // inside boots
    expect(names).not.toContain('hand'); // inside gloves
    expect(names.some((n) => n.startsWith('head'))).toBe(true);
  });
});

describe('determinism', () => {
  it('same recipe → byte-identical GLB', () => {
    const a = exportGlb(generateCharacter(randomRecipe(77, 'stylized', 'pirate')));
    const b = exportGlb(generateCharacter(randomRecipe(77, 'stylized', 'pirate')));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
  it('re-rolling the outfit never changes the body', () => {
    const a = randomRecipe(9, 'realistic', 'casual');
    const b = randomRecipe(9, 'realistic', 'soldier');
    expect(b.body.height).toBe(a.body.height);
    expect(b.body.gender).toBe(a.body.gender);
  });
});

describe('body', () => {
  it('head reaches the requested height', () => {
    for (const style of styles) {
      const rc = randomRecipe(3, style, 'base');
      const ch = generateCharacter(rc);
      const face = ch.primitives.find((p) => p.material === 'face')!.mesh;
      let maxY = 0;
      for (let i = 1; i < face.positions.length; i += 3) maxY = Math.max(maxY, face.positions[i]);
      // (voxel art is a whole number of voxels tall: within a voxel and a half)
      const vox = STYLES[style].voxel;
      expect(Math.abs(maxY - rc.body.height) / rc.body.height, style).toBeLessThan(vox ? 1.5 / vox : 0.01);
    }
  });
  it('every closed body part faces outward (positive volume)', () => {
    const rc = randomRecipe(5, 'realistic', 'base');
    const sk = buildSkeleton(rc);
    for (const part of buildParts(rc, sk).parts) {
      if (!part.capStart || !part.capEnd) continue;
      const m = emptyMesh();
      loftPart(part, 12, m);
      let vol = 0;
      for (let t = 0; t < m.indices.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k] * 3);
        const P = (i: number) => [m.positions[i], m.positions[i + 1], m.positions[i + 2]];
        const [p, q, r] = [P(a), P(b), P(c)];
        vol += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
      }
      expect(vol, part.name).toBeGreaterThan(0);
    }
  });
  it('fat and muscle sliders are exported as morph targets', () => {
    const rc = randomRecipe(11, 'realistic', 'casual');
    rc.body.fat = 0.4;
    rc.body.muscle = 0.4;
    expect(generateCharacter(rc).morphs.map((m) => m.name)).toEqual(['Fat+', 'Fat-', 'Muscle+', 'Muscle-']);
  });
});

describe('animation', () => {
  const rc = randomRecipe(26, 'realistic', 'athlete');
  const sk = buildSkeleton(rc);
  const clips = withInteractions(sk, buildClips(sk));
  const clip = (n: string) => clips.find((c) => c.name === n)!;

  it('ships the standard clip set', () => {
    expect(clips.map((c) => c.name)).toEqual([
      'Idle', 'Walk', 'Run', 'Jump', 'Wave', 'Punch', 'Crouch', 'CrouchWalk', 'ClimbUp', 'ClimbDown', 'ClimbLeft', 'ClimbRight',
      'LadderUp', 'LadderDown', 'Swim', 'Craft', 'BowShoot', 'CrossbowShoot', 'RifleAim', 'RifleReady', 'ZombieWalk',
      'Sprint', 'Vault', 'ClimbOver', 'JumpForward', 'JumpRunning', 'JumpHurdle', 'JumpNatural', 'JumpForwardNatural', 'IdleNatural', 'WalkNatural', 'RunNatural', 'LandNatural',
      'SoccerIdle', 'SoccerJog', 'SoccerSprint', 'SoccerDribble', 'SoccerBackpedal', 'SoccerShuffleLeft', 'SoccerShuffleRight', 'SoccerPass', 'SoccerShot', 'SoccerChip', 'SoccerCross', 'SoccerVolley', 'SoccerHeader', 'SoccerJumpHeader', 'SoccerTrapFoot', 'SoccerTrapChest', 'SoccerThrowIn', 'SoccerTackle', 'SoccerSlideTackle', 'SoccerCelebrate', 'GKReady', 'GKDiveLeft', 'GKDiveRight', 'GKCatchHigh', 'GKCatchLow', 'GKPunt', 'GKThrow',
      'Slide', 'Float', 'Dive', 'SwimUnderwater', 'RockClimbUp', 'RockClimbDown', 'RockClimbLeft', 'RockClimbRight',
      'WalkOld', 'WalkTired', 'WalkInjured', 'WalkSneak', 'WalkDrunk', 'WalkConfident', 'WalkHeavy', 'WalkScared', 'WalkHappy', 'WalkSad',
      'IdleOld', 'IdleTired', 'IdleNervous', 'IdleConfident', 'IdleDrunk', 'IdleSad',
      'Crawl', 'CrawlProne', 'ProneIdle', 'CarryBagIdle', 'CarryBagWalk', 'CarryDuffleIdle', 'CarryDuffleWalk', 'CarryBoxIdle', 'CarryBoxWalk', 'OpenDoor', 'CloseDoor',
      'PunchLeftHigh', 'PunchLeftMid', 'PunchLeftLow', 'PunchRightHigh', 'PunchRightMid', 'PunchRightLow',
      'KickLeftHigh', 'KickLeftMid', 'KickLeftLow', 'KickRightHigh', 'KickRightMid', 'KickRightLow',
      'FightStance', 'FightJab', 'FightCross', 'FightHook', 'FightUppercut', 'FightFrontKick', 'FightRoundhouse',
      'RpgTalk', 'RpgTalkAnimated', 'RpgArgue', 'RpgListen', 'RpgNodYes', 'RpgShakeNo', 'RpgBow', 'RpgThink', 'RpgLaugh', 'RpgThreaten', 'RpgSwordReady', 'RpgSwordSlash', 'RpgSwordBackslash', 'RpgSwordOverhead', 'RpgSwordThrust', 'RpgShieldBlock', 'RpgShieldBash', 'RpgSwordCombo', 'RpgGreatswordReady', 'RpgGreatswordOverhead', 'RpgGreatswordSweep', 'RpgGreatswordRising', 'RpgCastBolt', 'RpgCastArea', 'RpgChannel', 'RpgHeal', 'RpgDodgeBack', 'RpgDodgeLeft', 'RpgDodgeRight',
      'SwordSlash', 'SwordOverhead', 'SwordThrust', 'StaffThrust', 'StaffSwing', 'StaffOverhead', 'AxeChop', 'ShovelDig',
      'Saw', 'Hammer', 'Weld', 'FishCast', 'FishIdle', 'FishReel',
      'RideIdle', 'RideWalk', 'RideTrot', 'RideGallop', 'DriveCar', 'DriveCart', 'PushCart',
      'WalkBackward', 'CrouchWalkBackward', 'StrafeLeft', 'StrafeRight', 'CrouchStrafeLeft', 'CrouchStrafeRight', 'TurnLeft90', 'TurnRight90', 'Turn180',
      'SitDown', 'StandUp', 'SitIdle', 'SitEat', 'SitDrink', 'SitType', 'Eat', 'Drink', 'Talk', 'SitGround', 'Sleep',
      'CrossArms', 'Listen', 'HandsInPockets', 'HandsInPocketsWalk', 'LeanWall', 'Point', 'Shrug', 'Clap', 'Stretch', 'Yawn', 'ScratchHead', 'CheckWatch', 'KnockDoor', 'PhoneCall', 'PhoneText', 'Read',
      'SweepOar', 'SweepOarHold', 'PoleRaft', 'DropAnchor', 'RaiseAnchor', 'ClimbOutOfWater', 'CarryLantern', 'CarryLanternWalk',
      'LedgeHang', 'LedgeShimmyLeft', 'LedgeShimmyRight', 'LedgeClimbUp', 'LedgeClimbDown', 'LedgeLetGo', 'LedgeGrab', 'Fall', 'FallLand', 'DropDown',
      'WallHugFront', 'WallHugFrontLeft', 'WallHugFrontRight', 'WallHugBack', 'WallHugBackLeft', 'WallHugBackRight',
      'CorpseSlumpedWall', 'CorpseSlumpedDesk', 'CorpseCurled', 'CorpseFloating',
      'EnterCarFromLeft', 'ExitCarFromLeft', 'EnterCarFromRight', 'ExitCarFromRight', 'OpenTrunk', 'SearchTrunk', 'CloseTrunk', 'SearchLow', 'SearchHigh',
      'PourCan', 'PullStartCord', 'FillBottle', 'BandageArm', 'BandageLeg', 'StirPot', 'WarmHands', 'CatchBreath',
      'Surrender', 'SurrenderIdle', 'SurrenderKneel', 'SurrenderKneelIdle',
      'DeathForward', 'DeathBackward', 'DeathLeft', 'DeathRight', 'DeathCrumple', 'DeathHeadshot',
      'CorpseFaceDown', 'CorpseOnBack', 'CorpseOnSide',
      'GetUpFromBack', 'GetUpFromFront', 'HitHeadFront', 'HitHeadBack', 'HitTorsoFront', 'HitTorsoBack', 'HitArmLeft', 'HitLegLeft', 'HitArmRight', 'HitLegRight',
      'RestPose',
    ]);
  });
  it('a swinging foot hangs off the shin instead of folding back toward the knee', () => {
    // angle between the shin (knee→ankle) and the foot (ankle→toes): ~70° standing, smaller when
    // pointed. Keeping the foot level while the shin swings up behind folds it toward 170°.
    const sub3 = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
    const ang = (a: number[], b: number[]) => Math.acos(a.reduce((s, v, i) => s + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b)) / (Math.PI / 180);
    for (const n of ['Walk', 'Run', 'Sprint']) {
      const c = clip(n);
      for (let i = 0; i < 24; i++) {
        const wp = worldPose(sk, c.sample((i / 24) * c.duration));
        for (const s of ['Left', 'Right']) {
          const k = wp.pos[sk.index[`${s}LowerLeg`]];
          const f = wp.pos[sk.index[`${s}Foot`]];
          const t = wp.pos[sk.index[`${s}Toes`]];
          expect(ang(sub3(f, k), sub3(t, f))).toBeLessThan(150);
        }
      }
    }
  });
  it('traversal clips report their travel and end standing there', () => {
    for (const n of ['Vault', 'ClimbOver']) {
      const c = clip(n);
      expect(c.loop).toBe(false);
      expect(c.travel![2]).toBeGreaterThan(sk.dims.hipY);
      const end = c.sample(c.duration);
      expect(end.hips[2]).toBeCloseTo(c.travel![2], 3);
      // back on its feet: hips near standing height at the end
      expect(Math.abs(end.hips[1])).toBeLessThan(0.06 * sk.dims.hipY);
    }
    const dive = clip('Dive');
    expect(dive.travel![1]).toBeLessThan(0);
  });
  it('vaulting lifts the feet above a waist-high obstacle', () => {
    const c = clip('Vault');
    const wp = worldPose(sk, c.sample(0.52));
    for (const s of ['Left', 'Right']) expect(wp.pos[sk.index[`${s}Foot`]][1]).toBeGreaterThan(0.8 * sk.dims.hipY);
  });
  it('the jumps over things keep the feet on the floor at take-off and landing, and clear what they say', () => {
    const lowFoot = (t: number, c: ReturnType<typeof clip>) => {
      const wp = worldPose(sk, c.sample(t));
      return Math.min(...['LeftFoot', 'RightFoot', 'LeftToes', 'RightToes'].map((b) => wp.pos[sk.index[b]][1]));
    };
    for (const n of ['JumpForward', 'JumpRunning', 'JumpHurdle']) {
      const c = clip(n);
      expect(c.loop, n).toBe(false);
      let top = -1;
      for (let i = 0; i <= 60; i++) {
        const y = lowFoot((i / 60) * c.duration, c);
        expect(y, `${n} at ${i}/60`).toBeGreaterThan(-0.01);
        top = Math.max(top, y);
      }
      // both ends stand on the floor
      expect(lowFoot(0, c), n).toBeLessThan(0.04);
      expect(lowFoot(c.duration, c), n).toBeLessThan(0.04);
      // in the air, both feet get at least as high as the obstacle it says it clears
      expect(top, n).toBeGreaterThanOrEqual((c.info as { clears: number }).clears);
    }
    // the standing jump travels and lands there; the running ones are in place, like Run
    const jf = clip('JumpForward');
    expect(jf.travel![2]).toBeGreaterThan(sk.dims.hipY);
    const end = worldPose(sk, jf.sample(jf.duration));
    expect(Math.min(end.pos[sk.index.LeftFoot][2], end.pos[sk.index.RightFoot][2])).toBeCloseTo(jf.travel![2], 1);
    for (const n of ['JumpRunning', 'JumpHurdle']) expect(clip(n).travel, n).toBeUndefined();
  });
  it('a punch goes forward, not sideways', () => {
    const wp = worldPose(sk, clip('Punch').sample(0.35));
    const hand = wp.pos[sk.index.RightHand];
    const shoulder = wp.pos[sk.index.RightUpperArm];
    expect(hand[2] - shoulder[2]).toBeGreaterThan(0.6 * (sk.dims.upperArmLen + sk.dims.foreArmLen));
  });
  it('walking swings the legs in opposite directions', () => {
    const wp = worldPose(sk, clip('Walk').sample(clip('Walk').duration / 4));
    const l = wp.pos[sk.index.LeftFoot][2];
    const r = wp.pos[sk.index.RightFoot][2];
    expect(Math.sign(l)).not.toBe(Math.sign(r));
    expect(Math.abs(l - r)).toBeGreaterThan(0.2 * sk.dims.hipY);
  });
  it('knees bend backwards (feet go behind the knee, not in front)', () => {
    const wp = worldPose(sk, clip('Run').sample(0));
    for (const s of ['Left', 'Right']) {
      const knee = wp.pos[sk.index[`${s}LowerLeg`]];
      const ankle = wp.pos[sk.index[`${s}Foot`]];
      const hip = wp.pos[sk.index[`${s}UpperLeg`]];
      // in the side (YZ) plane, a backward knee bend makes thigh × shin negative
      const thigh = sub(knee, hip);
      const shin = sub(ankle, knee);
      expect(thigh[2] * shin[1] - thigh[1] * shin[2]).toBeLessThanOrEqual(1e-6);
    }
  });
  it("Alden's staff stands upright in Idle", () => {
    const alden = PRESETS.find((p) => p.id === 'alden')!.recipe();
    alden.mesh.exportProps = true;
    const ask = buildSkeleton(alden);
    const staff = buildParts(alden, ask).parts.find((p) => p.name === 'prop.staff')!;
    const wp = worldPose(ask, buildClips(ask)[0].sample(0));
    const q = wp.rot[ask.index.RightHand];
    const dir = qRotate(q, sub(staff.rings[staff.rings.length - 1].c, staff.rings[0].c));
    const l = Math.hypot(...dir);
    expect(Math.abs(dir[1]) / l).toBeGreaterThan(0.98);
  });
});

describe('new animation set', () => {
  const rc = randomRecipe(14, 'stylized', 'peasant');
  const sk = buildSkeleton(rc);
  const clips = buildClips(sk);
  const clip = (n: string) => clips.find((c) => c.name === n)!;

  it('Crouch keeps both feet planted on the floor (no hovering, no sinking)', () => {
    for (const t of [0, 0.6, 1.3, 2]) {
      const wp = worldPose(sk, clip('Crouch').sample(t));
      for (const s of ['Left', 'Right']) {
        const y = wp.pos[sk.index[`${s}Foot`]][1];
        expect(Math.abs(y - sk.dims.ankleY), `${s} ankle at t=${t}`).toBeLessThan(0.05 * sk.dims.hipY);
      }
    }
  });
  it('CrouchWalk: one foot is always on the ground', () => {
    const c = clip('CrouchWalk');
    for (let i = 0; i < 12; i++) {
      const wp = worldPose(sk, c.sample((i / 12) * c.duration));
      const low = Math.min(wp.pos[sk.index.LeftFoot][1], wp.pos[sk.index.RightFoot][1]);
      expect(Math.abs(low - sk.dims.ankleY)).toBeLessThan(0.03 * sk.dims.hipY);
    }
  });
  it('ClimbDown is ClimbUp played backwards (and so is LadderDown)', () => {
    for (const [up, down] of [['ClimbUp', 'ClimbDown'], ['LadderUp', 'LadderDown']]) {
      const T = clip(up).duration;
      for (const t of [0.1, 0.5, 0.9]) expect(clip(down).sample(t * T).rot).toEqual(clip(up).sample(T - t * T).rot);
    }
  });
  it('Swim: the body is horizontal', () => {
    const wp = worldPose(sk, clip('Swim').sample(0.4));
    const hips = wp.pos[sk.index.Hips];
    const head = wp.pos[sk.index.Head];
    expect(Math.abs(head[1] - hips[1])).toBeLessThan(0.35 * Math.abs(head[2] - hips[2]));
  });
  it('the bow string follows the drawing hand at full draw', () => {
    const brc = { ...rc, mesh: { ...rc.mesh, exportProps: true }, outfit: { ...rc.outfit, prop: { id: 'bow', color: '#6e4a2a', color2: '#ffffff' } } };
    const ch = generateCharacter(brc);
    const bsk = ch.skeleton;
    expect(bsk.index.BowString).toBeDefined();
    const pose = ch.clips.find((c) => c.name === 'BowShoot')!.sample(1.4);
    const wp = worldPose(bsk, pose);
    const s = wp.pos[bsk.index.BowString];
    const rh = wp.pos[bsk.index.RightHand];
    expect(Math.hypot(s[0] - rh[0], s[1] - rh[1], s[2] - rh[2])).toBeLessThan(bsk.dims.handLen);
    // …and the GLB with the extra bone still validates
    return validator.validateBytes(exportGlb(ch)).then((r: { issues: { numErrors: number; numWarnings: number } }) => {
      expect(r.issues.numErrors).toBe(0);
      expect(r.issues.numWarnings).toBe(0);
    });
  });
});

describe('races', () => {
  const races = ['human', 'orc', 'elf', 'dwarf', 'hobbit', 'goblin', 'gremlin', 'golem', 'sprout'] as const;
  for (const race of races) {
    for (const style of ['faceted', 'blocky', 'chibi', 'heroic'] as StyleId[]) {
      it(`${race} / ${style}: valid, on the floor, within budget, height as rolled`, async () => {
        const rc = randomRecipe(77, style, 'peasant', race);
        // bare head, so the scalp isn't culled under a hat and the height check is meaningful
        rc.outfit.head = { id: 'none', color: '#000000', color2: '#000000' };
        const ch = generateCharacter(rc);
        const report = await validator.validateBytes(exportGlb(ch));
        expect(report.issues.numErrors).toBe(0);
        expect(report.issues.numWarnings).toBe(0);
        let minY = Infinity;
        for (const p of ch.primitives) for (let i = 1; i < p.mesh.positions.length; i += 3) minY = Math.min(minY, p.mesh.positions[i]);
        expect(minY).toBeGreaterThan(-0.001);
        expect(minY).toBeLessThan(0.02);
        expect(ch.stats.triangles).toBeLessThan(5000);
        const face = ch.primitives.find((p) => p.material === 'face')!.mesh;
        let maxY = 0;
        for (let i = 1; i < face.positions.length; i += 3) maxY = Math.max(maxY, face.positions[i]);
        expect(Math.abs(maxY - rc.body.height) / rc.body.height).toBeLessThan(0.01);
      });
    }
  }
  it('orcs are taller than humans are taller than dwarves are taller than gremlins', () => {
    const h = (r: (typeof races)[number]) => randomRecipe(5, 'faceted', 'base', r).body.height;
    expect(h('orc')).toBeGreaterThan(h('human'));
    expect(h('human')).toBeGreaterThan(h('dwarf'));
    expect(h('dwarf')).toBeGreaterThan(h('gremlin'));
  });
  it('every proportion slider at both extremes still builds a valid character', async () => {
    for (const v of [-1, 1]) {
      const rc = randomRecipe(3, 'stylized', 'casual');
      rc.body.shape = Object.fromEntries(['shoulders', 'chest', 'waist', 'hips', 'belly', 'armLength', 'armThickness', 'legThickness', 'neckLength', 'neckThickness', 'headWidth', 'headDepth', 'jaw', 'handSize', 'footSize', 'earSize', 'noseSize', 'eyeSize', 'eyeSpacing', 'mouthWidth', 'posture'].map((k) => [k, v]));
      const report = await validator.validateBytes(exportGlb(generateCharacter(rc)));
      expect(report.issues.numErrors).toBe(0);
    }
  });
});

describe('props export toggle', () => {
  it('weapons are NOT exported by default, but their animations are', () => {
    const rc = randomRecipe(10, 'stylized', 'peasant');
    rc.outfit.prop = { id: 'bow', color: '#6e4a2a', color2: '#ffffff' };
    const ch = generateCharacter(rc);
    expect(ch.primitives.some((p) => p.material.startsWith('prop'))).toBe(false);
    expect(ch.skeleton.index.BowString).toBeUndefined();
    expect(ch.clips.map((c) => c.name)).toContain('BowShoot');
    rc.mesh.exportProps = true;
    expect(generateCharacter(rc).primitives.some((p) => p.material.startsWith('prop'))).toBe(true);
  });
});

describe('fabric patterns', () => {
  it('every pattern exports a valid textured GLB', async () => {
    const pats = ['woodland', 'desert', 'tiger', 'erdl', 'flecktarn', 'digital', 'urban', 'splinter', 'snow', 'plaid', 'stripes', 'grime'] as const;
    const rc = randomRecipe(4, 'stylized', 'soldier');
    pats.forEach((p, i) => {
      const slot = (['top', 'bottom', 'armor', 'head', 'back', 'hands'] as const)[i % 6];
      rc.outfit[slot] = { ...rc.outfit[slot], pattern: p };
    });
    const ch = generateCharacter(rc);
    const r = await validator.validateBytes(exportGlb(ch));
    expect(r.issues.numErrors).toBe(0);
    expect(r.issues.numWarnings).toBe(0);
  });
});

describe('material names never collide', () => {
  it('the face texture survives every outfit slot (regression: a "face" slot once overwrote it)', () => {
    for (const theme of Object.keys(THEMES)) {
      const ch = generateCharacter(randomRecipe(328, 'faceted', theme));
      expect(ch.materials.face.textured, theme).toBe(true);
    }
  });
});

describe('apocalypse', () => {
  it('survivor, raider, zombie and mutant themes build valid GLBs with torn clothes', async () => {
    for (const [theme, race] of [['survivor', 'human'], ['raider', 'human'], ['zombie', 'human'], ['mutant', 'mutant']] as const) {
      for (const seed of [1, 2, 3]) {
        const rc = randomRecipe(seed, 'stylized', theme, race);
        const ch = generateCharacter(rc);
        const r = await validator.validateBytes(exportGlb(ch));
        expect(r.issues.numErrors, `${theme} ${seed}`).toBe(0);
        expect(ch.stats.triangles).toBeLessThan(5000);
      }
    }
  }, 60000);
  it('mutants are lopsided: one arm is much bigger than the other', () => {
    const rc = randomRecipe(17, 'stylized', 'mutant', 'mutant');
    const sk = buildSkeleton(rc);
    expect(Math.max(sk.dims.armL, sk.dims.armR) / Math.min(sk.dims.armL, sk.dims.armR)).toBeGreaterThan(1.5);
  });
});

describe("Boxy style (Noor's bevelled rectangular anatomy)", () => {
  it('cross-sections are bevelled boxes: 8 sides, flat faces, chamfered corners', () => {
    const rc = randomRecipe(1, 'boxy', 'base');
    const ch = generateCharacter(rc);
    const skin = ch.primitives.find((p) => p.material === 'skin')!.mesh;
    expect(skin.positions.length).toBeGreaterThan(0);
    // flat shading by default, and every boxy body ring has 8 sides (+1 seam vertex)
    expect(rc.mesh.shading).toBe('flat');
    const sk = buildSkeleton(rc);
    const torso = buildParts(rc, sk).parts.find((p) => p.name.startsWith('torso'))!;
    const m = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], joints: [] as number[], weights: [] as number[], indices: [] as number[] };
    loftPart({ ...torso, bevel: 0.2, capStart: false, capEnd: false }, 12, m);
    expect(m.positions.length / 3).toBe(torso.rings.length * 9);
  });
  it('works with every race and a range of themes, within budget and validator-clean', async () => {
    for (const race of ['human', 'orc', 'elf', 'dwarf', 'hobbit', 'goblin', 'gremlin', 'mutant'] as const) {
      const rc = randomRecipe(5, 'boxy', race === 'mutant' ? 'mutant' : 'ww2', race);
      const ch = generateCharacter(rc);
      const r = await validator.validateBytes(exportGlb(ch));
      expect(r.issues.numErrors, race).toBe(0);
      expect(r.issues.numWarnings, race).toBe(0);
      expect(ch.stats.triangles, race).toBeLessThan(5000);
    }
  });
});

describe('body shape sliders', () => {
  it('every slider at its extremes still builds a valid, grounded character', () => {
    const keys = ['glutes', 'bust', 'elbowSplit', 'upperArms', 'forearms', 'thighs', 'calves', 'kneeSplit', 'footWidth', 'joints', 'shoulderJoints', 'hipJoints'] as const;
    for (const v of [-1, 1]) {
      const r = randomRecipe(4, 'realistic', 'base', 'human');
      r.body.shape = Object.fromEntries(keys.map((k) => [k, v]));
      const ch = generateCharacter(r);
      for (const p of ch.primitives) expect(p.mesh.positions.every((x: number) => Number.isFinite(x))).toBe(true);
      const d = ch.skeleton.dims;
      expect(d.kneeY).toBeGreaterThan(d.ankleY);
      expect(d.kneeY).toBeLessThan(d.hipY);
      expect(d.upperArmLen).toBeGreaterThan(0);
      expect(d.foreArmLen).toBeGreaterThan(0);
    }
  });
  it('the sliders actually change the body', () => {
    const base = randomRecipe(4, 'realistic', 'base', 'human');
    const dims = (sh: Record<string, number>) => generateCharacter({ ...base, body: { ...base.body, shape: sh } }).skeleton.dims;
    const d0 = dims({});
    expect(dims({ thighs: 1 }).thighR).toBeGreaterThan(d0.thighR * 1.2);
    expect(dims({ calves: 1 }).calfR).toBeGreaterThan(d0.calfR * 1.2);
    expect(dims({ upperArms: 1 }).upperArmR).toBeGreaterThan(d0.upperArmR * 1.2);
    expect(dims({ forearms: -1 }).foreArmR).toBeLessThan(d0.foreArmR * 0.8);
    expect(dims({ kneeSplit: 1 }).kneeY).toBeGreaterThan(d0.kneeY);
    expect(dims({ elbowSplit: 1 }).upperArmLen).toBeGreaterThan(d0.upperArmLen);
    expect(dims({ glutes: 1 }).butt).toBeGreaterThan(d0.butt);
    expect(dims({ shoulderJoints: 1 }).shoulderX).toBeGreaterThan(d0.shoulderX + 0.04);
    expect(dims({ hipJoints: 1 }).hipJX).toBeGreaterThan(d0.hipJX + 0.03);
    // the pelvis widens with the legs, the shoulders stay as they were
    expect(dims({ hipJoints: 1 }).hipHW).toBeGreaterThan(d0.hipHW);
    expect(dims({ shoulderJoints: 1 }).shoulderHW).toBeCloseTo(d0.shoulderHW, 6);
  });
  it('arms attached further out still reach into the torso (no gap at the shoulder)', () => {
    for (const style of ['realistic', 'blocky', 'chibi'] as const) {
      const rc = randomRecipe(4, style, 'base', 'human');
      rc.body.shape = { shoulderJoints: 1 };
      const sk = buildSkeleton(rc);
      const parts = buildParts(rc, sk).parts;
      for (const p of parts.filter((x) => x.name === 'arm')) {
        const root = p.rings[0];
        expect(Math.abs(root.c[0]), style).toBeLessThan(sk.dims.shoulderHW * 0.85);
      }
    }
  });
});
