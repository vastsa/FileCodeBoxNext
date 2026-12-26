import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  decryptFile,
  decryptText,
  encryptFile,
  encryptText,
  fromBase64Url,
  toBase64Url,
} from '../src/lib/crypto.ts'

test('AES-256-GCM text roundtrip (URL key & PBKDF2 passphrase)', async () => {
  const plain = '绝密口令：FileCodeBox-v3-E2EE-测试-🔐'

  // Random key mode
  const enc1 = await encryptText(plain)
  assert.ok(enc1.urlKey && enc1.urlKey.length >= 40)
  assert.equal(enc1.encMeta.kdf, 'none')
  assert.ok(!enc1.ciphertextEnvelope.includes('FileCodeBox'))

  const dec1 = await decryptText(enc1.ciphertextEnvelope, enc1.encMeta, { urlKey: enc1.urlKey! })
  assert.equal(dec1, plain)

  // Wrong key fails
  await assert.rejects(() =>
    decryptText(enc1.ciphertextEnvelope, enc1.encMeta, {
      urlKey: toBase64Url(new Uint8Array(32).fill(7)),
    }),
  )

  // Tampered ciphertext fails
  const rawCt = fromBase64Url(enc1.ciphertextEnvelope)
  rawCt[0] ^= 0xff
  await assert.rejects(() =>
    decryptText(toBase64Url(rawCt), enc1.encMeta, { urlKey: enc1.urlKey! }),
  )

  // Passphrase mode (use lower iter in unit test only by testing default roundtrip once)
  const enc2 = await encryptText(plain, 'my-secret-passphrase-2026')
  assert.equal(enc2.urlKey, null)
  assert.equal(enc2.encMeta.kdf, 'pbkdf2-sha256')
  const dec2 = await decryptText(enc2.ciphertextEnvelope, enc2.encMeta, {
    passphrase: 'my-secret-passphrase-2026',
  })
  assert.equal(dec2, plain)
  await assert.rejects(() =>
    decryptText(enc2.ciphertextEnvelope, enc2.encMeta, { passphrase: 'wrong-passphrase' }),
  )
})

test('Multi-chunk framed file encryption roundtrip & truncation guard', async () => {
  const payload = new Uint8Array(100_000)
  for (let i = 0; i < payload.length; i++) payload[i] = i % 251
  const blob = new Blob([payload], { type: 'application/octet-stream' })

  // Force 3 chunks with small chunkSize (40KB)
  const enc = await encryptFile(
    blob,
    { name: 'secret-report.pdf', type: 'application/pdf' },
    undefined,
    undefined,
    40_000,
  )
  assert.equal(enc.encMeta.chunks, 3)

  const dec = await decryptFile(enc.encryptedBlob, enc.encMeta, { urlKey: enc.urlKey! })
  assert.equal(dec.name, 'secret-report.pdf')
  assert.equal(dec.type, 'application/pdf')
  const restored = new Uint8Array(await dec.blob.arrayBuffer())
  assert.deepEqual(restored, payload)

  // Truncated ciphertext must fail
  const truncated = enc.encryptedBlob.slice(0, enc.encryptedBlob.size - 16)
  await assert.rejects(() => decryptFile(truncated, enc.encMeta, { urlKey: enc.urlKey! }))
})
