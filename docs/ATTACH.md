# Your own models on a character

**My models → ＋ Add a model (.glb)** puts anything you made on the character: hair, a beard, a hat,
glasses, a mask, pouches, armour plates, a coat, a cape. It follows every animation and goes into
the exported GLB (one file for Godot / Blender / Unity).

## How to make one

1. Export a character from the studio (**Export GLB**) and import it into Blender.
2. Model your piece **around it, in place**: same scale (metres), the character faces +Z
   (Blender's −Y after the glTF importer converts axes; it does this for you on export).
3. Export **only your piece** as `.glb` (File → Export → glTF 2.0, "Selected objects").
4. In the studio: **＋ Add a model**. It lands where you made it.

Materials and textures come along as they are.

## Three ways to follow the body

| How | What happens | Good for |
|---|---|---|
| **Follow a bone (made in place)** | rigid; stays exactly where you modelled it and moves with the bone you pick | hair, beards, hats, masks, helmets, earrings, shoulder pads |
| **On a socket** | rigid; the model's **origin** goes on the socket | items modelled at the origin: pouches, holsters, glasses, a pipe, a lamp |
| **Wear it (bends with the body)** | skinned: every vertex copies the skin weights of the nearest points of the character, so it bends at the elbows, knees and waist like the built-in clothes | coats, trousers, capes, long hair down the back, a skirt |

The studio guesses one when you add a model: something covering a lot of the body is worn, something
sitting at the origin goes on a socket, anything else follows the nearest bone. Change it any time.

**Move / Turn / Size** nudge it into place (double-click a label to reset it). Rigid models move live
while you drag; the character rebuilds when you let go, so what you see is what exports.

### Sockets for the face and head

`Socket_Scalp`, `Socket_Eyes`, `Socket_Mouth` and `Socket_Chin` sit on the head surface and keep the
**character's own axes** (+Y up, +Z forward), so hair, glasses, pipes and beards are modelled the way
they look on the character. `Socket_Forehead`, the ears and `Socket_HeadBack` are there too, along
with the 35 body sockets (see [RIG.md](RIG.md)).

## Worn items: tips

- Give a worn item enough vertices along anything that bends (a sleeve needs edge loops at the
  elbow), just as you would for any skinned mesh.
- Keep it a little outside the body: it's weighted to whatever is nearest, so a sleeve that dips
  inside the torso picks up torso weights.
- It doesn't follow the Fat / Muscle shape keys.

## Where models are kept

Added models are stored in this browser (IndexedDB) and the character recipe refers to them by id,
so they survive a reload. On another computer, add the `.glb` again: a character that uses a model
this browser doesn't have shows it as **⚠ missing**, and exports without it.

## In code

```ts
import { registerAsset, defaultAttachment } from './src/core/attach';
const id = registerAsset(bytes, 'tophat');
recipe.attachments = [defaultAttachment(id, 'tophat', 'bone', 'Head')];
exportGlb(generateCharacter(recipe));   // the hat is in the file
```
