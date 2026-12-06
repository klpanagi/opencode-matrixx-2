import { CACHE_MAX_ENTRIES } from "./constants"

interface CacheEntry {
  value: string
  expiresAt: number
}

const store = new Map<string, CacheEntry>()

/** Build a stable cache key from the inputs that shape a run. */
export function assemblyCacheKey(parts: Record<string, unknown>): string {
  return JSON.stringify(parts, Object.keys(parts).sort())
}

function sweepExpired(now: number): void {
  for (const [key, entry] of store) {
    if (entry.expiresAt <= now) store.delete(key)
  }
}

export function cacheGet(key: string): string | undefined {
  const entry = store.get(key)
  if (!entry) return undefined
  if (entry.expiresAt <= Date.now()) {
    store.delete(key)
    return undefined
  }
  return entry.value
}

export function cacheSet(key: string, value: string, ttlMs: number): void {
  const now = Date.now()
  sweepExpired(now)
  // Refresh insertion order so the oldest live entry is evicted first.
  store.delete(key)
  if (store.size >= CACHE_MAX_ENTRIES) {
    const oldest = store.keys().next().value
    if (oldest !== undefined) store.delete(oldest)
  }
  store.set(key, { value, expiresAt: now + ttlMs })
}

export function cacheDelete(key: string): void {
  store.delete(key)
}

export function cacheClear(): void {
  store.clear()
}

/** @internal */
export function _resetAssemblyCacheForTesting(): void {
  store.clear()
}

/** @internal */
export function _cacheSizeForTesting(): number {
  return store.size
}
