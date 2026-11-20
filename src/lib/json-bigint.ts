// bigint values do not survive JSON, so each is stored as a tagged string and read back as a bigint.
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? { __bigint: v.toString() } : v))
}

export function fromJson<T>(text: string): T {
  return JSON.parse(text, (_key, v) =>
    v && typeof v === 'object' && typeof (v as { __bigint?: unknown }).__bigint === 'string'
      ? BigInt((v as { __bigint: string }).__bigint)
      : v) as T
}
