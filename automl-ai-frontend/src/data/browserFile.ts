// Keeps the uploaded file in this browser (IndexedDB), so a reload can redraw the rows and a session the server lost can be rebuilt.
const DB = 'automatedml';
const STORE = 'files';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const req = work(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null; // Private windows can refuse storage. Everything still works, without the reload copy.
  }
}
interface Kept {
  name: string;
  blob: Blob;
}
/** One file at a time: opening another dataset replaces it. */
export const keepFile = (name: string, blob: Blob) =>
  run('readwrite', (s) => s.put({ name, blob } satisfies Kept, 'current'));
export const keptFile = async (name: string): Promise<File | null> => {
  const hit = (await run('readonly', (s) => s.get('current'))) as Kept | null;
  return hit && hit.name === name ? new File([hit.blob], hit.name, { type: hit.blob.type || 'text/csv' }) : null;
};
export const forgetFile = () => run('readwrite', (s) => s.delete('current'));
