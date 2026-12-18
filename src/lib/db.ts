import "server-only";
import mysql, { type Pool, type PoolOptions } from "mysql2/promise";

declare global {
  // Reuse the pool during Next.js development hot reloads.
  // eslint-disable-next-line no-var
  var __enternsMysqlPool: Pool | undefined;
}

function createPool(): Pool {
  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  const password = process.env.MYSQL_PASSWORD;

  if (!host || !user || !database || !password) {
    throw new Error("MySQL is not configured. Set MYSQL_HOST, MYSQL_USER, MYSQL_DATABASE and MYSQL_PASSWORD.");
  }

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
