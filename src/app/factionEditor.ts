/**
 * The faction editor: a dialog that edits a faction as plain data (the same object a
 * `.badfaction.json` file holds). Every change re-rolls a preview squad in the viewport, so you
 * see the faction while you build it. Custom factions are kept in this browser and can be
 * exported / imported as files.
 */
import { Faction, FACTIONS, FactionRole, factionSquad, freeFactionId, isCustomFaction, registerFaction, unregisterFaction, validateFaction } from '../core/factions';
import { GARMENTS, SKIN_TONES, SlotId, SLOTS, StyleId, THEMES } from '../core/recipe';
import { PATTERNS } from '../core/patterns';
import type { CharacterRecipe } from '../core/recipe';
import { WEAPON_ARCHETYPES, WEAPON_STYLES } from '../weapons/badgun';

const STORE = 'bc.factions';
const DRAFT = '__draft';

const SLOT_LABEL: Record<SlotId, string> = {
  hair: 'Hair', beard: 'Beard', head: 'Headwear', mask: 'Mask', top: 'Top', bottom: 'Bottom', legs: 'Legwear', feet: 'Feet',
  hands: 'Hands', armor: 'Armour / rig', belt: 'Belt', back: 'Back', neck: 'Neck', prop: 'Hand prop',
};
const CAMO_SLOTS: SlotId[] = ['head', 'top', 'bottom', 'armor', 'back', 'neck', 'legs'];
const WEAPON_LABEL = (a: string) => (a === 'smg' ? 'SMG' : a === 'lmg' ? 'LMG' : a[0].toUpperCase() + a.slice(1));

/** custom factions saved in this browser */
export function loadSavedFactions(): string[] {
  let map: Record<string, unknown> = {};
  try {
    map = JSON.parse(localStorage.getItem(STORE) ?? '{}');
  } catch {
    /* private mode or junk: nothing saved */
  }
  const ids: string[] = [];
  for (const [id, f] of Object.entries(map)) {
    const v = validateFaction(f, { weaponStyles: WEAPON_STYLES });
    if (v.faction && !FACTIONS[id]) {
      registerFaction(id, v.faction);
      ids.push(id);
    }
  }
  return ids;
}
function persist() {
  const map: Record<string, Faction> = {};
  for (const id of Object.keys(FACTIONS)) if (isCustomFaction(id) && id !== DRAFT) map[id] = FACTIONS[id];
  try {
    localStorage.setItem(STORE, JSON.stringify(map));
  } catch {
    /* private mode: the faction lives until the tab closes; export it to keep it */
  }
}
export function deleteSavedFaction(id: string) {
  unregisterFaction(id);
  persist();
}
export function saveFaction(id: string, f: Faction) {
  registerFaction(id, f);
  persist();
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface EditorHooks {
  /** show these recipes in the viewport */
  preview: (list: CharacterRecipe[]) => void;
  style: () => StyleId;
  /** saved: the faction list changed, select this id */
  saved: (id: string) => void;
  deleted: (id: string) => void;
  toast: (msg: string) => void;
}

/**
 * Open the editor on a faction. A built-in opens as a copy ("My …"), saved under a new id; a
 * custom faction is edited in place. No id = a new faction from scratch.
 */
export function openFactionEditor(startId: string | undefined, hooks: EditorHooks) {
  const builtin = !!startId && !isCustomFaction(startId);
  let id = startId && !builtin ? startId : undefined;
  const f: Faction = startId && FACTIONS[startId]
    ? clone(FACTIONS[startId])
    : { label: 'New faction', blurb: '', base: 'casual', women: 0.5, weaponStyles: [], roles: [{ id: 'member', label: 'Member', weight: 1 }] };
  if (builtin) f.label = `My ${FACTIONS[startId!].label}`;
  /** what the ↺ buttons go back to: the faction as it was when the editor opened */
  const women0 = f.women;

  const dlg = document.createElement('dialog');
  dlg.className = 'feditor';
  document.body.appendChild(dlg);
  let seed = Math.floor(Math.random() * 1e6);
  let timer = 0;
  const preview = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const v = validateFaction(f, { weaponStyles: WEAPON_STYLES });
      if (!v.faction) return;
      FACTIONS[DRAFT] = v.faction;
      try {
        hooks.preview(factionSquad(seed, DRAFT, hooks.style(), 6));
      } finally {
        delete FACTIONS[DRAFT];
      }
    }, 250);
  };
  const changed = () => {
    render();
    preview();
  };

  // ── small builders
  const chipW = (label: string, w: number, onCycle: (w: number) => void, title = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `fchip${w > 0 ? ' on' : ''}`;
    b.title = title || 'click: more likely (1 → 2 → 3 → off) · right-click: off';
    b.innerHTML = `${esc(label)}${w > 1 ? `<small>×${w}</small>` : ''}`;
    b.addEventListener('click', () => onCycle(w >= 3 ? 0 : w + 1));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      onCycle(0);
    });
    return b;
  };
  const colours = (list: string[] | undefined, set: (l: string[] | undefined) => void, fallback: string) => {
    const wrap = document.createElement('div');
    wrap.className = 'fswatches';
    for (const [i, c] of (list ?? []).entries()) {
      const s = document.createElement('label');
      s.className = 'fsw';
      s.style.background = c;
      s.title = `${c} · click to change, right-click to remove`;
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.value = c;
      inp.addEventListener('change', () => {
        const l = [...list!];
        l[i] = inp.value;
        set(l);
        changed();
      });
      s.appendChild(inp);
      s.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const l = list!.filter((_, k) => k !== i);
        set(l.length ? l : undefined);
        changed();
      });
      wrap.appendChild(s);
    }
    const plus = document.createElement('label');
    plus.className = 'fsw add';
    plus.title = 'add a colour';
    plus.textContent = '+';
    const pin = document.createElement('input');
    pin.type = 'color';
    pin.value = list?.[list.length - 1] ?? '#808080';
    pin.addEventListener('change', () => {
      set([...(list ?? []), pin.value]);
      changed();
    });
    plus.appendChild(pin);
    wrap.appendChild(plus);
    if (!list?.length) {
      const n = document.createElement('span');
      n.className = 'fnote';
      n.textContent = fallback;
      wrap.appendChild(n);
    }
    return wrap;
  };
  const section = (title: string, hint: string, open = true) => {
    const d = document.createElement('details');
    d.open = open;
    d.innerHTML = `<summary>${esc(title)}</summary>${hint ? `<p class="fhint">${hint}</p>` : ''}`;
    return d;
  };
  const opens: Record<string, boolean> = {};
  const keepOpen = (d: HTMLDetailsElement, key: string) => {
    if (key in opens) d.open = opens[key];
    d.addEventListener('toggle', () => (opens[key] = d.open));
    return d;
  };

  function render() {
    const scroll = dlg.querySelector('.fbody')?.scrollTop ?? 0;
    dlg.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'fhead';
    head.innerHTML = `<h2>${builtin ? 'New faction from a built-in' : id ? 'Edit faction' : 'New faction'}</h2><span class="fnote">Every change re-rolls the squad in the viewport.</span>`;
    dlg.appendChild(head);
    const body = document.createElement('div');
    body.className = 'fbody';
    dlg.appendChild(body);

    // ── identity
    const idSec = keepOpen(section('Name & people', ''), 'id');
    const grid = document.createElement('div');
    grid.className = 'fgrid';
    grid.innerHTML = `
      <label>Name</label><input data-k="label" type="text" value="${esc(f.label)}" />
      <label>Description</label><input data-k="blurb" type="text" value="${esc(f.blurb)}" placeholder="one line: what they wear, who they are" />
      <label>Starts from</label><select data-k="base">${Object.entries(THEMES).map(([k, t]) => `<option value="${k}" ${k === f.base ? 'selected' : ''}>${esc(t.label)} · ${esc(t.genre)}</option>`).join('')}</select>
      <label>Women</label><span class="frange"><input data-k="women" type="range" min="0" max="1" step="0.05" value="${f.women}" /><output>${Math.round(f.women * 100)}%</output><button class="rst" data-rst="women" title="Back to ${Math.round(women0 * 100)}% (or double-click the slider)">↺</button></span>
      <label>Height</label><span class="frange"><input data-k="h0" type="number" min="0.6" max="2.6" step="0.01" value="${f.height?.[0] ?? ''}" placeholder="any" /> – <input data-k="h1" type="number" min="0.6" max="2.6" step="0.01" value="${f.height?.[1] ?? ''}" placeholder="any" /> m</span>`;
    grid.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.k!;
        if (k === 'label' || k === 'blurb' || k === 'base') (f as unknown as Record<string, string>)[k] = el.value;
        else if (k === 'women') f.women = Number(el.value);
        else {
          const h0 = Number((grid.querySelector('[data-k=h0]') as HTMLInputElement).value);
          const h1 = Number((grid.querySelector('[data-k=h1]') as HTMLInputElement).value);
          if (h0 > 0 && h1 > 0) f.height = [Math.min(h0, h1), Math.max(h0, h1)];
          else delete f.height;
        }
        changed();
      }),
    );
    const women = grid.querySelector<HTMLInputElement>('[data-k=women]')!;
    const womenRst = grid.querySelector<HTMLButtonElement>('[data-rst=women]')!;
    const markWomen = () => (womenRst.style.visibility = Math.abs(Number(women.value) - women0) > 0.025 ? 'visible' : 'hidden');
    markWomen();
    women.addEventListener('input', () => {
      women.nextElementSibling!.textContent = `${Math.round(Number(women.value) * 100)}%`;
      markWomen();
    });
    // ↺, or double-click the slider: back to the share it had when the editor opened
    const resetWomen = () => {
      women.value = String(women0);
      women.dispatchEvent(new Event('input'));
      women.dispatchEvent(new Event('change'));
    };
    womenRst.addEventListener('click', resetWomen);
    women.addEventListener('dblclick', resetWomen);
    idSec.appendChild(grid);
    body.appendChild(idSec);

    // ── clothing
    const base = THEMES[f.base];
    const clothSec = keepOpen(section('Clothing', 'Tick what members may wear in each slot. Click again to make it more likely (×2, ×3), right-click to untick. A slot with nothing ticked uses the starting look.'), 'cloth');
    for (const slot of SLOTS) {
      const row = document.createElement('div');
      row.className = 'frow';
      const own = f.slots?.[slot];
      row.innerHTML = `<span class="flabel">${SLOT_LABEL[slot]}</span>`;
      const chips = document.createElement('div');
      chips.className = 'fchips';
      for (const [gid, g] of Object.entries(GARMENTS[slot])) {
        chips.appendChild(
          chipW(g.label, own?.[gid] ?? 0, (w) => {
            const m = { ...(f.slots?.[slot] ?? {}) };
            if (w > 0) m[gid] = w;
            else delete m[gid];
            f.slots = { ...(f.slots ?? {}), [slot]: m };
            if (!Object.keys(m).length) delete f.slots[slot];
            if (!Object.keys(f.slots).length) delete f.slots;
            changed();
          }),
        );
      }
      if (!own) {
        const n = document.createElement('span');
        n.className = 'fnote';
        const from = Object.keys(base?.slots?.[slot] ?? {}).map((g) => GARMENTS[slot][g]?.label ?? g);
        n.textContent = `from the starting look${from.length ? `: ${from.slice(0, 4).join(', ')}${from.length > 4 ? '…' : ''}` : ''}`;
        chips.appendChild(n);
      }
      row.appendChild(chips);
      clothSec.appendChild(row);
    }
    body.appendChild(clothSec);

    // ── colours
    const colSec = keepOpen(section('Colours', 'Click a swatch to change it, right-click to remove it, + to add one. Empty = the starting look\'s colours.'), 'col');
    const crow = (label: string, el: HTMLElement) => {
      const r = document.createElement('div');
      r.className = 'frow';
      r.innerHTML = `<span class="flabel">${label}</span>`;
      r.appendChild(el);
      colSec.appendChild(r);
    };
    crow('Main colours', colours(f.palette, (l) => (l ? (f.palette = l) : delete f.palette), 'from the starting look'));
    crow('Accents', colours(f.accents, (l) => (l ? (f.accents = l) : delete f.accents), 'from the starting look'));
    crow('Skin tones', colours(f.skins, (l) => (l ? (f.skins = l) : delete f.skins), 'any'));
    crow('Hair', colours(f.hairColors, (l) => (l ? (f.hairColors = l) : delete f.hairColors), 'any'));
    const skinPresets = document.createElement('div');
    skinPresets.className = 'fnote';
    skinPresets.innerHTML = `Quick skins: <button type="button" class="fmini" data-s="all">all tones</button> <button type="button" class="fmini" data-s="light">lighter</button> <button type="button" class="fmini" data-s="dark">darker</button>`;
    skinPresets.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        f.skins = b.dataset.s === 'all' ? [...SKIN_TONES] : b.dataset.s === 'light' ? SKIN_TONES.slice(0, 4) : SKIN_TONES.slice(3);
        changed();
      }),
    );
    colSec.appendChild(skinPresets);
    body.appendChild(colSec);

    // ── camo / fabric patterns
    const patSec = keepOpen(section('Camo & fabric patterns', 'Per slot. Nothing ticked anywhere = the starting look\'s patterns.', false), 'pat');
    for (const slot of CAMO_SLOTS) {
      const row = document.createElement('div');
      row.className = 'frow';
      row.innerHTML = `<span class="flabel">${SLOT_LABEL[slot]}</span>`;
      const chips = document.createElement('div');
      chips.className = 'fchips';
      for (const [pid, pl] of Object.entries(PATTERNS)) {
        const w = (f.patterns?.[slot] as Record<string, number> | undefined)?.[pid] ?? 0;
        chips.appendChild(
          chipW(pl, w, (nw) => {
            const all = { ...(f.patterns ?? {}) } as Record<string, Record<string, number>>;
            const m = { ...(all[slot] ?? {}) };
            if (nw > 0) m[pid] = nw;
            else delete m[pid];
            all[slot] = m;
            if (!Object.keys(m).length) delete all[slot];
            f.patterns = all as Faction['patterns'];
            if (!Object.keys(all).length) delete f.patterns;
            changed();
          }),
        );
      }
      row.appendChild(chips);
      patSec.appendChild(row);
    }
    body.appendChild(patSec);

    // ── roles and weapons
    const roleSec = keepOpen(section('Roles & weapons', 'Each role turns up as often as its weight says. Weapons are BadGun guns in the styles ticked below; a role with no weapon types goes unarmed.'), 'roles');
    const wsRow = document.createElement('div');
    wsRow.className = 'frow';
    wsRow.innerHTML = '<span class="flabel">Weapon styles</span>';
    const wsChips = document.createElement('div');
    wsChips.className = 'fchips';
    for (const st of WEAPON_STYLES) {
      const on = f.weaponStyles.includes(st);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `fchip${on ? ' on' : ''}`;
      b.textContent = st === 'ww1' ? 'WW1' : st === 'ww2' ? 'WW2' : st === 'scifi' ? 'Sci-fi' : st[0].toUpperCase() + st.slice(1);
      b.addEventListener('click', () => {
        f.weaponStyles = on ? f.weaponStyles.filter((x) => x !== st) : [...f.weaponStyles, st];
        changed();
      });
      wsChips.appendChild(b);
    }
    wsRow.appendChild(wsChips);
    roleSec.appendChild(wsRow);
    for (const [ri, r] of f.roles.entries()) {
      const row = document.createElement('div');
      row.className = 'frole';
      row.innerHTML = `<input type="text" class="rname" value="${esc(r.label)}" title="role name" /><label class="rw">weight <input type="number" min="0.1" max="100" step="0.5" value="${r.weight}" /></label>`;
      const chips = document.createElement('div');
      chips.className = 'fchips';
      for (const a of WEAPON_ARCHETYPES) {
        const on = !!r.weapons?.includes(a);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `fchip${on ? ' on' : ''}`;
        b.textContent = WEAPON_LABEL(a);
        b.addEventListener('click', () => {
          const ws = on ? (r.weapons ?? []).filter((x) => x !== a) : [...(r.weapons ?? []), a];
          r.weapons = ws;
          changed();
        });
        chips.appendChild(b);
      }
      row.appendChild(chips);
      if (r.slots && Object.keys(r.slots).length) {
        const n = document.createElement('span');
        n.className = 'fnote';
        n.textContent = `own kit: ${Object.keys(r.slots).map((s) => SLOT_LABEL[s as SlotId] ?? s).join(', ')}`;
        n.title = 'This role swaps in its own clothing for these slots (kept from the file; edit it in the .badfaction.json)';
        row.appendChild(n);
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'fmini';
      del.textContent = '✕';
      del.title = 'remove this role';
      del.disabled = f.roles.length < 2;
      del.addEventListener('click', () => {
        f.roles.splice(ri, 1);
        changed();
      });
      row.appendChild(del);
      row.querySelector<HTMLInputElement>('.rname')!.addEventListener('change', (e) => {
        r.label = (e.target as HTMLInputElement).value.trim() || r.label;
        changed();
      });
      row.querySelector<HTMLInputElement>('.rw input')!.addEventListener('change', (e) => {
        r.weight = Math.max(0.1, Number((e.target as HTMLInputElement).value) || 1);
        changed();
      });
      roleSec.appendChild(row);
    }
    const addRole = document.createElement('button');
    addRole.type = 'button';
    addRole.className = 'fmini';
    addRole.textContent = '+ role';
    addRole.addEventListener('click', () => {
      const n = f.roles.length + 1;
      f.roles.push({ id: `role${n}`, label: `Role ${n}`, weight: 1 } as FactionRole);
      changed();
    });
    roleSec.appendChild(addRole);
    body.appendChild(roleSec);

    // ── actions
    const foot = document.createElement('div');
    foot.className = 'ffoot';
    const v = validateFaction(f, { weaponStyles: WEAPON_STYLES });
    foot.innerHTML = `<span class="fnote ${v.errors.length ? 'err' : ''}">${esc(v.errors.join(' · '))}</span>
      <button type="button" class="btn" data-a="reroll" title="Same faction, different people">🎲 Re-roll squad</button>
      ${id ? '<button type="button" class="btn" data-a="delete">🗑 Delete</button>' : ''}
      <button type="button" class="btn" data-a="cancel">Cancel</button>
      ${id ? '<button type="button" class="btn" data-a="saveas">Save as new</button>' : ''}
      <button type="button" class="btn primary" data-a="save" ${v.errors.length ? 'disabled' : ''}>💾 Save</button>`;
    foot.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        const a = b.dataset.a;
        if (a === 'reroll') {
          seed = Math.floor(Math.random() * 1e6);
          preview();
          return;
        }
        if (a === 'cancel') return close();
        if (a === 'delete' && id) {
          if (!confirm(`Delete the faction "${f.label}" from this browser? (Export it first if you want to keep a copy.)`)) return;
          deleteSavedFaction(id);
          hooks.deleted(id);
          hooks.toast(`Deleted ${f.label}`);
          return close();
        }
        const ok = validateFaction(f, { weaponStyles: WEAPON_STYLES });
        if (!ok.faction) return;
        const target = a === 'saveas' || !id ? freeFactionId(f.label) : id;
        saveFaction(target, ok.faction);
        id = target;
        hooks.saved(target);
        hooks.toast(`Saved ${ok.faction.label} ✨`);
        close();
      }),
    );
    dlg.appendChild(foot);
    const nb = dlg.querySelector('.fbody');
    if (nb) nb.scrollTop = scroll;
  }
  const close = () => {
    clearTimeout(timer);
    dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  render();
  dlg.showModal();
  preview();
}
