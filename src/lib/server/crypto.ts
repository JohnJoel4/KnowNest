import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { env } from "./env";

const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/* ------------------------------------------------------------------ */
/* Credential encryption (AES-256-GCM with versioned keys)              */
/* ------------------------------------------------------------------ */

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

interface KeyEntry {
  version: number;
  key: Buffer;
}

export function parseKeyring(raw: string): KeyEntry[] {
  const entries = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^v(\d+):(.+)$/.exec(part);
      if (!match) throw new Error("ENCRYPTION_KEYS entries must look like v1:<base64>");
      const key = Buffer.from(match[2], "base64");
      if (key.length !== 32) throw new Error("Each encryption key must decode to exactly 32 bytes");
      return { version: Number(match[1]), key };
    });
  if (entries.length === 0) throw new Error("ENCRYPTION_KEYS is empty");
  return entries;
}

function keyring(): KeyEntry[] {
  return parseKeyring(env.encryptionKeys);
}

/**
 * Encrypts a secret. `context` is bound as additional authenticated data so a
 * ciphertext copied to another user or provider row fails to decrypt.
 */
export function encryptSecret(plaintext: string, context: string, ring: KeyEntry[] = keyring()): EncryptedSecret {
  const active = ring[ring.length - 1];
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", active.key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: active.version,
  };
}

export function decryptSecret(secret: EncryptedSecret, context: string, ring: KeyEntry[] = keyring()): string {
  const entry = ring.find((k) => k.version === secret.keyVersion);
  if (!entry) throw new Error("Encryption key version not available");
  const decipher = createDecipheriv("aes-256-gcm", entry.key, Buffer.from(secret.iv, "base64"));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(secret.authTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export function keyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  return trimmed.length <= 8 ? "••••" : `••••${trimmed.slice(-4)}`;
}

/* ------------------------------------------------------------------ */
/* Password hashing (scrypt)                                            */
/* ------------------------------------------------------------------ */

const SCRYPT_PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password.normalize("NFKC"), salt, 64, SCRYPT_PARAMS);
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scryptAsync(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT_PARAMS.maxmem,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A hash that takes as long as a real verification, to blunt user enumeration by timing. */
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword("timing-equaliser");
  await verifyPassword(password, await dummyHash);
}

/* ------------------------------------------------------------------ */
/* Tokens                                                               */
/* ------------------------------------------------------------------ */

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
