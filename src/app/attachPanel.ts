/**
 * "My models" panel: add your own .glb (hair, beard, hat, pouch, coat…) to the character, choose
 * how it follows the body, and nudge it into place. Rigid ones move live while you drag a slider;
 * everything is rebuilt (and so exported exactly as you see it) when you let go.
 */
import { AttachMode, Attachment, defaultAttachment, eulerQuat, getAsset, nearestBone, registerAsset } from '../core/attach';
import type { CharacterRecipe } from '../core/recipe';
import type { Skeleton } from '../core/skeleton';
import type { V3 } from '../core/math';
import { loadModel } from '../rigger/model';
import { storeModel } from './assetStore';
import type * as THREE from 'three';

export interface AttachContext {
  recipe: () => CharacterRecipe;
  skeleton: () => Skeleton | undefined;
  /** the viewport's character roots, for live nudging */
  roots: () => THREE.Object3D[];
  changed: () => void;
  toast: (msg: string) => void;
}

const MODES: [AttachMode, string, string][] = [
  ['bone', 'Follow a bone (made in place)', 'Rigid. Stays exactly where you modelled it, on the bone you pick. For hair, beards, hats, masks.'],
  ['socket', 'On a socket', 'Rigid. The model\'s origin goes on the socket. For pouches, holsters, glasses, pipes made at the origin.'],
  ['wear', 'Wear it (bends with the body)', 'Skinned like the clothes under it, so it bends at elbows, knees and waist. For coats, trousers, capes, long hair.'],
];

/** a first guess at how a new model should attach, from where it sits */
function guess(bytes: Uint8Array, sk: Skeleton): { mode: AttachMode; target?: string; why: string } {
  const m = loadModel(bytes, { keepPlacement: true });
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], m.positions[i + k]);
      hi[k] = Math.max(hi[k], m.positions[i + k]);
    }
  const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const H = sk.dims.H;
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  if (hi[1] - lo[1] > 0.28 * H) return { mode: 'wear', why: 'it covers a lot of the body, so it\'s worn (it bends with it)' };
  if (c[1] < 0.08 * H && Math.hypot(c[0], c[2]) < 0.15 && size < 0.35 * H) return { mode: 'socket', target: 'Socket_RightBeltSide', why: 'it sits at the origin, so it goes on a socket (pick which)' };
  const bone = nearestBone(sk, c);
  return { mode: 'bone', target: bone, why: `it sits by the ${bone.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}, so it follows that bone` };
}

export function initAttachPanel(listEl: HTMLElement, addBtn: HTMLElement, fileIn: HTMLInputElement, ctx: AttachContext) {
  const list = () => (ctx.recipe().attachments ??= []);
  let timer = 0;
  const rebuildSoon = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => ctx.changed(), 30);
  };

  /** move the rigid attachment's node in the viewport right away (no rebuild) */
  const live = (a: Attachment) => {
    const sk = ctx.skeleton();
    if (!sk || a.mode === 'wear') return;
    const name = `Attach_${a.name.replace(/[^A-Za-z0-9_]+/g, '_')}`;
    let t = a.offset;
    if (a.mode === 'bone') {
      const bw = sk.bones[sk.index[a.target ?? 'Head']]?.world ?? [0, 0, 0];
      t = [a.offset[0] - bw[0], a.offset[1] - bw[1], a.offset[2] - bw[2]];
    }
    const q = eulerQuat(a.turn);
    for (const root of ctx.roots())
      root.traverse((o) => {
        // three.js sanitises node names: compare without punctuation
        if (o.name.replace(/[^A-Za-z0-9]/g, '') !== name.replace(/[^A-Za-z0-9]/g, '')) return;
        o.position.set(t[0], t[1], t[2]);
        o.quaternion.set(q[0], q[1], q[2], q[3]);
        o.scale.setScalar(a.scale);
      });
  };

  const range = (parent: HTMLElement, label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, a: Attachment, fmt: (v: number) => string) => {
    const row = document.createElement('div');
    row.className = 'row slide';
    row.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${get()}"><output>${fmt(get())}</output><button class="rst" title="Back to the default (or double-click the slider)">↺</button>`;
    const inp = row.querySelector('input')!;
    const out = row.querySelector('output')!;
    const rst = row.querySelector<HTMLButtonElement>('button.rst')!;
    const def = label === 'Size' ? 1 : 0;
    const mark = () => (rst.style.visibility = Math.abs(get() - def) > step / 2 ? 'visible' : 'hidden');
    mark();
    inp.addEventListener('input', () => {
      set(Number(inp.value));
      out.textContent = fmt(Number(inp.value));
      mark();
      live(a);
    });
    inp.addEventListener('change', rebuildSoon);
    // ↺, or double-click the label or the slider: back to zero (or 1 for size)
    const reset = () => {
      set(def);
      render();
      rebuildSoon();
    };
    rst.addEventListener('click', reset);
    row.querySelector('label')!.addEventListener('dblclick', reset);
    inp.addEventListener('dblclick', reset);
    parent.appendChild(row);
  };

  function render() {
    listEl.innerHTML = '';
    const sk = ctx.skeleton();
    const items = list();
    if (!items.length) {
      listEl.innerHTML = '<p class="hint">None yet. Add a .glb: model it in Blender around an exported character (same scale, metres, facing +Z) and it lands where you made it.</p>';
      return;
    }
    for (const [i, a] of items.entries()) {
      const card = document.createElement('div');
      card.className = `attcard${a.hidden ? ' off' : ''}`;
      const missing = !getAsset(a.asset);
      card.innerHTML = `<div class="atthead"><b title="${a.name}">${a.name}</b>${missing ? '<span class="warn" title="This model isn\'t in this browser: add the .glb again">⚠ missing</span>' : ''}<button class="mini" data-x="eye" title="${a.hidden ? 'Show' : 'Hide'}">${a.hidden ? '🙈' : '👁'}</button><button class="mini" data-x="del" title="Remove">✕</button></div>`;
      const how = document.createElement('div');
      how.className = 'row';
      how.innerHTML = `<label>How</label><select>${MODES.map(([m, l]) => `<option value="${m}" ${m === a.mode ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      how.title = MODES.find(([m]) => m === a.mode)![2];
      how.querySelector('select')!.addEventListener('change', (e) => {
        a.mode = (e.target as HTMLSelectElement).value as AttachMode;
        if (a.mode === 'socket' && !a.target?.startsWith('Socket_')) a.target = 'Socket_RightBeltSide';
        if (a.mode === 'bone' && (!a.target || a.target.startsWith('Socket_'))) a.target = 'Head';
        render();
        rebuildSoon();
      });
      card.appendChild(how);
      if (a.mode !== 'wear' && sk) {
        const names = a.mode === 'bone' ? sk.bones.map((b) => b.name).filter((n) => n !== 'Root') : sk.sockets.map((s) => s.name).filter((n) => !/_(Weapon|Tool)$/.test(n));
        const where = document.createElement('div');
        where.className = 'row';
        where.innerHTML = `<label>${a.mode === 'bone' ? 'Bone' : 'Socket'}</label><select>${names.map((n) => `<option value="${n}" ${n === a.target ? 'selected' : ''}>${n.replace(/^Socket_/, '')}</option>`).join('')}</select>`;
        where.querySelector('select')!.addEventListener('change', (e) => {
          a.target = (e.target as HTMLSelectElement).value;
          rebuildSoon();
        });
        card.appendChild(where);
      }
      const cm = (v: number) => `${(v * 100).toFixed(1)} cm`;
      const deg = (v: number) => `${v.toFixed(0)}°`;
      for (const [k, ax] of (['X', 'Y', 'Z'] as const).entries()) range(card, `Move ${ax}`, -0.5, 0.5, 0.0025, () => a.offset[k], (v) => (a.offset[k] = v), a, cm);
      for (const [k, ax] of (['X', 'Y', 'Z'] as const).entries()) range(card, `Turn ${ax}`, -180, 180, 1, () => a.turn[k], (v) => (a.turn[k] = v), a, deg);
      range(card, 'Size', 0.1, 4, 0.01, () => a.scale, (v) => (a.scale = v), a, (v) => `×${v.toFixed(2)}`);
      card.querySelector('[data-x=eye]')!.addEventListener('click', () => {
        a.hidden = !a.hidden;
        render();
        rebuildSoon();
      });
      card.querySelector('[data-x=del]')!.addEventListener('click', () => {
        items.splice(i, 1);
        render();
        rebuildSoon();
      });
      listEl.appendChild(card);
    }
  }

  addBtn.addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const file = fileIn.files?.[0];
    fileIn.value = '';
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sk = ctx.skeleton();
    let g: ReturnType<typeof guess>;
    try {
      g = sk ? guess(bytes, sk) : { mode: 'bone', target: 'Head', why: '' };
    } catch (e) {
      ctx.toast(`Couldn't read that .glb: ${(e as Error).message}`);
      return;
    }
    const base = file.name.replace(/\.(glb|gltf)$/i, '');
    const id = registerAsset(bytes, base);
    void storeModel(id);
    // names become node names: keep them unique
    let name = base;
    for (let n = 2; list().some((a) => a.name === name); n++) name = `${base} ${n}`;
    list().push(defaultAttachment(id, name, g.mode, g.target));
    ctx.toast(`Added ${name}: ${g.why}`);
    render();
    rebuildSoon();
  });
  return { render };
}
