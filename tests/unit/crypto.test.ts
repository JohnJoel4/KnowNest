import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hashPassword, keyHint, parseKeyring, verifyPassword, sha256, randomToken } from "@/lib/server/crypto";

const k1 = parseKeyring("v1:" + Buffer.alloc(32, 1).toString("base64"));
const k12 = parseKeyring(["v1:" + Buffer.alloc(32, 1).toString("base64"), "v2:" + Buffer.alloc(32, 2).toString("base64")].join(","));

describe("credential encryption", () => {
  it("round-trips a secret", () => {
    const enc = encryptSecret("sk-test-123456789", "user:a:openai", k1);
    expect(enc.ciphertext).not.toContain("sk-test");
    expect(decryptSecret(enc, "user:a:openai", k1)).toBe("sk-test-123456789");
  });

  it("uses a fresh IV every time", () => {
    const a = encryptSecret("same", "ctx", k1);
    const b = encryptSecret("same", "ctx", k1);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("refuses to decrypt under a different context (AAD binding)", () => {
    const enc = encryptSecret("secret", "user:a:openai", k1);
    expect(() => decryptSecret(enc, "user:b:openai", k1)).toThrow();
  });

  it("detects tampering", () => {
    const enc = encryptSecret("secret", "ctx", k1);
    const bytes = Buffer.from(enc.ciphertext, "base64");
    bytes[0] ^= 0xff;
    expect(() => decryptSecret({ ...enc, ciphertext: bytes.toString("base64") }, "ctx", k1)).toThrow();
  });

  it("supports key rotation: new data uses the newest key, old data still decrypts", () => {
    const old = encryptSecret("legacy", "ctx", k1);
    expect(old.keyVersion).toBe(1);
    const fresh = encryptSecret("fresh", "ctx", k12);
    expect(fresh.keyVersion).toBe(2);
    expect(decryptSecret(old, "ctx", k12)).toBe("legacy");
    expect(decryptSecret(fresh, "ctx", k12)).toBe("fresh");
  });

  it("validates keyring format", () => {
    expect(() => parseKeyring("nope")).toThrow();
    expect(() => parseKeyring("v1:" + Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
  });

  it("only exposes the last four characters in hints", () => {
    expect(keyHint("sk-abcdefghijklmnop")).toBe("••••mnop");
    expect(keyHint("short")).toBe("••••");
  });
});

describe("passwords and tokens", () => {
  it("hashes and verifies passwords", async () => {
    const hash = await hashPassword("correct horse 1");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse 1", hash)).toBe(true);
    expect(await verifyPassword("wrong horse 1", hash)).toBe(false);
    expect(await verifyPassword("anything", "garbage")).toBe(false);
  });

  it("produces random URL-safe tokens and stable hashes", () => {
    const t = randomToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(randomToken()).not.toBe(t);
    expect(sha256("x")).toBe(sha256("x"));
  });
});
