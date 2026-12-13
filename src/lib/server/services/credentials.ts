import "server-only";
import { sql } from "../db";
import { decryptSecret, encryptSecret, keyHint } from "../crypto";
import { errors } from "../http";
import { getAdapter, enabledProviders } from "@/lib/providers/registry";
import { SUGGESTED_MODELS, PROVIDER_META } from "@/lib/providers/catalog";
import { ProviderError, type ModelInfo, type ProviderId } from "@/lib/providers/types";
import { recordUsage } from "./usage";
import { getEmbeddingAdapter } from "@/lib/providers/embeddings";

export interface ProviderStatus {
  provider: ProviderId;
  name: string;
  connected: boolean;
  status: "valid" | "invalid" | "unverified" | "not_connected";
  keyHint: string | null;
  lastValidatedAt: string | null;
  lastError: string | null;
  models: ModelInfo[];
  updatedAt: string | null;
  supportsEmbeddings: boolean;
}

interface CredRow {
  provider: ProviderId;
  key_hint: string;
  status: "valid" | "invalid" | "unverified";
  last_validated_at: Date | null;
  last_error: string | null;
  models: ModelInfo[];
  updated_at: Date;
}

function aad(workspaceId: string, provider: string) {
  return `knownest:credential:${workspaceId}:${provider}`;
}

/** Public status for every provider. Never includes key material. */
export async function listProviderStatus(workspaceId: string): Promise<ProviderStatus[]> {
  const rows = await sql<CredRow[]>`
    select provider, key_hint, status, last_validated_at, last_error, models, updated_at
    from kn.provider_credentials where workspace_id = ${workspaceId}
  `;
  return enabledProviders().map((provider) => {
    const row = rows.find((r) => r.provider === provider);
    return {
      provider,
      name: PROVIDER_META[provider].name,
      connected: Boolean(row),
      status: row ? row.status : "not_connected",
      keyHint: row?.key_hint ?? null,
      lastValidatedAt: row?.last_validated_at ? new Date(row.last_validated_at).toISOString() : null,
      lastError: row?.last_error ?? null,
      models: row && row.models.length ? row.models : SUGGESTED_MODELS[provider],
      updatedAt: row ? new Date(row.updated_at).toISOString() : null,
      supportsEmbeddings: Boolean(getEmbeddingAdapter(provider)),
    };
  });
}

async function validate(workspaceId: string, provider: ProviderId, apiKey: string): Promise<{ models: ModelInfo[] } | { error: ProviderError }> {
  const started = Date.now();
  try {
    const models = await getAdapter(provider).listModels(apiKey, AbortSignal.timeout(15_000));
    await recordUsage({ workspaceId, userId: null, provider, model: "-", kind: "validate", success: true, latencyMs: Date.now() - started });
    return { models: models.length ? models : SUGGESTED_MODELS[provider] };
  } catch (err) {
    const pe =
      err instanceof ProviderError
        ? err
        : new ProviderError(provider, err instanceof Error && err.name === "TimeoutError" ? "timeout" : "unknown");
    await recordUsage({ workspaceId, userId: null, provider, model: "-", kind: "validate", success: false, errorCode: pe.code, latencyMs: Date.now() - started });
    return { error: pe };
  }
}

/**
 * Validates the key against the provider and stores it encrypted. Keys that
 * the provider rejects as invalid are not stored. Transient failures (network,
 * rate limits) store the key as "unverified" so the user is not blocked.
 */
export async function saveCredential(workspaceId: string, provider: ProviderId, apiKey: string): Promise<ProviderStatus> {
  const key = apiKey.trim();
  const result = await validate(workspaceId, provider, key);
  if ("error" in result && ["invalid_key", "permission_denied"].includes(result.error.code)) {
    throw errors.badRequest(result.error.userMessage);
  }
  const enc = encryptSecret(key, aad(workspaceId, provider));
  const status = "error" in result ? "unverified" : "valid";
  const models = "error" in result ? SUGGESTED_MODELS[provider] : result.models;
  const lastError = "error" in result ? result.error.userMessage : null;
  await sql`
    insert into kn.provider_credentials
      (workspace_id, provider, ciphertext, iv, auth_tag, key_version, key_hint, status, last_error, last_validated_at, models)
    values
      (${workspaceId}, ${provider}, ${enc.ciphertext}, ${enc.iv}, ${enc.authTag}, ${enc.keyVersion}, ${keyHint(key)},
       ${status}, ${lastError}, ${status === "valid" ? new Date() : null}, ${JSON.stringify(models)}::text::jsonb)
    on conflict (workspace_id, provider) do update set
      ciphertext = excluded.ciphertext, iv = excluded.iv, auth_tag = excluded.auth_tag,
      key_version = excluded.key_version, key_hint = excluded.key_hint, status = excluded.status,
      last_error = excluded.last_error, last_validated_at = excluded.last_validated_at,
      models = excluded.models, updated_at = now()
  `;
  const all = await listProviderStatus(workspaceId);
  return all.find((s) => s.provider === provider)!;
}

export async function revalidateCredential(workspaceId: string, provider: ProviderId): Promise<ProviderStatus> {
  const apiKey = await getApiKey(workspaceId, provider);
  if (!apiKey) throw errors.notFound("This provider is not connected.");
  const result = await validate(workspaceId, provider, apiKey);
  if ("error" in result) {
    const invalid = ["invalid_key", "permission_denied"].includes(result.error.code);
    await sql`
      update kn.provider_credentials
      set status = ${invalid ? "invalid" : "unverified"}, last_error = ${result.error.userMessage}, updated_at = now()
      where workspace_id = ${workspaceId} and provider = ${provider}
    `;
  } else {
    await sql`
      update kn.provider_credentials
      set status = 'valid', last_error = null, last_validated_at = now(), models = ${JSON.stringify(result.models)}::text::jsonb, updated_at = now()
      where workspace_id = ${workspaceId} and provider = ${provider}
    `;
  }
  const all = await listProviderStatus(workspaceId);
  return all.find((s) => s.provider === provider)!;
}

export async function deleteCredential(workspaceId: string, provider: ProviderId): Promise<boolean> {
  const rows = await sql`delete from kn.provider_credentials where workspace_id = ${workspaceId} and provider = ${provider} returning id`;
  return rows.length > 0;
}

/** Server-only: returns the decrypted key for a provider call. Never send this to a client. */
export async function getApiKey(workspaceId: string, provider: ProviderId): Promise<string | null> {
  const [row] = await sql<{ ciphertext: string; iv: string; auth_tag: string; key_version: number }[]>`
    select ciphertext, iv, auth_tag, key_version from kn.provider_credentials
    where workspace_id = ${workspaceId} and provider = ${provider}
  `;
  if (!row) return null;
  return decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.auth_tag, keyVersion: row.key_version }, aad(workspaceId, provider));
}

export async function markCredentialInvalid(workspaceId: string, provider: ProviderId, message: string): Promise<void> {
  await sql`
    update kn.provider_credentials set status = 'invalid', last_error = ${message}, updated_at = now()
    where workspace_id = ${workspaceId} and provider = ${provider}
  `;
}
