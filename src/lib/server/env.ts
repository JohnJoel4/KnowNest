import "server-only";

/**
 * Centralised, validated access to server-side configuration.
 * Values are read lazily so that builds do not require secrets.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export const env = {
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  /** Base64 encoded 32 byte key(s). Format: "v1:<base64>,v2:<base64>"; the last entry encrypts new data. */
  get encryptionKeys() {
    return required("ENCRYPTION_KEYS");
  },
  get adminEmails(): string[] {
    return (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  },
  get mockProviderEnabled() {
    return process.env.ENABLE_MOCK_PROVIDER === "1";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get appUrl() {
    return process.env.APP_URL ?? "";
  },
};
