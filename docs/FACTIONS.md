# Faction files (`.badfaction.json`)

A faction is a recipe for a whole group: what its members may wear, their colours, camo, skin and
hair, how tall they are, how many are women, and which roles it fields (each with its own weapons
and, optionally, its own kit). Every member generated from it is different but clearly belongs.

You can make one in the studio (**Faction → ➕ New**, or **✏️ Edit** on any faction: a built-in
opens as your own copy), or write the file by hand. **⬇ Save file** and **⬆ Load file** move
them between browsers, people and projects. The studio keeps your factions in this browser too.

## Example

See [`factions/bog_cultists.badfaction.json`](../factions/bog_cultists.badfaction.json).

```json
{
  "format": "badcharacters-faction",
  "version": 1,
  "id": "bog_cultists",
  "faction": {
    "label": "Bog cultists",
    "blurb": "Hoods, rags and bare feet.",
    "base": "peasant",
    "women": 0.5,
    "height": [1.55, 1.8],
    "slots": { "head": { "hood": 3, "none": 1 }, "feet": { "none": 1 } },
    "palette": ["#3a4a2a", "#4a3a2a"],
    "weaponStyles": [],
    "roles": [
      { "id": "cultist", "label": "Cultist", "weight": 5 },
      { "id": "priest", "label": "Bog priest", "weight": 1, "slots": { "prop": { "staff": 1 } } }
    ]
  }
}
```

## Fields

| Field | Required | Meaning |
|---|---|---|
| `label` | ✅ | the name |
| `blurb` | | one line shown in the studio |
| `base` | ✅ | the look it starts from: a theme id (`casual`, `peasant`, `knight`, `vietnam`, `modern`, `pirate`, `zombie`, …). Anything the faction doesn't set comes from here |
| `slots` | | per slot (`hair`, `beard`, `head`, `mask`, `top`, `bottom`, `legs`, `feet`, `hands`, `armor`, `belt`, `back`, `neck`, `prop`), which garment ids are allowed and how likely: `{ "hood": 3, "none": 1 }` = a hood three times out of four. A slot left out uses the base look's choice |
| `palette`, `accents` | | `#rrggbb` lists: main cloth colours and trims |
| `slotPalette` | | colours for one slot only: `{ "head": ["#d8c58a"] }` |
| `patterns` | | camo / fabric per slot, weighted: `{ "top": { "woodland": 2, "solid": 1 } }`. `{}` = plain cloth only |
| `skins`, `hairColors` | | `#rrggbb` lists to pick from (skins apply to humans; other races keep theirs) |
| `women` | | 0 … 1, the share of women |
| `height` | | `[min, max]` in metres for men; women are ~6 cm shorter |
| `weaponStyles` | | BadGun styles their guns are drawn from (`modern`, `ww1`, `ww2`, `vietnam`, `scifi`, `steampunk`, `fantasy`, `scrap`, `diesel`, `cyber`) |
| `roles` | ✅ | at least one: `id`, `label`, `weight` (how often it turns up), `weapons` (BadGun types: `rifle`, `smg`, `shotgun`, `sniper`, `lmg`, `pistol`, `crossbow`; empty = unarmed) and optional `slots` that replace the faction's for that role (an officer's cap, a gunner's bandolier) |

Garment ids are the keys of `GARMENTS` in [`src/core/recipe.ts`](../src/core/recipe.ts); the
editor shows them all by name. Theme ids are the keys of `THEMES` in the same file.

## Loading rules

- Unknown garments, patterns, slots, colours and weapon types are **dropped with a warning**, so a
  file from a newer version still loads in an older studio.
- No name, an unknown `base`, or no roles is an **error**: the file doesn't load.
- A loaded faction never replaces a built-in or one of yours silently: if the id is taken it gets
  a new one (`bog_cultists_2`).

## In code

```ts
import { parseFactionFile, registerFaction, factionMember, factionSquad } from './src/core/factions';

const r = parseFactionFile(text);              // { id, faction, errors, warnings }
if (r.faction) registerFaction(r.id!, r.faction);
const squad = factionSquad(42, r.id!, 'realistic', 6);   // recipes; generateCharacter() each
```
