import postgres from "postgres";

/**
 * Clears rate-limit counters before a local run so repeated runs from
 * 127.0.0.1 don't trip the login/upload limits. Only runs when
 * E2E_RESET_DATABASE_URL points at a local development database.
 */
export default async function globalSetup() {
  const url = process.env.E2E_RESET_DATABASE_URL;
  if (!url) return;
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`delete from kn.rate_limits`;
  } finally {
    await sql.end();
  }
}
