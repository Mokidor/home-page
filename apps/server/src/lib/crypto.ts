/**
 * WebCrypto-only password hashing, hashing helpers, and constant-time compare.
 * No node:crypto — runs on CF Workers and Node (globalThis.crypto).
 *
 * Flow: HMAC-SHA256(pepper, password) -> PBKDF2-SHA256 100_000 iters, 16-byte salt.
 */

const ITERATIONS = 100_000;
const SALT_BYTES = 16;
const DERIVED_BITS = 256;
const encoder = new TextEncoder();

/** TextEncoder/Uint8Array -> BufferSource (TS DOM BufferSource vs ArrayBufferLike). */
function asBufferSource(view: Uint8Array): BufferSource {
  return view as unknown as BufferSource;
}

function enc(s: string): Uint8Array {
  return encoder.encode(s);
}

/** Lowercase hex of an ArrayBuffer or byte view. */
export function toHex(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes =
    buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer)
      : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error("invalid hex length");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error("invalid hex");
    }
    out[i] = byte;
  }
  return out;
}

/** SHA-256 digest; accepts UTF-8 string or raw bytes. */
export async function sha256(data: string | ArrayBuffer | ArrayBufferView): Promise<ArrayBuffer> {
  if (typeof data === "string") {
    return crypto.subtle.digest("SHA-256", asBufferSource(enc(data)));
  }
  if (data instanceof ArrayBuffer) {
    return crypto.subtle.digest("SHA-256", data);
  }
  return crypto.subtle.digest(
    "SHA-256",
    asBufferSource(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
  );
}

/**
 * Constant-time string equality (char-code XOR fold).
 * Different lengths return false immediately (length is not secret here for hashes of fixed width).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256(keyMaterial: string, message: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    asBufferSource(enc(keyMaterial)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, asBufferSource(enc(message)));
}

async function pbkdf2Sha256(
  passwordMaterial: ArrayBuffer,
  salt: Uint8Array,
  iterations: number,
): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", passwordMaterial, "PBKDF2", false, [
    "deriveBits",
  ]);
  return crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: asBufferSource(salt),
      iterations,
      hash: "SHA-256",
    },
    key,
    DERIVED_BITS,
  );
}

/** HMAC-pepper then PBKDF2 with the given salt (shared by hash + verify). */
async function derivePasswordHash(
  password: string,
  pepper: string,
  salt: Uint8Array,
): Promise<ArrayBuffer> {
  const peppered = await hmacSha256(pepper, password);
  return pbkdf2Sha256(peppered, salt, ITERATIONS);
}

/**
 * Hash a password: HMAC-SHA256 with pepper, then PBKDF2-SHA256 (100k) with a fresh 16-byte salt.
 * Returns hex-encoded hash and salt.
 */
export async function hashPassword(
  password: string,
  pepper: string,
): Promise<{ hash: string; salt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derivePasswordHash(password, pepper, salt);
  return { hash: toHex(derived), salt: toHex(salt) };
}

/**
 * Verify password against stored hex hash + salt.
 * Recomputes PBKDF2 with the **provided** salt (does not generate a new random salt).
 */
export async function verifyPassword(
  password: string,
  pepper: string,
  hash: string,
  salt: string,
): Promise<boolean> {
  const saltBytes = fromHex(salt);
  const derived = await derivePasswordHash(password, pepper, saltBytes);
  return constantTimeEqual(toHex(derived), hash);
}
