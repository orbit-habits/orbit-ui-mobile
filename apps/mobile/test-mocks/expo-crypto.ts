import { createHash, randomBytes } from 'node:crypto'

export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' } as const
export const CryptoEncoding = { HEX: 'hex', BASE64: 'base64' } as const

export function randomUUID(): string {
  return crypto.randomUUID()
}

export function getRandomBytesAsync(length: number): Promise<Uint8Array> {
  return Promise.resolve(new Uint8Array(randomBytes(length)))
}

export function digestStringAsync(algorithm: string, data: string, options?: { encoding?: 'hex' | 'base64' }): Promise<string> {
  return Promise.resolve(createHash(algorithm.replace('-', '').toLowerCase()).update(data).digest(options?.encoding ?? 'hex'))
}
