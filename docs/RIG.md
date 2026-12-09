# BadCharacters rig & export contract

Everything a game engine needs to know about a `.glb` from BadCharacters.

## Space

| | |
|---|---|
| Units | metres |
| Up | +Y |
| Forward | +Z (the character looks down +Z) |
| Character's left | +X |
| Origin | between the feet, on the floor; soles sit exactly on y = 0 |
| Rest pose | T-pose (default) or A-pose (38° down), per recipe |

## Skeleton

25 joints, **named exactly like Unity's `HumanBodyBones`**, so Unity Humanoid, Godot's
`SkeletonProfileHumanoid`, Unreal's IK Retargeter and most retargeting tools map them
automatically:

```
Root
└─ Hips
   ├─ Spine ─ Chest ─ UpperChest ─┬─ Neck ─ Head
   │                              ├─ LeftShoulder ─ LeftUpperArm ─ LeftLowerArm ─ LeftHand ─ LeftThumbProximal
   │                              └─ RightShoulder ─ … (mirror)
   ├─ LeftUpperLeg ─ LeftLowerLeg ─ LeftFoot ─ LeftToes
   └─ RightUpperLeg ─ … (mirror)
```

- **Every bone's rest rotation is identity.** Bones are pure translations from their parent, so
  a bone's local rotation *is* its rotation away from the rest pose, expressed in world axes.
- `Root` stays at the origin and is never animated. Use it for root motion if you add your own.
- `Hips` carries the only translation channel (bob, crouch, jump height). Clips are in place, except
  the traversal clips (`Vault`, `ClimbOver`, `JumpForward`, `Dive`), whose hips travel; each one's `extras.travel`
  says where the hips end up (metres, +Z forward), so move your character controller by that much
  when the clip ends (or use root motion from `Hips`).

## Sockets

Plain child nodes (not skin joints) for attaching items at runtime:

| Socket | Parent bone | Where |
|---|---|---|
| `Socket_LeftHand`, `Socket_RightHand` | hands | centre of the grip |
| `Socket_HeadTop` | Head | crown, for hats you add yourself |
| `Socket_Back` | UpperChest | between the shoulder blades |
| `Socket_LeftHip`, `Socket_RightHip` | Hips | holster / sword positions |
| `Socket_LeftHand_Tool`, `Socket_RightHand_Tool` | hands | **oriented** tool mount: a shaft (sword, axe, staff, shovel, hammer, fishing rod) runs through the fist along the thumb. Tool +Z = toward its head / blade tip, +Y = the way the fingers point, origin in the palm. Every tool clip below keeps the tool on this axis |
| `Socket_LeftHand_Weapon`, `Socket_RightHand_Weapon` | hands | **oriented** weapon mount: parent a grip-origin weapon here (BadGun convention: origin on the trigger grip, +Z muzzle, +Y up) and it sits in the fist, barrel along the fingers, top along the thumb |

### Gear sockets (pouches, holsters, pads, lamps, patches)

35 more sockets sit **on the skin, 1 cm out** (snapped to the actual mesh of each style, so they fit
chibi, brick and realistic bodies alike). All share one orientation: **+Z points out of the body,
+Y points up the body** (toward the head, or up a limb toward the shoulder / hip). Model a pouch
with its back face on the XY plane and it sits flush. They're on the skin, not on the clothes:
push thick items (over a plate carrier, a coat) out along +Z a little.

| Socket | Parent bone | Typical use |
|---|---|---|
| `Socket_ChestCenter` | Chest | admin pouch, radio, badge |
| `Socket_LeftChest`, `Socket_RightChest` | UpperChest | chest pouches, knife, light, patches (angled 18° out) |
| `Socket_Belly` | Spine | front belt pouch, buckle items |
| `Socket_LeftBeltFront`, `Socket_RightBeltFront` | Hips | magazine / utility pouches on the belt (angled 28° out) |
| `Socket_LeftBeltSide`, `Socket_RightBeltSide` | Hips | holster, canteen, sword frog |
| `Socket_LeftBeltBack`, `Socket_RightBeltBack` | Hips | kidney pouches |
| `Socket_BeltBack` | Hips | butt pack |
| `Socket_BackUpper`, `Socket_BackLower` | UpperChest / Spine | backpack, shield, small of the back |
| `Socket_LeftBack`, `Socket_RightBack` | UpperChest | crossed swords, a rifle or quiver over one shoulder |
| `Socket_LeftShoulder`, `Socket_RightShoulder` | upper arms | shoulder patches, pauldrons |
| `Socket_LeftUpperArm`, `Socket_RightUpperArm` | upper arms | arm pouches, armbands |
| `Socket_LeftForearm`, `Socket_RightForearm` | lower arms | watch, wrist computer, bracer (back of the wrist) |
| `Socket_LeftThighOuter`, `Socket_RightThighOuter` | upper legs | drop-leg holster, thigh pouch |
| `Socket_LeftThighFront`, `Socket_RightThighFront` | upper legs | cargo pocket items, thigh rig |
| `Socket_LeftKnee`, `Socket_RightKnee` | lower legs | knee pads |
| `Socket_LeftShinOuter`, `Socket_RightShinOuter` | lower legs | shin guards, small pouch |
| `Socket_LeftAnkle`, `Socket_RightAnkle` | lower legs | ankle holster, boot knife |
| `Socket_LeftEar`, `Socket_RightEar` | Head | headset, ear defenders |
| `Socket_Forehead` | Head | head lamp, NVG mount, goggles |
| `Socket_HeadBack` | Head | helmet counterweight, strap |

Face and scalp sockets keep the **character's** axes (+Y up, +Z forward, no rotation), so hair,
beards and glasses are modelled the way they look on the character:

| Socket | Parent bone | Typical use |
|---|---|---|
| `Socket_Scalp` | Head | hair, wigs, hats you made |
| `Socket_Eyes` | Head | glasses, goggles, eye patch |
| `Socket_Mouth` | Head | pipe, cigar, whistle |
| `Socket_Chin` | Head | beards |

Your own models can also be attached in the studio and exported with the character: see [ATTACH.md](ATTACH.md).

## Mesh

- One skinned mesh, one primitive per material (`Skin`, `Face`, one per garment slot plus its accent).
- Up to 4 influences per vertex, weights normalised. Joint indices are `UNSIGNED_BYTE`.
- The body is built from closed, outward-facing lofts. Clothing is a set of shells that copy the
  body's skin weights ring-for-ring, so clothes bend exactly where the body bends.
- `Face` uses a 128×64 pixel-art texture with **NEAREST** filtering, wrapped cylindrically
  around the head (front of the face = u 0.5).
- Optional **morph targets** `Fat+`, `Fat-`, `Muscle+`, `Muscle-` (all default weight 0) let a
  game reshape the character at runtime without regenerating. Names are in `mesh.extras.targetNames`.
- **Polygon budget** (medium detail): 1.7k–4.0k triangles, median 2.7k. Low: 1.5k–2.8k.
  Geometry fully hidden under a thicker layer is never exported; cut edges stay tucked at least a
  quarter ring under the covering layer, which shares their skin weights, so they stay hidden in
  every pose. Voxel pieces (hair chunks, buckles, straps) are 12-triangle boxes with hard edges.
- Props (the staff) are part of the skinned mesh, 100 % weighted to `RightHand`, in their own
  `Prop_*` material, so you can hide them by material.

### Separate clothes (Export settings → Clothes)

Ticked, the file has one skinned mesh **per clothing slot** instead of one mesh: `Name_Body`, `Name_Top`,
`Name_Bottom`, `Name_Feet`, `Name_Head`, `Name_Hair`, `Name_Prop`… (each node's `extras.badcharacters.garment`
says which). They all share the one skin and the same Fat / Muscle shape keys, so they animate
together. The body underneath is kept **whole** (no hidden-surface culling), so a game can hide the
helmet node or swap the boots for another character's and nothing is missing underneath. Costs some
extra triangles.

### LODs (Export settings → LODs)

Two more skinned meshes on the same skin: `Name_LOD1` (fewer sides, coarser rings, ~60% triangles)
and `Name_LOD2` (4 sides, much coarser, small parts dropped, ~40%). The full mesh is then named
`Name_LOD0`. Each LOD node's `extras.badcharacters.lod` (and `triangles`) says which it is. LODs carry
no shape keys and are never split into separate clothes.

## Animation clips

| Clip | Loop | Notes |
|---|---|---|
| `Idle` | ✅ | 3 s breathing, weight shift, look-around |
| `Walk`, `Run` | ✅ | cycle length scales with leg length |
| `Jump` | ❌ | crouch → launch → land → recover, 1.3 s |
| `Wave`, `Punch` | ✅ | right hand |
| `Crouch`, `CrouchWalk` | ✅ | feet stay planted (hip drop solved from leg lengths) |
| `ClimbUp`, `ClimbDown` | ✅ | wall climb facing +Z; Down is Up played backwards |
| `ClimbLeft`, `ClimbRight` | ✅ | ledge shimmy |
| `RockClimbUp`, `RockClimbDown` | ✅ | rock wall, facing +Z: arms spread wide to holds, knees turned out, opposite hand and foot together; Down is Up backwards |
| `RockClimbLeft`, `RockClimbRight` | ✅ | traversing a rock wall sideways, spread wide |
| `LadderUp`, `LadderDown` | ✅ | hands on rungs; Down is Up backwards |
| `Swim` | ✅ | front crawl, body horizontal, flutter kick |
| `Craft` | ✅ | generic hammering at a bench |
| `BowShoot` | ✅ | bow in the left hand; drives `BowString` if exported |
| `CrossbowShoot` | ✅ | shouldered aim, recoil, lower to reload |
| `RifleAim`, `RifleReady` | ✅ | shouldered with breathing sway / low ready |
| `ZombieWalk` | ✅ | reaching arms, dragged left foot |
| `Sprint` | ✅ | flat-out run, stronger lean and arm drive |
| `Vault` | ❌ | two-handed vault over a waist-high obstacle (0.85 × hip height); `extras.travel` ≈ 1.5 × hip height forward |
| `ClimbOver` | ❌ | grab, pull up, kneel on top, drop down the far side of a wall ≈ 1.4 × hip height; `extras.travel` ≈ 1.35 × hip height |
| `JumpForward` | ❌ | standing long jump: crouch and arm swing, take off, tuck, land in a crouch and stand; `extras.travel` ≈ 1.35 m forward (scales with the legs); `extras.props.clears` = the obstacle height (m) it gets over |
| `JumpRunning` | ❌ | running jump over a gap or a low obstacle, one leg leading: take-off, flight, landing, back into the run. In place, like `Run` (the game keeps the speed) |
| `JumpHurdle` | ❌ | running hurdle jump: lead leg straight over, trail leg swung out to the side. In place, like `Run`; clears ≈ 0.8 × leg length (`extras.props.clears`) |
| `JumpNatural` | ❌ | **natural set**: a jump straight up with the legs out of step (one heel lifts first, one foot lands first), ballistic flight, a landing that soaks up the fall, and a small settle step. In place |
| `JumpForwardNatural` | ❌ | **natural set**: standing long jump: pre-swing, swing back, drive; legs swing forward in the air, heel-first landing, the back foot steps up to stand; `extras.travel` ≈ 1.35 × leg length |
| `IdleNatural` | ✅ | **natural set**: weight on one leg then the other (the hip drops and the knee relaxes on the free side), breathing, small looks around, arms hanging and swaying a beat behind. 8 s loop |
| `WalkNatural` | ✅ | **natural set**: heel strike, roll, toe-off; the hips rise over the standing leg and dip between steps (from the legs themselves), the pelvis drops and turns with the stride, arms swing a little late. In place; `extras.props.speed` = the ground speed it's made for (m/s) |
| `RunNatural` | ✅ | **natural set**: a real flight phase, the foot landing under the body, the heel kicking up behind, knees taking the weight. In place; `extras.props.speed` (m/s) |
| `LandNatural` | ❌ | **natural set**: landing from a drop of about a metre: feet first (right, then left), a deep absorb, arms out for balance, small steps back under the hips. Starts in the air; `extras.props.touchdown` = when the first foot lands (s) |
| `Slide` | ❌ | running slide: drop in, lead leg out, trailing hand down, get up. In place (the game drives the speed) |
| `Float` | ✅ | treading water upright; water line around the chest |
| `Dive` | ❌ | dive from an edge into water, head first; `extras.travel` goes forward and down |
| `SwimUnderwater` | ✅ | diver style: body flat, arms back along the sides, slow flutter kick |
| `Crawl` | ✅ | hands and knees; body pitch solved so straight arms reach the floor, hands placed by IK |
| `CrawlProne` | ✅ | army crawl on the belly: forearms on the floor, one knee drawn up along the floor at a time |
| `CarryBagIdle`, `CarryBagWalk` | ✅ | a bag in the right hand, arm straight, body leaning away from the weight |
| `CarryDuffleIdle`, `CarryDuffleWalk` | ✅ | a duffle over the right shoulder, hand on the strap |
| `CarryBoxIdle`, `CarryBoxWalk` | ✅ | a box ~0.4 × body unit wide held in front with both hands, leaning back; the walk is 25 % slower |
| `OpenDoor` | ❌ | door in front: hinge 0.45·u to the left, handle 0.8·u from the hinge at 0.56·H, door plane 0.42·u ahead. Reach (0–0.45 s), press the handle (0.45–0.6 s), push it open 30° (0.7–1.45 s), let go |
| `CloseDoor` | ❌ | `OpenDoor` backwards: reach the open door's handle, pull it shut, let go |
| `PunchLeft/Right` + `High/Mid/Low` | ❌ | from a guard, a straight punch to head / chest / belly height on the centre line, torso twisting into it; low punches dip the knees |
| `KickLeft/Right` + `High/Mid/Low` | ❌ | front kick: chamber, snap out, re-chamber; leaning back more for higher kicks |
| `FightStance` | ✅ | **fighting-game set**: orthodox guard (left foot and fist lead, body turned ~30°), bouncing on the balls of the feet with a little weave. Every Fight clip starts and ends on its first frame, so they chain |
| `FightJab` | ❌ | lead straight with a half step in, the rear heel pushing |
| `FightCross` | ❌ | rear straight: rear heel turns out, hips drive square, weight onto the front leg |
| `FightHook` | ❌ | lead hook: load, then hips and lead foot whip round together, elbow up, fist in from the side |
| `FightUppercut` | ❌ | rear uppercut: dip and turn onto the rear hip, drive up through the legs, fist rising palm-up |
| `FightFrontKick` | ❌ | rear-leg push kick to the belly: knee up, hips square, ball of the foot out, leaning back; re-chamber and set down |
| `FightRoundhouse` | ❌ | rear-leg roundhouse to the ribs: step out, lead foot pivots until its heel faces the target, hips turn over, leg swings round flat and snaps back; rear arm swings down against it. `extras.props.targetZ` / `targetY` = where the strikes land (m) |
| `SwordSlash`, `SwordOverhead`, `SwordThrust` | ❌ | one-handed sword in the right hand (tool socket), lunging; the free hand out for balance |
| `StaffThrust`, `StaffSwing`, `StaffOverhead` | ❌ | two hands on a staff (right near the middle, left toward the front end) |
| `AxeChop` | ✅ | two-handed, wind up over the right shoulder, chop into a tree at hip height front-left |
| `ShovelDig` | ✅ | foot on the blade, push in, pry, lift, toss to the right |
| `Saw` | ✅ | hand saw at bench height, the other hand holding the board |
| `Hammer` | ✅ | driving a nail into a wall at chest height, the other hand holding the nail |
| `Weld` | ✅ | crouched, torch in the right hand moving along a seam, left hand steadying it |
| `FishCast` | ❌ | two-handed cast: rod back over the shoulder, whip forward |
| `FishIdle`, `FishReel` | ✅ | rod held up, waiting; or reeling (left hand cranking beside the grip) |
| `RideIdle`, `RideWalk`, `RideTrot`, `RideGallop` | ✅ | astride a horse: thighs around a ~0.5 m barrel, feet in stirrups, hands on the reins. The Hips stay at their rest height (plus the gait's bounce): **put the character's origin `props.originBelowSaddleSeat` below the saddle's seat point**. Trot posts; gallop leans forward |
| `DriveCar` | ✅ | seated, origin = the floor under the driver, feet toward the pedals (right foot works the accelerator). Hands at ten-to-two on a wheel of radius 0.17·u, centre 0.36·u ahead of the chest, tilted 25° back; the hands follow the rim as it turns (±~35°) |
| `DriveCart` | ✅ | on a horse cart's bench (origin = the footboard), reins in hand, bumping along |
| `PushCart` | ✅ | walking behind a handcart, hands on a crossbar at waist height, leaning in |
| `SitDown`, `StandUp` | ❌ | onto / off a chair, feet staying where the character stood; the seat is **behind** the origin, centred under the seated Hips |
| `SitIdle` | ✅ | on a chair, hands resting on the thighs |
| `SitEat`, `SitDrink`, `SitType` | ✅ | at a table: spoon from a bowl to the mouth / cup up, sip, down / typing on a keyboard |
| `Eat`, `Drink` | ✅ | standing: something hand-held to the mouth, chewing / a bottle tipped up, head back |
| `Talk` | ✅ | standing, hand gestures and nods |
| `SitGround` | ✅ | cross-legged on the floor, hands on the knees |
| `Sleep` | ✅ | lying on the back (head toward −Z), breathing, arms by the sides |
| `DeathForward`, `DeathBackward`, `DeathLeft`, `DeathRight` | ❌ | knees buckle, the body tips over around the feet (gravity speeds it up), a small bounce, ends lying flat on the front / back / side |
| `DeathCrumple` | ❌ | knees give way, kneels, slumps, topples onto its side |
| `DeathHeadshot` | ❌ | head snaps back, the body goes rigid and falls backward |
| `WalkBackward`, `CrouchWalkBackward` | ✅ | walking / crouch-walking backward, in place |
| `StrafeLeft`, `StrafeRight`, `CrouchStrafeLeft`, `CrouchStrafeRight` | ✅ | side-stepping, standing or crouched, in place |
| `TurnLeft90`, `TurnRight90`, `Turn180` | ❌ | turning on the spot with two small steps; the hips end rotated by `extras.props.turnDeg` (rotate the character by that much when the clip ends) |
| `CrossArms`, `Listen`, `HandsInPockets`, `HandsInPocketsWalk`, `LeanWall` | ✅ | idles: arms folded (Listen nods), hands in the front pockets (also walking), leaning back on a wall (`wallBehindZ`) |
| `Point`, `Shrug`, `Stretch`, `Yawn`, `CheckWatch`, `KnockDoor` | ❌ | one-off gestures (KnockDoor: a door `doorAheadZ` ahead) |
| `Clap`, `ScratchHead`, `PhoneCall`, `PhoneText`, `Read` | ✅ | looping gestures |
| `Upper_*` | per source | **upper-body layers** (Export settings → Layers): the spine and everything above it only, no hips, for Wave, Talk, Eat, Drink, Point, Shrug, Clap, CrossArms, Listen, HandsInPockets, ScratchHead, CheckWatch, Yawn, PhoneCall, PhoneText, Read, KnockDoor, CarryBag/Duffle/Box idle, CarryLantern, Rifle/Pistol aim and ready, BowShoot, CrossbowShoot, Punch. In Godot, blend one over Walk/Run with an AnimationTree filter (or a Blend2 node with the upper-body bones filtered); `extras.layer` is `"upper"` |
| `GetUpFromBack` | ❌ | from lying on the back (where `DeathBackward` / `DeathHeadshot` end): sit up on the hands, tuck the feet, squat, stand. Blend a face-up ragdoll into it |
| `GetUpFromFront` | ❌ | from lying face down (where `DeathForward` ends): push up to hands and knees, kneel, one foot forward, stand |
| `HitHeadFront/Back`, `HitTorsoFront/Back`, `HitArmLeft/Right`, `HitLegLeft/Right` | ❌ | 0.75 s jolts from the side that was hit, starting and ending exactly at `Idle`, so they can interrupt anything (play as a one-shot, or as an additive) |
| `SweepOar`, `SweepOarHold` | ✅ | steering a raft with a long sweep oar: facing the crutch, both hands overhand on the handle, walking it left and right (Hold: small corrections) |
| `PoleRaft` | ✅ | poling on the right of the deck: plant forward to the bed, push back hand under hand, lift, swing forward. In place: the bed point slides back under the character |
| `DropAnchor` | ❌ | an anchor stone held in both hands: dip, swing, throw forward over the side; release at `releaseTime` |
| `RaiseAnchor` | ✅ | hauling the anchor rope up hand over hand, rope coming up over the edge in front |
| `ClimbOutOfWater` | ❌ | treading water at a deck edge → hands on deck, press up, knee up, stand. Origin = the feet at the start; ends standing `travel` away, on the deck |
| `CarryLantern`, `CarryLanternWalk` | ✅ | a lantern held up by its bail in the left hand, out in front at shoulder height (also an upper-body layer) |
| `WalkOld`, `WalkTired`, `WalkInjured`, `WalkSneak`, `WalkDrunk`, `WalkConfident`, `WalkHeavy`, `WalkScared`, `WalkHappy`, `WalkSad` | ✅ | **walk moods**: the character's own walk with a personality on top (stooped and shuffling, head down, a limp on the right leg, crouched and looking around, weaving, chest out and swaggering, rolling and wide, hunched and quick, bouncy, slow and droopy). In place; `extras.props.speedScale` = how fast it walks compared to `Walk` (move the character that much slower / faster) |
| `IdleOld`, `IdleTired`, `IdleNervous`, `IdleConfident`, `IdleDrunk`, `IdleSad` | ✅ | idles to match the moods |
| `LedgeHang`, `LedgeShimmyLeft`, `LedgeShimmyRight` | ✅ | hanging from a ledge by the hands; shimmying hand over hand (in place, `speed` in extras). **Origin = the ledge edge** (top surface at the wall face); the character hangs on the −Z side facing the wall (+Z) |
| `LedgeClimbUp`, `LedgeClimbDown` | ❌ | mantle up from the hang (pull, lean over, foot up, crouch, stand `endsStandingAt` on top) and the reverse (start standing on top with your back to the drop) |
| `LedgeLetGo`, `LedgeGrab` | ❌ | let go of the ledge into a fall / catch it while falling (starts 0.35·H below the hang) |
| `Fall`, `FallLand` | ✅ / ❌ | falling (arms up, legs bicycling, in place) and landing in a deep crouch, then standing |
| `DropDown` | ❌ | step off a drop of `dropHeight` (about hip height), fall, land `landsAt` ahead and below |
| `WallHugFront`, `WallHugFrontLeft`, `WallHugFrontRight` | ✅ | facing a wall (`wallAhead`), palms flat on it, looking along it; side-stepping left / right (in place, `speed`): narrow ledges |
| `WallHugBack`, `WallHugBackLeft`, `WallHugBackRight` | ✅ | back to a wall (`wallBehind`), palms on it behind, edging sideways |
| `CorpseFaceDown`, `CorpseOnBack`, `CorpseOnSide` | ✅ | **dead crew**: still bodies, the last frame of `DeathForward` / `DeathBackward` / `DeathLeft` held |
| `CorpseSlumpedWall`, `CorpseSlumpedDesk`, `CorpseCurled`, `CorpseFloating` | ✅ | sitting slumped against a wall (`wallBehind`), slumped over a desk in a chair, curled on the side, drifting limp in water (slow loop, centred on the hips) |
| `EnterCarFromLeft`, `ExitCarFromLeft`, `EnterCarFromRight`, `ExitCarFromRight` | ❌ | in and out of a car through the door: FromLeft = standing on the car's left, the seat to your right (a left-hand-drive driver); FromRight mirrored. Ends seated at `seatHips` (then `DriveCar`); `carFloorAbove`, `roofEdge` in extras |
| `OpenTrunk`, `SearchTrunk`, `CloseTrunk` | ❌ / ✅ / ❌ | behind a car: lift the lid (`latchHeight` → `lidOpenHeight`), rummage leaning in, pull it shut |
| `SearchLow`, `SearchHigh` | ✅ | kneeling at a crate / bag / body on the floor; standing at a shelf |
| `PourCan`, `PullStartCord` | ❌ | pour from a fuel can into a filler (`fillerHeight`); two pulls on a generator / outboard cord |
| `FillBottle` | ❌ | kneel at water, dip a bottle, lift it |
| `BandageArm`, `BandageLeg` | ✅ | wrapping the left forearm (standing) / the left shin (kneeling) |
| `StirPot`, `WarmHands`, `CatchBreath` | ✅ | squatting by a campfire stirring a pot / warming the hands; bent over, hands on the knees, panting |
| `ProneIdle` | ✅ | lying face down, propped on the elbows, chin up (the base for prone aiming) |
| `Surrender`, `SurrenderIdle`, `SurrenderKneel`, `SurrenderKneelIdle` | ❌ / ✅ / ❌ / ✅ | hands up (raise them, then hold, nervous); down onto the knees, hands behind the head (go down, then hold) |
| `RestPose` | ✅ | the bind pose |

**Arm / leg spread** (Body shape → Arm spread, Leg spread, or ↔ Auto-fit): wide bodies would have
hanging arms and walking legs pass through them, so the upper arms / thighs swing out to the sides
in every clip, as much as the limb is hanging (raised arms and seated thighs are left alone). Clips
where the hands or feet are placed on something (guns, tools, wheels, chairs, saddles, doors,
ladders) are never changed, so their grips stay exact. Auto-fit measures the body: hanging elbows
clear the waist and belly, hands clear the hips, knees and inner thighs clear each other (arms up to
30°, legs up to 9°). At 0 the clips are exactly as built.

**Planted feet** (Export settings → Plant feet, on by default; `--free-feet` in the CLI turns it off):
in every clip where the feet are meant to stay put (idles, gestures, aiming, tools, carrying,
sitting…), both feet are pinned exactly where they start and the knees take up the hips' sway and
breathing, so nothing slides. Clips that move the feet on purpose (walks, runs, turns, kicks,
climbs, ledges, falls, deaths, hits) are left exactly as they are. Off = the clips as they were.

**Body twist** (Export settings → Body twist, on by default; `--no-twist` in the CLI turns it off):
in work and fighting clips (axe, shovel, saw, hammer, pull-start cord, sword, staff, punches, bow,
fishing cast, raising the anchor, stirring, pouring, searching high) the hips and torso turn toward
what the hands are doing, up to 14° (the hips take about a third, the spine the rest, the head turns
partly back to keep the eyes on the work). The turn follows how the hands MOVE during the clip, not
where they are on average. Hands and feet are then put back exactly where they were (arm and leg IK,
within a few millimetres), and if an arm would have to over-stretch the turn backs off, so tools,
grips and footing are unchanged. The list and amounts are `TWIST_CLIPS` in `src/core/twist.ts`;
every other clip is untouched. Walks and runs already counter-rotate hips and shoulders in the gait
itself. Off = the clips as they were.

**Arm room** (Animations panel → Fixes → Arm room, on by default; `--no-arm-room` in the CLI turns it
off): the tool and fighting clips (punches, kicks, sword, staff, axe, shovel, saw, hammer, welding,
fishing) and the gestures and everyday actions (eating, drinking, talking, pointing, shrugging,
checking a watch, knocking, the phone, pockets, crossed arms, reading…), and boats and carrying
(oar, pole, anchor, climbing out of the water, the lantern, bag, duffle, box, doors) keep the arms
out of the body as it really is. The torso is measured from the character's own mesh (clothes, armour, belly and the
Boxy style's corners included; `src/core/torso.ts`), sliced by height from the hips to the shoulders
and blended smoothly between slices. Then:

- a hand that would land inside the body comes out to its surface (both hands together on a shaft,
  so the tool stays in both);
- the elbow bends toward the body's surface normal as much as the arm would sink (a smooth blend,
  so no pops; an arm reaching straight out over the body lifts its elbow instead);
- a few key poses are held a little further out (sword follow-through, staff and axe swings,
  fishing, talking), hands rising to the face keep their elbows out to the side, and one-handed
  gestures start from where the hand really hangs;
- hands holding something fixed in the world (the oar in its lock, the pole on the riverbed, the
  deck when climbing out) never move: there only the elbows get room, and poling turns the body a
  little further toward the pole;
- Body twist re-places the arms with the same rule.

An arm hanging beside the chest touches it under the armpit: that is how bodies look, so arm room
only acts on sinking beyond what standing still does. Left as they were: Stretch (arms overhead) and
sitting down / standing up (hands on the thighs). Measured as depth beyond standing still, summed
over each group, the arms sink well under half as much as before on realistic, fat, blocky and boxy
bodies; punches, kicks, sword thrusts and overheads, hammering, eating, drinking and reading come
out clear; elbows move about as fast as before (no snapping). Off = the clips exactly as they were.

Baked at 30 fps, `LINEAR` interpolation, then **keyframe-reduced** (keys that linear interpolation
reproduces within 0.15° / 0.5 mm are dropped; first and last keys always kept so loops stay
seamless). Rotation channels on every bone, `Hips` translation, and a `BowString` translation track
in every clip when that bone exists. Each animation's `extras.loop` says whether it loops.
Hunched races (goblins, gremlins, mutants) bake their posture into every clip.

**Props are animation-independent.** Hand props are not exported unless the recipe has
`mesh.exportProps: true`; every clip is always exported. Attach your own weapons to
`Socket_LeftHand` / `Socket_RightHand`.

## Metadata

`scenes[0].extras.badcharacters` holds the schema version, axis conventions, the humanoid bone
map, socket names, morph target names, clip list, and **the full recipe**, so any exported GLB
can be turned back into an editable character.

## Engine notes

- **Unity**: import the GLB with glTFast or UnityGLTF, set the rig to Humanoid. The bone names
  auto-map. Enable *Loop Time* on the looping clips if your importer doesn't read `extras.loop`.
- **Godot 4**: drag in the GLB. In the import dock, use a `BoneMap` with the Humanoid profile
  (auto-fills from these names) for retargeting. Set loop mode on the looping clips.
- **Unreal 5**: import the GLB through Interchange. For retargeting, create an IK Rig on the
  skeleton; the chains follow the standard humanoid layout.
- **Blender**: File → Import → glTF 2.0. Shape keys show up under Object Data → Shape Keys.

Honest status: the files pass the Khronos glTF validator with zero errors and warnings, and
load and animate in three.js (the viewer renders the exported GLB itself). **Godot 4: confirmed**
by Tom, with generated characters walking on Solitude's title screen (skinning and baked clips
intact). Unity and Unreal have not been tried yet; please report anything odd.

## Auto-rigged imports (🦴 Rig my model)

An imported GLB rigged in the app follows the same contract as a generated character: the same 25
bones, names, identity rest rotations, sockets and clips. Differences:

- Geometry is baked into world space (a skinned mesh's own node transform is ignored by the glTF
  spec), scaled to the chosen height, turned to face +Z, centred, feet on y = 0.
- Materials, textures, images, samplers and morph targets are carried over unchanged. Any skin or
  animations the file already had are replaced.
- `ThumbProximal` exists but owns no vertices (the hand bone takes the whole hand).
- The bind pose is the model's own pose (`RestPose` shows it). Every other clip is **retargeted**:
  legs are straightened under the hips and arms aligned to the shoulder line before the motion is
  applied, so a model built in an A-pose stance with its feet apart doesn't waddle. Hips rise a
  little to keep the straightened feet on the floor; hip joints sit where the thighs start.
- `scenes[0].extras.badcharacters.source` is `"auto-rigged import"` and `markers` holds the joint
  markers used, so a rig can be reproduced.

## Weapons (BadGun)

A recipe can carry `weapon: { archetype, style, seed, embed }`, a procedural weapon from
[BadGun](https://github.com/badsadcode/BadGun) (vendored as a git submodule in `vendor/BadGun`).
The weapon's own sockets drive the character:

| BadGun socket | Used for |
|---|---|
| `SOCKET_Hand_Grip` (origin) | trigger hand: lands on `Socket_RightHand_Weapon` |
| `SOCKET_Hand_Support` | support hand (palm), by two-bone IK every frame; on long guns it slides back along the handguard if the arm can't reach |
| `SOCKET_Shoulder` | stock butt, placed in the right shoulder pocket |

Clips fitted to that exact weapon (both hands on it, every frame):

| Weapon | Clips |
|---|---|
| rifle, SMG, shotgun, sniper, LMG, crossbow | `RifleAim` (shouldered, bladed stance, cheek down), `RifleReady` (low ready), `RifleReadyWalk`, `RifleRun` (low ready), `RifleSprint` (high port across the chest), `RifleCrawl` (prone, gun ahead of the face), `RifleCrouchReady`, `RifleCrouchAim`, `RifleCrouchWalk`, `RifleCrouchWalkAim` (crouched; the gun stays level while the body leans), `RifleProneAim` (lying on the elbows, stock in the shoulder, level along the ground) (RifleAim / RifleReady replace the generic ones) |
| pistol | `PistolAim` (two-handed, arms out), `PistolReady` (low and close), `PistolReadyWalk`, `PistolRun`, `PistolSprint` (one-handed, gun tucked muzzle-down, the free arm pumps), `PistolCrouchReady`, `PistolCrouchAim`, `PistolCrouchWalk`, `PistolCrouchWalkAim`, `PistolProneAim` |

With `embed: true` the weapon GLB is merged into the character's: a node `Weapon_<name>` under the
`RightHand` bone (a rigid attachment, no skinning), its materials untouched, and its own clips
(Fire, Reload, Cycle…) as `Weapon_Fire`, `Weapon_Reload`… which animate only the gun's parts, so
play them on top of the character's clip. Without `embed`, attach your own copy of the weapon to
`Socket_RightHand_Weapon`; the fitted clips are exported either way.
`scenes[0].extras.badcharacters.weapon` records the BadGun recipe and a playground link.

## Clip props

Clips that assume furniture or objects write their measurements (metres, character space: origin
on the floor between the feet, +Z forward) into the animation's `extras.props`, so you can place the
chair, table, door, wheel or saddle without guessing:

| Clip | `extras.props` |
|---|---|
| `SitDown`, `StandUp`, `SitIdle` | `seatHeight`, `seatCentreZ` (negative: behind the origin), `feetAt` |
| `SitEat`, `SitDrink`, `SitType` | the above + `tableHeight`, `tableEdgeZ`, and `bowlZ` / `cupZ` / `keyboardZ` |
| `OpenDoor`, `CloseDoor` | `hinge` [x, y, z], `handleFromHinge`, `handleHeight`, `openDeg`, `pushStart`/`pushEnd` (s), `pullStart`/`pullEnd` (s) |
| `DriveCar` | `wheelCentreAboveHips`, `wheelAheadOfChest`, `wheelRadius`, `wheelTiltDeg`, `seatedHipsAboveFloor` |
| `Ride*` | `hipsAboveSaddleSeat`, `originBelowSaddleSeat`, `barrelWidth` |
| `SitGround`, `Sleep` | `seatHeight: 0` / `hipsAboveFloor` |
| `TurnLeft90`, `TurnRight90`, `Turn180` | `turnDeg` |
| `SweepOar*` | `handle`, `pivot` (the crutch) [x, y, z], `slope` (rad, handle above pivot), `sweepDeg` |
| `PoleRaft` | `poleSide`, `poleX`, `bedDepthBelowDeck`, `poleLength` |
| `DropAnchor` | `releaseTime` (s), `releaseAt` [x, y, z], `throwVelocity` [x, y, z] m/s |
| `RaiseAnchor` | `ropeFrom` [x, y, z] (where the rope comes up), `ropeEdgeAhead` |
| `ClimbOutOfWater` | `deckAbove` (deck top above the start origin), `edgeAhead` (deck edge, +Z) |
| `CarryLantern*` | `lanternDrop`, `hand`, `hangs`: hang the lantern under `Socket_LeftHand_Tool` |
| `Death*` | `endsLying` (front / back / side), `bodyThickness`: hand over to a ragdoll at the end, or leave the body |

## The natural set

Clips whose names end in `Natural` are newer, more lifelike versions of existing clips. The
originals stay exactly as they were, so pick whichever suits the game. They are built differently
(`src/core/natural.ts`):

- **Flowing keys.** Motion passes through its keyframes on a monotone cubic spline instead of
  easing to a stop at each one (which is what makes keyed motion look robotic), and never
  overshoots, so a foot keyed on the floor stays on it.
- **Each foot on its own timeline.** Where it is, how it is pitched, when it leaves the floor and
  when it lands. The legs are then solved with IK, so the two legs move at their own pace, a
  planted foot never slides or sinks, and a foot rolls over its ball (push-off) or its heel
  (heel strike) like a real one.
- **Physics where it shows.** Flight follows a real ballistic arc for its air time, and landings
  absorb over the distance the landing speed needs.
- **Hips that ride on the legs.** In walks, runs and idles the hips find their own height from
  where the planted feet are, so the body rises over the standing leg and dips between steps
  the way legs really move it, instead of bobbing on a sine wave.
- **Feet that don't skate.** In the in-place walk and run, a planted foot slides back at exactly
  the clip's ground speed (`extras.props.speed`); move the character at that speed and the feet
  stay still on the ground.
- **Small asymmetries.** The hips, spine, head and each arm have their own timelines, slightly
  out of step.

## The soccer set

Right-footed, facing +Z, in the **Sports** category, built on the natural toolkit (IK feet that don't
skate or sink, hips riding on the legs). Clips that touch the ball export `extras.props.ballAt`
(the ball's centre in metres from where the clip starts) and `extras.props.ballTime` (seconds), so
the game can put the ball exactly there; clips that move the player report `extras.travel`.
Loops are in place like `Run`, with `extras.props.speed` (m/s).

| Clip | Loop | What it is |
|---|---|---|
| `SoccerIdle` | ✅ | ready on the balls of the feet, weight shifting, eyes up |
| `SoccerJog`, `SoccerSprint` | ✅ | footballer's gaits (sprint leans further, longer stride) |
| `SoccerDribble` | ✅ | jog with the ball close, head down; the right foot pushes it on every stride (`touchEvery`) |
| `SoccerBackpedal` | ✅ | running backwards on the toes, leaning forward |
| `SoccerShuffleLeft`, `SoccerShuffleRight` | ✅ | side-steps, low, feet never crossing |
| `SoccerPass` | ❌ | step in beside the ball, inside of the foot, short swing |
| `SoccerShot` | ❌ | laces through the ball, full backswing and high follow-through, landing on the kicking foot |
| `SoccerChip` | ❌ | a stab under the ball, short follow-through, leaning back |
| `SoccerCross` | ❌ | long lofted ball: leaning back, the leg wrapping across the body |
| `SoccerVolley` | ❌ | ball at knee height, struck from the side, leaning away |
| `SoccerHeader` | ❌ | arch back, snap the forehead through the ball |
| `SoccerJumpHeader` | ❌ | two-footed leap, arched at the top, heading at the peak, elbows out |
| `SoccerTrapFoot` | ❌ | the foot rises to a dropping ball and gives with it |
| `SoccerTrapChest` | ❌ | lean back, arms wide, take it on the chest, let it drop with a turn |
| `SoccerThrowIn` | ❌ | ball behind the head, step, arch and whip; both feet stay on the ground |
| `SoccerTackle` | ❌ | lunging block with the inside of the foot |
| `SoccerSlideTackle` | ❌ | two steps, drop onto the hip and slide, leg out along the ground, then get up |
| `SoccerCelebrate` | ❌ | leap with both fists up, two fist pumps, arms out wide |
| `GKReady` | ✅ | keeper's stance: wide, low, on the toes, hands up in front |
| `GKDiveLeft`, `GKDiveRight` | ❌ | a step and a full-length dive, arms stretched; ends lying on the side |
| `GKCatchHigh` | ❌ | hop, hands up in a W behind the ball, pull it into the chest |
| `GKCatchLow` | ❌ | drop low, scoop the ball up the forearms into the chest |
| `GKPunt` | ❌ | ball held out, step, drop it and volley it from the hands (`ballDropped` = when it's let go) |
| `GKThrow` | ❌ | overarm throw: ball cocked back in the right hand, step, whip it over the top |

## The RPG set

In the **RPG** category, built on the natural toolkit. Weapons are held with the same convention as
the other tool clips, so a sword, shield or greatsword attached to `Socket_RightHand_Tool` /
`Socket_LeftHand_Tool` sits right: a blade (or a shield's handle) runs along the thumb (+Z of the
tool), the fingers wrap along +Y. Sword in the right hand, shield on the left arm, left foot leading.
Strikes export `extras.props.hitTime` (or `hitTimes`), blocks `impactTime`, spells `castTime`.

| Clip | Loop | What it is |
|---|---|---|
| `RpgTalk` | ✅ | everyday talking: palms open on the points, small nods, weight shifting |
| `RpgTalkAnimated` | ✅ | telling a story: both hands busy, a "this big!", a point, leaning in |
| `RpgArgue` | ✅ | leaning in, chopping the air, fist into palm, a shake of the head |
| `RpgListen` | ✅ | hands loosely together in front, attentive nods |
| `RpgNodYes`, `RpgShakeNo` | ❌ | a clear nod / head shake |
| `RpgBow` | ❌ | a courteous bow, hand to the chest |
| `RpgThink` | ✅ | hand on the chin, arm across |
| `RpgLaugh` | ❌ | head back, shoulders bouncing, bending over, hand to the belly |
| `RpgThreaten` | ❌ | step in, fist raised and shaken, back off |
| `RpgSwordReady` | ✅ | sword-and-shield guard |
| `RpgSwordSlash`, `RpgSwordBackslash` | ❌ | forehand / backhand cuts: step in, hips turning into the cut |
| `RpgSwordOverhead` | ❌ | blade up and back, step in, straight down |
| `RpgSwordThrust` | ❌ | point down to the target, lunge, extend |
| `RpgShieldBlock` | ❌ | shield up, brace, rocked back by the hit, lower |
| `RpgShieldBash` | ❌ | step in behind the shield and drive it out |
| `RpgSwordCombo` | ❌ | slash, backslash, thrust, stepping forward (`extras.travel`) |
| `RpgGreatswordReady` | ✅ | two-handed guard (right hand on top of the grip) |
| `RpgGreatswordOverhead`, `RpgGreatswordSweep`, `RpgGreatswordRising` | ❌ | a heavy chop, a full horizontal sweep with the feet pivoting, a rising slash from low |
| `RpgCastBolt` | ❌ | gather the hand back, thrust it out palm first |
| `RpgCastArea` | ❌ | both hands rise overhead, then slam down to the ground |
| `RpgChannel` | ✅ | both hands forward, holding a spell |
| `RpgHeal` | ❌ | hands raised to the sky, then to the chest |
| `RpgDodgeBack`, `RpgDodgeLeft`, `RpgDodgeRight` | ❌ | quick hops out of the way, landing ready (`extras.travel`) |

