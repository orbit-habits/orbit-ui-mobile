export const entries = new Map<string, string>()

const Storage = {
  getAllKeys: () => Promise.resolve([...entries.keys()]),
  getItem: (key: string) => Promise.resolve(entries.get(key) ?? null),
  setItem: (key: string, value: string) => {
    entries.set(key, value)
    return Promise.resolve()
  },
  removeItem: (key: string) => {
    entries.delete(key)
    return Promise.resolve()
  },
  clear: () => {
    entries.clear()
    return Promise.resolve()
  },
}

export default Storage
