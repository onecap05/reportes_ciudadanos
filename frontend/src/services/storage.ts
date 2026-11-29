export function legacyStorageKey(key: string) {
  return key.replace(/^urbango-/, 'baches-')
}

export function migrateStorageKey(storage: Storage, key: string) {
  const legacy = legacyStorageKey(key)
  const value = storage.getItem(legacy)
  if (value === null) return key

  if (storage.getItem(key) === null) {
    try {
      storage.setItem(key, value)
    } catch {
      // Keep using the original entry when there is no space for a second copy.
      return legacy
    }
  }
  storage.removeItem(legacy)
  return key
}

export function clearStorageKey(storage: Storage, key: string) {
  storage.removeItem(key)
  storage.removeItem(legacyStorageKey(key))
}
