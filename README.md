# BadCharacters

**Procedural low-poly characters with knees, elbows and absolutely no hair (unless you ask nicely).**
*Bad Ideas Works: We Create Worlds. Badly. Now with people in them.*

BadCharacters generates game-ready humanoids: a skinned, rigged, animated GLB with a
Unity-Humanoid-compatible skeleton, a pixel-art face, layered clothing that bends with the body,
runtime fat/muscle morphs, and a seed-reproducible recipe.

- **App:** `npm install && npm run dev` (or the GitHub Pages deployment)
- **Devlog:** `devlog.html` on the site, a non-technical and mostly true story of how it was built
- **Rig / export contract:** [`docs/RIG.md`](docs/RIG.md)

## What you get

| | |
|---|---|
| Styles | Blocky, **Boxy** (bevelled rectangles, Noor's design), Chibi, Stylized, Faceted (flat-shaded, like the race sheets), Realistic, Heroic, Stocky, plus slimmer newer styles: **Voxel** and **Voxel Slim** (plain rectangular blocks, ~850 triangles), **Brick**, **Brick Slim** and **Capsule** (no taper: straight pillar limbs and torso), and two styles with a different *construction*: **Segments** and **Puppet** (a separate rigid block per bone, recessed hinges at every joint), **Mannequin** (wooden ball joints) and **Action Figure** (glossy, peg joints); **PS1** (late-90s console 3D: 6-sided limbs, a chunky pixel face, 15-bit colour; see [docs/PS1.md](docs/PS1.md) for a Godot wobble shader); **Anatomical** (realistic adult proportions with real anatomy in the shapes: pelvis, narrow waist, lats, pecs, shoulder blades, trapezius, quads, calves, deltoids, biceps); **Sculpted** (one seamless body: the parts melt into each other like clay, no seams at the armpits, hips or neck; denser, about 9k triangles at low detail, 18k at medium; no Fat/Muscle blend shapes); **Voxel Art** (built from real cubes, MagicaVoxel style: body and clothes filled into a grid, the outermost layer colouring each cube, a pixel-art face painted across the head; light, about 2k triangles at low detail, 4k at medium) |
| Races | Human, Orc, Elf, Dwarf, Hobbit, Goblin, Gremlin, Mutant, Stone golem, Flower golem, Skeleton, Werewolf, Ghoul, Troll, Lizardfolk: work with every style. Skeletons keep their clothes' living shape (classic undead pirate); werewolves and lizardfolk get snouts and tails, monsters get claws |
| Body sliders | height, masculine↔feminine build, muscle, fat, head size, leg length, roundness, skin, plus 42 body shape sliders in five groups: torso (shoulders, chest depth, bust/pecs, waist, belly, hips, glutes, posture), arms (where they attach, length, upper arm ↔ forearm, thickness, biceps, forearms, hands, swing-out in animations), legs (thickness, thighs, calves, thigh ↔ shin, foot size and width, bony ↔ chunky joints, where they attach, swing-out in animations), head (neck, width, depth, length, jaw, chin, cheekbones, brow ridge, skull top, back of skull, pear ↔ egg, plus 11 head-shape presets: round, square, long, egg, heart, pear, flat-top, brute, narrow, long skull) and face (ears, nose, eyes, mouth); hats stretch to fit every head shape |
| Face | pixel-art texture: 8 eye styles (incl. zombie, third eye), 7 mouths, optional brows/blush/scars, modelled nose, race ears, tusks |
| Outfits | 14 slots, 128 garments: civilian, fantasy, pirate (tricorn, bicorne, eye patch, waistcoat, cutlass, a parrot), 1890s hats (flat cap, bowler, slouch hat), WWI/WWII/Vietnam/modern/future military, survival and wasteland gear, mummy wraps, coats and a long robe with split tails that swing with each leg (trench, duster, greatcoat); any garment can be torn, and each piece can be fitted to the body (📐: move, size, width/height/depth, turn/tilt/lean) |
| Patterns | woodland, desert, tiger stripe, ERDL, flecktarn, digital, urban, splinter, snow, plaid, stripes, grime, bloodstained, patched |
| Themes | 25, from Base body, Pirate and Mummy to WWI soldier, Modern soldier, Survivor, Wasteland raider, Zombie, Mutant, Hard-hat diver, Scuba diver, Deep-sea hard suit and Adventuring party |
| Opt-in extras | voxel hair, beards (the base brief is bald and clean-shaven) |
| Props | staff, bow, crossbow, rifle: **previewed in the viewer, not exported unless you tick "Props"** (bring your own weapons; the animations never need them) |
| Presets | Alden Wayfarer (Thornwake), Mannequin, Sir Clanksalot, Pip the Apprentice |
| Rig | 25 bones, Unity `HumanBodyBones` names, identity rest rotations, 49 sockets: oriented weapon and tool mounts, 35 gear sockets on the body surface (chest, belt, back, thighs, knees, ankles, arms, ears, forehead) and 4 face sockets (scalp, eyes, mouth, chin) (+ `BowString` helper bone when a bow is exported) |
| Animations | 269 (+ up to 11 per held weapon, + up to 28 optional upper-body layers), in 15 categories: surrender (hands up, kneeling hands behind the head), prone, survival (in and out of a car, the trunk, searching low and high, fuel can, pull-start, filling a bottle, bandaging, cooking, warming hands, catching breath), dead-crew poses (face down, on the back, on the side, slumped against a wall, slumped over a desk, curled, floating), ledges and walls (hang, shimmy, climb up / down, let go, grab, drop down, fall, land, wall-hug front and back with side-steps), 10 walk moods (old, tired, injured, sneaky, drunk, confident, heavy, scared, happy, sad) and 6 mood idles, river work (sweep oar, poling, drop / raise anchor, climb out of the water, lantern), get-ups and hit reactions, walking backward, strafing, turning, gestures (cross arms, pockets, lean, point, shrug, clap, stretch, yawn, phone, read…), 6 deaths (forward, backward, left, right, crumple, headshot), sitting down / standing up, sitting, eating, drinking, typing, talking, cross-legged, sleeping, riding (idle, walk, trot, gallop), driving a car, a horse cart, pushing a handcart, punches and kicks (left/right × high/mid/low), an RPG set (29: talking, animated storytelling, arguing, listening, nod, head shake, bow, thinking, laughing, threatening; sword and shield ready, slash, backslash, overhead, thrust, block, bash, combo; greatsword ready, overhead, sweep, rising slash; magic bolt, area slam, channel, heal; dodges back, left, right), a soccer set (27: jog, sprint, dribble, backpedal, shuffle, pass, shot, chip, cross, volley, headers, traps, throw-in, tackles, slide tackle, celebration, and a goalkeeper's ready, dives, catches, punt and throw, each with the ball's position and contact time), a fighting-game set (bouncing guard stance, jab, cross, hook, uppercut, front kick, roundhouse: weight, hip turn and foot pivots behind every strike, all chaining from the stance), sword, staff, axe, shovel, saw, hammer, weld, fishing, Idle, Walk, Run, Sprint, Jump, JumpForward (standing long jump), JumpRunning, JumpHurdle, a **natural set** (IdleNatural, WalkNatural, RunNatural, LandNatural, JumpNatural, JumpForwardNatural: legs out of step, IK feet that don't skate, hips riding on the legs, ballistic flight, real landings), Wave, Punch, Crouch, CrouchWalk, Crawl, CrawlProne, Slide, Vault, ClimbOver, ClimbUp/Down/Left/Right, RockClimbUp/Down/Left/Right, CarryBag/Duffle/Box (Idle, Walk), OpenDoor, CloseDoor, LadderUp/Down, Swim, Float, Dive, SwimUnderwater, Craft, BowShoot, CrossbowShoot, RifleAim, RifleReady, ZombieWalk, RestPose |
| Export | GLB (validator-clean), editable `.badchar.json` recipe, share links |
| Budget | low 1.5k–2.8k · medium 1.7k–4.0k (median 2.7k) · high 2.5k–6.7k triangles; Alden is 2,880 |

## Creatures (BadCreatures)

The **🦈 Creatures** mode generates the abyss bestiary from Tom's sheets: **19 species** across four
body plans (fish, tentacled, legged, rays): megalodon, leviathan, angler, viperfish, gulper,
frilled devourer, abyssal whale, lamprey, brine worm, siphoner, kraken, deep jelly, jelly beast,
observer, abyssal crab, giant isopod, hatcher, rift ray, lantern skate.

- Rigged GLBs (front +Z, identity bone rests), 430 to 2,200 triangles, countershaded mottled skin,
  emissive glow maps, translucent jelly bells
- Clips: Swim, SwimFast, Idle, Bite (jawed) / Attack; walkers get Walk, Run, Idle, Attack
- **Solitude:** each species' motion is one list of yaw/pitch/roll channels. It bakes the clips *and*
  writes a ready-to-paste `CreatureProfile` for Solitude's Swimmer ("🐚 Solitude profile" button),
  with axes matching Swimmer 1:1
- Sliders: length, mouth gape, teeth, fins/arms, glow spots, blotches, scars, seven colours

## Factions

Pick a **faction** and every member wears only that faction's kit, in its colours, with its own roles
(rifleman, machine gunner, radio operator, officer…) each carrying a fitting BadGun weapon, and its own
spread of bodies. **🎲 New member** rolls another one, **👥 Squad** lines up six; style, race and every
slider stay yours. Factions: Viet Cong guerrillas, North Vietnamese Army, US Marines (Vietnam era),
US Marines (modern), US Army (WWII), Resistance fighters (WWII), British infantry (WWI), wasteland
raiders, orbital infantry, an order of knights, a pirate crew (pick Skeleton for a cursed one), an 1890s expedition, 1890s river folk and a zombie horde. Generic period kit, no insignia.

**Make your own:** ✏️ **Edit** (a built-in opens as your copy) or ➕ **New** opens the faction editor:
tick the clothing each slot may use, pick colours, camo, skins and hair, set heights and the share of
women, and add roles with their weapons. The squad in the viewport re-rolls as you go. Factions are
plain data: ⬇ **Save file** / ⬆ **Load file** move them around as `.badfaction.json` files (format in
[docs/FACTIONS.md](docs/FACTIONS.md), an example in [`factions/`](factions/)).

## The Gloam (for Solitude)

Creatures → **The Gloam**: a 24 m armoured, segmented swimmer for Solitude's deep: 13 overlapping
arched plates over a pale belly, an oar-like paddle on each side of every segment rowing in a wave,
a flat shovel head with a crown of six pale glowing eyes, two long feelers and hooked mandibles
folded underneath. Bones `Seg0` (head) … `Seg13` (tail) as a chain, `Paddle{i}_L/R`, `Jaw`,
`Feeler_*`: the same names as the placeholder nodes in Solitude's `Gloam.cs`, so it can drive the real
model directly. Clips: Swim, SwimFast, Idle, Bite. The Solitude button writes a hand-off note.

## Your own models

**My models → ＋ Add a model (.glb)**: hair, beards, hats, masks, pouches, armour, coats, capes you
made in Blender. Rigid ones follow a bone (exactly where you modelled them) or sit on a socket; worn
ones are skinned from the body under them, so they bend at the elbows and knees. They animate with
the character and export in the same GLB. See [docs/ATTACH.md](docs/ATTACH.md).

## Swappable clothes

**Export settings → Clothes** writes each clothing slot as its own skinned mesh (Body, Top, Bottom,
Feet, Head, Hair, Prop…), sharing one skeleton, with the body kept whole underneath: hide or swap
them in your game for equipment and inventories.

## LODs

**Export settings → LODs** adds two lower-detail versions of the whole character on the same
skeleton: `Name_LOD0` (full), `Name_LOD1` (about 60% of the triangles) and `Name_LOD2` (about 40%,
small details such as buttons and claws dropped). Unity builds a LOD group from those names on
import; in Godot, use them as visibility ranges.

## Batch generation (command line)

```bash
npm run cli -- batch --count 50 --faction vc --styles realistic,stocky --clips Idle,Walk,RifleReady,RifleRun --lods --out out/vc
```

Writes one `.glb` per character plus a `manifest.json` (name, seed, style, race, faction role,
weapon, triangles, size). Same command, same seed → the same characters. Options:

| Option | Meaning |
|---|---|
| `--count 20`, `--seed 1` | how many, and the first seed (member *i* uses seed + i·101) |
| `--out out/batch` | output folder |
| `--style` / `--styles a,b` | one style, or a mix picked per member |
| `--race` / `--races a,b` | one race, or a mix (`human,orc,skeleton`…) |
| `--theme casual` | the look to roll from (without a faction) |
| `--faction vc`, `--faction-file my.badfaction.json`, `--role rifleman` | a built-in or your own faction; every role turns up once before the rest are rolled; `--role` forces one |
| `--clips Idle,Walk` / `--categories move,weapons` / `--no-anims` | which animations go in |
| `--layers`, `--morphs`, `--split`, `--lods`, `--embed-weapon` | upper-body layers, Fat/Muscle shape keys, separate clothes, LODs, the faction's gun in the file |
| `--detail low\|medium\|high`, `--pose T\|A`, `--flat`, `--recipes` | mesh detail, rest pose, faceted shading, also write each `.badchar.json` |

## Exporting a selection of animations

One `.glb` holds every clip you tick under **Export settings → Animations** (all by default). In
Blender (File → Import → glTF 2.0) each clip becomes an **Action**; in Godot they all land in the
AnimationPlayer. Only tick the ones your game uses and the file shrinks accordingly.

## Weapons (BadGun inside)

The **Weapon** panel puts a procedural gun from [BadGun](https://github.com/badsadcode/BadGun) in the
character's hands: pick a type (rifle, SMG, shotgun, sniper, LMG, pistol, crossbow), a style (modern,
steampunk, sci-fi, scrap, fantasy, WW1, WW2, Vietnam, diesel, cyber) and a seed. The aim and ready
clips are rebuilt for that exact weapon: the trigger hand on its grip, the support hand on its
handguard (two-bone IK, every frame), the stock in the shoulder pocket. Tick *Export* to put the gun in
the GLB on the right hand, or attach your own copy to `Socket_RightHand_Weapon`. BadGun is a git
submodule: `git submodule update --init` after cloning.

## Rig my model (bring your own GLB)

The **🦴 Rig my model** mode skins *your* humanoid model with our skeleton and animations:

1. Drop in a `.glb` standing in a T- or A-pose (any units, any facing: there's a height field and a turn option).
2. Markers are auto-placed on chin, neck, groin, shoulders, elbows, wrists, knees, ankles and balls of the feet.
   Drag them where they belong; *Mirror* moves both sides together.
3. Press ▶ or pick any clip to preview, then **📦 Export GLB**.

You get your mesh, materials, textures and shape keys untouched, plus the same 25-bone Unity-named skeleton,
sockets and all the clips as a generated character. Skin weights are automatic (distance to each bone relative
to the thickness of that body part, soft blending at joints, smoothing across the surface, UV seams welded so
nothing tears). Tests strip the skeletons off our own characters, re-rig them and check that nearly every
vertex lands on the generator's bone or its direct neighbour. Long coats, capes and tails may need touch-ups
in Blender.

## How it works (short version)

Every body part is a **loft of rounded-box cross-sections** (superellipses). One exponent slides
the whole character from "Minecraft block" to "smooth pebble". Rings carry skin weights, and
weights are blended across joints, so an elbow is one continuous surface that bends instead of
two boxes kissing.

Clothing is the same rings again, **inflated by a layer thickness**. A sleeve is literally "arm
rings from the shoulder to the elbow, plus 8 mm", so it inherits the arm's skinning and can't
tear at the joint.

**Polygon diet.** Every body part and garment remembers which rings it was cut from, so the
generator knows exactly which stretches are fully wrapped by a thicker layer (legs in trousers,
feet in boots, a shirt under a chestplate, a scalp under hair) and deletes them. Rings that are a
straight interpolation of their neighbours (within ~2 mm and 0.08 skin weight) are dropped, voxel
bits are true 12-triangle boxes with hard edges, small parts get fewer sides, and near-boxy
cross-sections get 8 sides instead of 12. Tests enforce the budget.

The viewer **renders the exported GLB**, not an in-memory approximation, so what you see is
what your engine gets.

## Commands

```bash
npm run dev                                       # the app
npm test                                          # 700+ tests: every style × theme and race validates clean, polygon budgets, hats/skirts enclose what they cover, feet on floor, animation sanity
npm run cli -- export blocky explorer 42 out/     # one character → GLB + recipe
npm run cli -- samples out/samples                # a sample per style
```

## Status (honest version)

| Area | State |
|---|---|
| Generation, styles, themes, sliders, presets | ✅ working |
| GLB export (skin, morphs, texture, clips, sockets, recipe in extras) | ✅ Khronos validator: 0 errors, 0 warnings on all 72 style×theme combos |
| Animations | ✅ procedural, checked with forward-kinematics tests and by eye |
| Godot import | ✅ confirmed by Tom: generated characters walking on Solitude's title screen (Godot 4, skinning + baked clips) |
| Unity / Unreal import | ⚠️ not yet verified inside those editors (not available in the build environment) |
| Fingers | ❌ mitten hands + thumb by design (low-poly budget) |
| Facial animation | ❌ the face is a static texture for now (blinking would be a nice next step) |
