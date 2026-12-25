type FieldsOfEach<Query, Key> = Query extends unknown ? Pick<Query, Key & keyof Query> : never

/** Names the fields of a query result without reading them, so TanStack Query tracks a field only when a consumer reads it. `extra` can hold the picked fields of another query. */
export function pickQueryFields<Query extends object, Key extends keyof Query, Extra extends object>(
  query: Query,
  keys: readonly Key[],
  extra: Extra,
): FieldsOfEach<Query, Key> & Extra {
  const fields = Object.defineProperties({}, Object.getOwnPropertyDescriptors(extra))
  for (const key of keys) {
    Object.defineProperty(fields, key, { enumerable: true, get: () => query[key] })
  }
  return fields as FieldsOfEach<Query, Key> & Extra
}
