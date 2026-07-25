import "dotenv/config";
import pg from "pg";
import Redis from "ioredis";

/**
 * Postgres stores the permanent record: users, sessions, attendance rows.
 * Redis stores whatever is live right now, using TTLs so sessions expire on
 * their own without a cleanup job.
 */

/** Hosting providers inject the connection string under different names. */
function postgresUrl() {
  const names = ["DB_URL", "POSTGRES_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"];
  for (const name of names) {
    // Neon's copy button appends channel_binding, which node-postgres can't negotiate.
    const url = (process.env[name] || "").trim().replace(/[?&]channel_binding=require/gi, "");
    if (/^postgres(ql)?:\/\/[^@]+@.+/i.test(url)) return url;
  }
  return "";
}

const url = postgresUrl();
const isLocal = /localhost|127\.0\.0\.1/.test(url);

export const db = new pg.Pool({
  connectionString: url,
  // Serverless functions get one connection each; a long-lived server can pool.
  max: process.env.VERCEL ? 1 : 10,
  connectionTimeoutMillis: 20000,
  ...(url && !isLocal && { ssl: { rejectUnauthorized: false } }),
});

const redisUrl = process.env.REDIS_URL || process.env.UPSTASH_REDIS_URL || "";

export const redis = new Redis(redisUrl, {
  lazyConnect: true,
  maxRetriesPerRequest: 3,
  retryStrategy: (attempt) => Math.min(attempt * 1000, 30000),
  ...(redisUrl.startsWith("rediss://") && { tls: { rejectUnauthorized: false } }),
});

// Log and keep going: a Redis outage should not take the whole process down.
redis.on("error", (error) => console.error("Redis:", error.message));
redis.connect().catch((error) => console.error("Redis connect failed:", error.message));
