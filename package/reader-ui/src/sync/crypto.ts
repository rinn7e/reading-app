/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// What a sync key opens, worked out on the device with the Web Crypto API:
// - the key that encrypts what is synced (AES-GCM, 256 bits), which never
//   leaves the device;
// - a write token, which the sync server asks for to change what is stored;
// - the address of what is stored, the SHA-256 of the token, so the server
//   can check a token against the address without keeping anything secret.
// All three come from the words of the key through PBKDF2, slow on purpose,
// so trying keys one after another costs a lot. What is synced is
// compressed (gzip), then encrypted: the server only ever holds a sealed
// box it cannot open. Each app gives its own fixed salt, so the keys of one
// app never open the boxes of another (`doc/account-model.md`)

export interface SyncKeys {
  // The address on the sync server, 64 hex digits
  id: string
  // The proof of the key the server asks for to write, 64 hex digits
  token: string
  cryptoKey: CryptoKey
}

const ITERATIONS = 210_000

const hexOf = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

export const sha256Hex = async (
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string> =>
  hexOf(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))

// The keys of a sync key, worked out once per key, salt and page (PBKDF2
// takes a moment on purpose)
const derived = new Map<string, Promise<SyncKeys>>()

// `salt` is fixed for every user of an app: the strength comes from the
// words of the key, and a salt per user would need to be stored somewhere
// before the key opens it
export const deriveSyncKeys = (
  key: string,
  salt: string,
): Promise<SyncKeys> => {
  const known = derived.get(`${salt}\n${key}`)
  if (known !== undefined) {
    return known
  }
  const keys = (async () => {
    const encoder = new TextEncoder()
    const material = await crypto.subtle.importKey(
      'raw',
      encoder.encode(key),
      'PBKDF2',
      false,
      ['deriveBits'],
    )
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          hash: 'SHA-256',
          salt: encoder.encode(salt),
          iterations: ITERATIONS,
        },
        material,
        512,
      ),
    )
    const tokenBytes = bits.slice(32)
    return {
      id: await sha256Hex(tokenBytes),
      token: hexOf(tokenBytes),
      cryptoKey: await crypto.subtle.importKey(
        'raw',
        bits.slice(0, 32),
        'AES-GCM',
        false,
        ['encrypt', 'decrypt'],
      ),
    }
  })()
  derived.set(`${salt}\n${key}`, keys)
  return keys
}

const throughStream = async (
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(stream),
    ).arrayBuffer(),
  )

const base64Of = (bytes: Uint8Array): string => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(text)
}

const bytesOfBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

const IV_BYTES = 12

// Text compressed and encrypted, as base64: a fresh IV, then the cipher text
export const seal = async (
  cryptoKey: CryptoKey,
  text: string,
): Promise<string> => {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const packed = await throughStream(
    new TextEncoder().encode(text),
    new CompressionStream('gzip'),
  )
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, packed),
  )
  const out = new Uint8Array(IV_BYTES + sealed.length)
  out.set(iv)
  out.set(sealed, IV_BYTES)
  return base64Of(out)
}

// The text of a sealed box; fails on a box sealed with another key, or
// changed on the way
export const open = async (
  cryptoKey: CryptoKey,
  box: string,
): Promise<string> => {
  const bytes = bytesOfBase64(box)
  const packed = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, IV_BYTES) },
      cryptoKey,
      bytes.slice(IV_BYTES),
    ),
  )
  return new TextDecoder().decode(
    await throughStream(packed, new DecompressionStream('gzip')),
  )
}
