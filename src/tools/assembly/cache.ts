interface CacheEntry {
  value: string
  expiresAt: number
}

const store = new Map<string, CacheEntry>()

/** Build a stable cache key from the inputs that shape a run. */
export function assemblyCacheKey(parts: Record<string, unknown>): string {
  return JSON.stringify(parts, Object.keys(parts).sort())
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
  store.set(key, { value, expiresAt: Date.now() + ttlMs })
}

export function cacheClear(): void {
  store.clear()
}

/** @internal */
export function _resetAssemblyCacheForTesting(): void {
  store.clear()
}
