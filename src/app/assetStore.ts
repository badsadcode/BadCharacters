/**
 * Your own models (.glb) kept in this browser (IndexedDB), so a character that uses them still
 * has them after a reload. A recipe only stores the model's id.
 */
import { getAsset, registerAsset } from '../core/attach';

const DB = 'badcharacters';
const STORE = 'models';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

/** load every saved model into the asset registry (quietly does nothing where storage is blocked) */
export async function loadStoredModels(): Promise<number> {
  try {
    const db = await open();
    return await new Promise((res) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).openCursor();
      let n = 0;
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return res(n);
        const v = c.value as { name: string; bytes: Uint8Array };
        registerAsset(new Uint8Array(v.bytes), v.name);
        n++;
        c.continue();
      };
      req.onerror = () => res(n);
    });
  } catch {
    return 0;
  }
}

export async function storeModel(id: string) {
  const a = getAsset(id);
  if (!a) return;
  try {
    const db = await open();
    await new Promise<void>((res) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ name: a.name, bytes: a.bytes }, id);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch {
    /* private mode: the model lives until the tab closes */
  }
}
