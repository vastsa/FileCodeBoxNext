/** Zero-knowledge client-side E2EE using native Web Crypto API (AES-256-GCM).
 *
 * Security design:
 * - Random key mode: 256-bit key lives solely in URL hash fragment (`#/?code=...&k=...`),
 *   which browsers never send to the server.
 * - Passphrase mode: PBKDF2-HMAC-SHA256 (600,000 iterations + random 16B salt).
 * - File encryption: 4 MiB chunks with `[uint32_be(len) || ciphertext]` framing.
 *   Each chunk derives `nonce = baseNonce XOR chunkIndex` and binds `chunkIndex`
 *   plus `part`/`final` marker in GCM AAD to prevent reordering or truncation.
 */

export const E2EE_CHUNK_SIZE = 4 * 1024 * 1024
export const PBKDF2_ITERATIONS = 600_000

export interface E2EEMeta {
  v: 1
  alg: 'AES-256-GCM'
  kdf: 'none' | 'pbkdf2-sha256'
  salt?: string
  iter?: number
  chunk_size: number
  meta_iv: string
  meta_ct: string
  base_nonce: string
  chunks: number
}

export interface PlainMetadata {
  name: string
  type: string
  size: number
}

export interface UnlockSecret {
  urlKey?: string
  passphrase?: string
}

const enc = new TextEncoder()
const dec = new TextDecoder()

export function isWebCryptoAvailable(): boolean {
  return Boolean(globalThis.crypto && globalThis.crypto.subtle)
}

function getSubtle(): SubtleCrypto {
  if (!isWebCryptoAvailable()) {
    throw new Error('当前环境不支持 Web Crypto（请使用 HTTPS 或 localhost 访问）')
  }
  return globalThis.crypto.subtle
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const buf = new ArrayBuffer(binary.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function deriveChunkNonce(baseNonce: Uint8Array, index: number): Uint8Array<ArrayBuffer> {
  if (baseNonce.length !== 12) {
    throw new Error('Invalid base nonce length')
  }
  const buf = new ArrayBuffer(12)
  const out = new Uint8Array(buf)
  out.set(baseNonce)
  out[8] ^= (index >>> 24) & 0xff
  out[9] ^= (index >>> 16) & 0xff
  out[10] ^= (index >>> 8) & 0xff
  out[11] ^= index & 0xff
  return out
}

function chunkAad(index: number, isFinal: boolean): Uint8Array<ArrayBuffer> {
  return enc.encode(`fcb-e2ee-v1:${index}:${isFinal ? 'final' : 'part'}`)
}

export async function generateRandomKey(): Promise<{ key: CryptoKey; keyB64: string }> {
  const subtle = getSubtle()
  const rawBuf = new ArrayBuffer(32)
  const raw = new Uint8Array(rawBuf)
  globalThis.crypto.getRandomValues(raw)
  const key = await subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  return { key, keyB64: toBase64Url(raw) }
}

export async function importRawKey(keyB64: string): Promise<CryptoKey> {
  const subtle = getSubtle()
  const raw = fromBase64Url(keyB64.trim())
  if (raw.length !== 32) {
    throw new Error('密钥长度无效')
  }
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function derivePassphraseKey(
  passphrase: string,
  salt?: Uint8Array<ArrayBuffer>,
  iter = PBKDF2_ITERATIONS,
): Promise<{ key: CryptoKey; saltB64: string; iter: number }> {
  const subtle = getSubtle()
  const useSalt: Uint8Array<ArrayBuffer> =
    salt ??
    (() => {
      const b = new ArrayBuffer(16)
      const u = new Uint8Array(b)
      globalThis.crypto.getRandomValues(u)
      return u
    })()
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', salt: useSalt, iterations: iter, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  return { key, saltB64: toBase64Url(useSalt), iter }
}

async function resolveEncryptKey(passphrase?: string): Promise<{
  key: CryptoKey
  kdf: 'none' | 'pbkdf2-sha256'
  salt?: string
  iter?: number
  urlKey: string | null
}> {
  const trimmed = (passphrase || '').trim()
  if (trimmed) {
    const derived = await derivePassphraseKey(trimmed)
    return {
      key: derived.key,
      kdf: 'pbkdf2-sha256',
      salt: derived.saltB64,
      iter: derived.iter,
      urlKey: null,
    }
  }
  const rand = await generateRandomKey()
  return { key: rand.key, kdf: 'none', urlKey: rand.keyB64 }
}

async function resolveDecryptKey(meta: E2EEMeta, secret: UnlockSecret): Promise<CryptoKey> {
  if (meta.kdf === 'pbkdf2-sha256') {
    const pw = (secret.passphrase || '').trim()
    if (!pw) throw new Error('请输入解密暗语')
    if (!meta.salt) throw new Error('缺少盐值')
    const iter = Number(meta.iter) || PBKDF2_ITERATIONS
    const { key } = await derivePassphraseKey(pw, fromBase64Url(meta.salt), iter)
    return key
  }
  const rawKey = (secret.urlKey || secret.passphrase || '').trim()
  if (!rawKey) throw new Error('缺少解密密钥')
  return importRawKey(rawKey)
}

export async function encryptMetadata(
  key: CryptoKey,
  info: PlainMetadata,
): Promise<{ meta_iv: string; meta_ct: string }> {
  const subtle = getSubtle()
  const ivBuf = new ArrayBuffer(12)
  const iv = new Uint8Array(ivBuf)
  globalThis.crypto.getRandomValues(iv)
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode('fcb-e2ee-v1:meta') },
    key,
    enc.encode(JSON.stringify(info)),
  )
  return { meta_iv: toBase64Url(iv), meta_ct: toBase64Url(new Uint8Array(ct)) }
}

export async function decryptMetadata(key: CryptoKey, meta: E2EEMeta): Promise<PlainMetadata> {
  const subtle = getSubtle()
  const iv = fromBase64Url(meta.meta_iv)
  const ct = fromBase64Url(meta.meta_ct)
  const pt = await subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode('fcb-e2ee-v1:meta') },
    key,
    ct,
  )
  return JSON.parse(dec.decode(pt)) as PlainMetadata
}

export async function encryptText(
  plaintext: string,
  passphrase?: string,
): Promise<{ ciphertextEnvelope: string; encMeta: E2EEMeta; urlKey: string | null }> {
  const subtle = getSubtle()
  const keyInfo = await resolveEncryptKey(passphrase)
  const plainBytes = enc.encode(plaintext)
  const baseNonceBuf = new ArrayBuffer(12)
  const baseNonce = new Uint8Array(baseNonceBuf)
  globalThis.crypto.getRandomValues(baseNonce)

  const iv = deriveChunkNonce(baseNonce, 0)
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: chunkAad(0, true) },
    keyInfo.key,
    plainBytes,
  )
  const metaEnc = await encryptMetadata(keyInfo.key, {
    name: 'Text',
    type: 'text/plain',
    size: plainBytes.byteLength,
  })
  const encMeta: E2EEMeta = {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: keyInfo.kdf,
    ...(keyInfo.salt ? { salt: keyInfo.salt, iter: keyInfo.iter } : {}),
    chunk_size: E2EE_CHUNK_SIZE,
    meta_iv: metaEnc.meta_iv,
    meta_ct: metaEnc.meta_ct,
    base_nonce: toBase64Url(baseNonce),
    chunks: 1,
  }
  return {
    ciphertextEnvelope: toBase64Url(new Uint8Array(ct)),
    encMeta,
    urlKey: keyInfo.urlKey,
  }
}

export async function decryptText(
  ciphertextEnvelope: string,
  encMeta: E2EEMeta,
  secret: UnlockSecret,
): Promise<string> {
  const subtle = getSubtle()
  const key = await resolveDecryptKey(encMeta, secret)
  const baseNonce = fromBase64Url(encMeta.base_nonce)
  const iv = deriveChunkNonce(baseNonce, 0)
  const ct = fromBase64Url(ciphertextEnvelope.trim())
  const pt = await subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: chunkAad(0, true) },
    key,
    ct,
  )
  return dec.decode(pt)
}

export async function encryptFile(
  file: File | Blob,
  metaInfo: { name: string; type: string },
  passphrase?: string,
  onProgress?: (pct: number) => void,
  chunkSize = E2EE_CHUNK_SIZE,
): Promise<{ encryptedBlob: Blob; encMeta: E2EEMeta; urlKey: string | null }> {
  const subtle = getSubtle()
  const keyInfo = await resolveEncryptKey(passphrase)
  const baseNonceBuf = new ArrayBuffer(12)
  const baseNonce = new Uint8Array(baseNonceBuf)
  globalThis.crypto.getRandomValues(baseNonce)

  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize))
  const parts: BlobPart[] = []

  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize
    const end = Math.min(file.size, start + chunkSize)
    const plain = await file.slice(start, end).arrayBuffer()
    const isFinal = i === totalChunks - 1
    const iv = deriveChunkNonce(baseNonce, i)
    const ct = new Uint8Array(
      await subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: chunkAad(i, isFinal) },
        keyInfo.key,
        plain,
      ),
    )
    const lenPrefix = new ArrayBuffer(4)
    new DataView(lenPrefix).setUint32(0, ct.byteLength, false)
    parts.push(lenPrefix, ct)
    onProgress?.(Math.round(((i + 1) / totalChunks) * 100))
  }

  const metaEnc = await encryptMetadata(keyInfo.key, {
    name: metaInfo.name || 'file',
    type: metaInfo.type || 'application/octet-stream',
    size: file.size,
  })
  const encMeta: E2EEMeta = {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: keyInfo.kdf,
    ...(keyInfo.salt ? { salt: keyInfo.salt, iter: keyInfo.iter } : {}),
    chunk_size: chunkSize,
    meta_iv: metaEnc.meta_iv,
    meta_ct: metaEnc.meta_ct,
    base_nonce: toBase64Url(baseNonce),
    chunks: totalChunks,
  }
  return {
    encryptedBlob: new Blob(parts, { type: 'application/octet-stream' }),
    encMeta,
    urlKey: keyInfo.urlKey,
  }
}

export async function decryptFile(
  encryptedBlob: Blob,
  encMeta: E2EEMeta,
  secret: UnlockSecret,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; name: string; type: string }> {
  const subtle = getSubtle()
  const key = await resolveDecryptKey(encMeta, secret)
  const plainMeta = await decryptMetadata(key, encMeta)
  const baseNonce = fromBase64Url(encMeta.base_nonce)
  const expectedChunks = Number(encMeta.chunks) || 1

  const rawBytes = new Uint8Array(await encryptedBlob.arrayBuffer())
  const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength)
  const parts: BlobPart[] = []
  let offset = 0

  for (let i = 0; i < expectedChunks; i++) {
    if (offset + 4 > rawBytes.byteLength) {
      throw new Error('密文分块不完整，可能已被截断')
    }
    const len = view.getUint32(offset, false)
    offset += 4
    if (offset + len > rawBytes.byteLength) {
      throw new Error('密文分块长度异常')
    }
    const ct = rawBytes.subarray(offset, offset + len)
    offset += len
    const isFinal = i === expectedChunks - 1
    const iv = deriveChunkNonce(baseNonce, i)
    const pt = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: chunkAad(i, isFinal) },
      key,
      ct,
    )
    parts.push(pt)
    onProgress?.(Math.round(((i + 1) / expectedChunks) * 100))
  }

  if (offset !== rawBytes.byteLength) {
    throw new Error('密文尾部存在异常多余数据')
  }

  return {
    blob: new Blob(parts, { type: plainMeta.type || 'application/octet-stream' }),
    name: plainMeta.name || 'file',
    type: plainMeta.type || 'application/octet-stream',
  }
}

export function parseE2EEMeta(raw?: string | null): E2EEMeta | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as E2EEMeta
    if (parsed && parsed.v === 1 && parsed.alg === 'AES-256-GCM') return parsed
    return null
  } catch {
    return null
  }
}
