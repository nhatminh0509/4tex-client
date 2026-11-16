/** A minimal key-value store over IndexedDB: values are stored by structured clone, so BigInt, Map and Date survive. */
export type KV = {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

const DB_NAME = 'dex-tools-cache'
const STORE = 'kv'

let opened: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB is not available'))
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'))
    req.onblocked = () => reject(new Error('IndexedDB is blocked'))
  }).catch((e) => {
    opened = undefined
    throw e
  })
  return opened
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = work(t.objectStore(STORE))
    t.oncomplete = () => resolve(req.result)
    t.onerror = () => reject(t.error ?? req.error ?? new Error('IndexedDB transaction failed'))
    t.onabort = () => reject(t.error ?? new Error('IndexedDB transaction aborted'))
  })
}

export const idbKv: KV = {
  get: (key) => run('readonly', (s) => s.get(key)),
  set: async (key, value) => { await run('readwrite', (s) => s.put(value, key)) },
}
