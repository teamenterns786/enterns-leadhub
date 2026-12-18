import "server-only";
import mysql, { type Pool, type PoolOptions } from "mysql2/promise";

declare global {
  // Reuse the pool during Next.js development hot reloads.
  // eslint-disable-next-line no-var
  var __enternsMysqlPool: Pool | undefined;
}

function createPool(): Pool {
  // Do not fail during Next.js build-time module evaluation. Missing credentials
  // are reported by the database health check when a request actually connects.
  const host = process.env.MYSQL_HOST || "127.0.0.1";
  const user = process.env.MYSQL_USER || "root";
  const database = process.env.MYSQL_DATABASE || "enterns";
  const password = process.env.MYSQL_PASSWORD || "";

  const options: PoolOptions = {
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 5),
    queueLimit: 0,
    charset: "utf8mb4",
    timezone: "Z",
    enableKeepAlive: true,
    ssl: process.env.MYSQL_SSL === "true" ? {} : undefined
  };

  return mysql.createPool(options);
}

export const db = globalThis.__enternsMysqlPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  globalThis.__enternsMysqlPool = db;
}

export async function checkDatabaseConnection(): Promise<void> {
  const connection = await db.getConnection();
  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}
