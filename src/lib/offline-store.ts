'use client'

const DB_NAME = 'dukaan-ai'
const VERSION = 1
const STORES = ['products', 'customers', 'bills', 'expenses', 'payments', 'sync-queue'] as const
let workspace: string | null = null

export function setOfflineWorkspace(userId: string, shopId: string) {
  workspace = `${encodeURIComponent(userId)}-${encodeURIComponent(shopId)}`
}
export function clearOfflineWorkspace() {
  workspace = null
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!workspace) {
      reject(new Error('Sign in before accessing offline records.'))
      return
    }
    // The legacy database is preserved, never attributed to a different shop.
    const request = indexedDB.open(`${DB_NAME}-${workspace}`, VERSION)
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) {
          request.result.createObjectStore(name, { keyPath: 'id' })
        }
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function saveLocal<T extends { id: string | number }>(store: string, records: T[]) {
  const db = await openDatabase()
  const transaction = db.transaction(store, 'readwrite')
  for (const record of records) transaction.objectStore(store).put(record)
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => {
      db.close()
      resolve()
    }
    transaction.onerror = () => {
      db.close()
      reject(transaction.error)
    }
  })
}

/** Remove only an explicitly deleted owned record from the current offline workspace. */
export async function removeLocalRecord(store: string, id: string | number) {
  const db = await openDatabase()
  const transaction = db.transaction(store, 'readwrite')
  transaction.objectStore(store).delete(id)
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => {
      db.close()
      resolve()
    }
    transaction.onerror = () => {
      db.close()
      reject(transaction.error)
    }
  })
}

export async function readLocal<T>(store: string): Promise<T[]> {
  const db = await openDatabase()
  const request = db.transaction(store).objectStore(store).getAll()
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      db.close()
      resolve(request.result as T[])
    }
    request.onerror = () => {
      db.close()
      reject(request.error)
    }
  })
}

export async function queueMutation(resource: string, method: string, data: unknown) {
  const id = crypto.randomUUID()
  await saveLocal('sync-queue', [
    { id, resource, method, data, createdAt: new Date().toISOString() },
  ])
  return id
}

export async function clearLocalData() {
  if (!workspace) throw new Error('Sign in before clearing local data.')
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(`${DB_NAME}-${workspace}`)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () =>
      reject(new Error('Close other Dukaan AI tabs and retry clearing the cache.'))
  })
}
