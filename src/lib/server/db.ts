import "server-only";
import postgres from "postgres";
import { env } from "./env";

type Sql = ReturnType<typeof postgres>;

const globalForDb = globalThis as unknown as { __knSql?: Sql };

/**
 * A single pooled client per server instance. `prepare: false` keeps the
 * client compatible with transaction-mode poolers such as Supavisor/PgBouncer.
 */
export function getSql(): Sql {
  if (!globalForDb.__knSql) {
    globalForDb.__knSql = postgres(env.databaseUrl, {
      max: Number(process.env.DATABASE_POOL_SIZE ?? 5),
      prepare: false,
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
      connection: { search_path: "kn, extensions" },
    });
  }
  return globalForDb.__knSql;
}

export const sql: Sql = new Proxy((() => {}) as unknown as Sql, {
  apply(_t, _this, args) {
    return (getSql() as unknown as (...a: unknown[]) => unknown)(...args);
  },
  get(_t, prop) {
    const real = getSql() as unknown as Record<string | symbol, unknown>;
    const value = real[prop];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});
