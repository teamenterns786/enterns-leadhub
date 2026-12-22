import "server-only";
import mysql, { type Pool, type PoolOptions } from "mysql2/promise";

function createPool(): Pool {
  // Do not fail during Next.js build-time module evaluation. Missing credentials
  // are reported by the database health check when a request actually connects.
  // Prefer explicit MYSQL_* overrides; fall back to TiDB integration variables.
  const tidbHost = process.env.TIDB_HOST;
  const host = process.env.MYSQL_HOST || tidbHost || "127.0.0.1";
  const user = process.env.MYSQL_USER || process.env.TIDB_USER || "root";
  const database = process.env.MYSQL_DATABASE || process.env.TIDB_DATABASE || "enterns";
  const password = process.env.MYSQL_PASSWORD || process.env.TIDB_PASSWORD || "";

  const options: PoolOptions = {
    host,
    port: Number(process.env.MYSQL_PORT || process.env.TIDB_PORT || (tidbHost ? 4000 : 3306)),
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 5),
    queueLimit: 0,
    charset: "utf8mb4",
    timezone: "Z",
    enableKeepAlive: true,
    // TiDB Cloud requires TLS. Keep MYSQL_SSL override for existing deployments.
    ssl: process.env.MYSQL_SSL === "true" || Boolean(tidbHost) ? {} : undefined
  };

  return mysql.createPool(options);
}

export const db = createPool();

export async function checkDatabaseConnection(): Promise<void> {
  const connection = await db.getConnection();
  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}
