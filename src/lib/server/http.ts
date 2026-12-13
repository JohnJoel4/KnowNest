import "server-only";
import { z, ZodError, type ZodType } from "zod";
import { sha256 } from "./crypto";
import { logger } from "./logger";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const errors = {
  badRequest: (message = "The request is invalid.", details?: unknown) => new ApiError(400, "bad_request", message, details),
  unauthorized: (message = "Please sign in to continue.") => new ApiError(401, "unauthorized", message),
  forbidden: (message = "You do not have access to this resource.") => new ApiError(403, "forbidden", message),
  notFound: (message = "Not found.") => new ApiError(404, "not_found", message),
  conflict: (message: string) => new ApiError(409, "conflict", message),
  tooMany: (retryAfterSec: number) =>
    new ApiError(429, "rate_limited", "Too many requests. Please slow down and try again shortly.", undefined, {
      "Retry-After": String(retryAfterSec),
    }),
};

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    return json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status, headers: err.headers });
  }
  if (err instanceof ZodError) {
    return json(
      { error: { code: "validation_error", message: "Some fields are invalid.", details: z.flattenError(err).fieldErrors } },
      { status: 400 },
    );
  }
  logger.error("unhandled_error", { error: err instanceof Error ? err.message : String(err) });
  return json({ error: { code: "internal_error", message: "Something went wrong on our side. Please try again." } }, { status: 500 });
}

const MAX_JSON_BYTES = 256 * 1024;

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) throw errors.badRequest("Expected a JSON body.");
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new ApiError(413, "payload_too_large", "The request body is too large.");
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw errors.badRequest("The request body is not valid JSON.");
  }
  return schema.parse(data);
}

/**
 * Cross-site request forgery guard for state-changing requests. Session
 * cookies are SameSite=Lax, and we additionally require that browsers send an
 * Origin (or Referer) that matches the host serving the API.
 */
export function assertSameOrigin(req: Request): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const origin = req.headers.get("origin") ?? req.headers.get("referer");
  if (!origin || !host) throw errors.forbidden("Cross-site request blocked.");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw errors.forbidden("Cross-site request blocked.");
  }
  if (originHost !== host) throw errors.forbidden("Cross-site request blocked.");
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

/** IPs are stored only as salted hashes. */
export function ipHash(req: Request): string {
  return sha256(`ip:${clientIp(req)}:${sha256(process.env.ENCRYPTION_KEYS ?? "")}`).slice(0, 32);
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route handler with CSRF protection and uniform error handling. */
export function route<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      assertSameOrigin(req);
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
