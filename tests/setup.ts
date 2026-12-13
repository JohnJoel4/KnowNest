// Test environment. Integration tests use a dedicated database (never the dev or production one).
process.env.DATABASE_URL ??= "postgres://knownest_app:localdev@localhost:5432/knownest_test";
process.env.ENCRYPTION_KEYS ??= "v1:" + Buffer.alloc(32, 7).toString("base64");
process.env.ADMIN_EMAILS ??= "admin@test.local";
process.env.ENABLE_MOCK_PROVIDER = "1";
process.env.CRON_SECRET ??= "test-cron-secret";
