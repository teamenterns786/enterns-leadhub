import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";

const required = ["MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PASSWORD"];
const missing = required.filter((key) => !process.env[key]?.trim());
if (missing.length) {
  console.error(`Missing required MySQL environment variables: ${missing.join(", ")}`);
  console.error("Load your local environment first, e.g. node --env-file=.env.local scripts/migrate.mjs");
  process.exit(1);
}

const connection = await mysql.createConnection({
  host: process.env.MYSQL_HOST,
  port: Number(process.env.MYSQL_PORT || 3306),
  database: process.env.MYSQL_DATABASE,
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
  charset: "utf8mb4",
  timezone: "Z",
  multipleStatements: false,
  ssl: process.env.MYSQL_SSL === "true" ? {} : undefined,
});

const lockName = "enterns_leadhub_schema_migrations";
let lockAcquired = false;

try {
  const [lockRows] = await connection.query("SELECT GET_LOCK(?, 30) AS acquired", [lockName]);
  lockAcquired = Number(lockRows[0]?.acquired) === 1;
  if (!lockAcquired) throw new Error("Could not acquire the database migration lock.");

  await connection.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_name VARCHAR(190) NOT NULL PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const directory = path.join(process.cwd(), "database", "migrations");
  const files = (await readdir(directory))
    .filter((name) => /^\\d+_[a-zA-Z0-9_-]+\\.sql$/.test(name))
    .filter((name) => /^\d+_[a-zA-Z0-9_-]+\.sql$/.test(name))

  if (files.length === 0) {
    console.log("No SQL migrations found.");
  }

  for (const filename of files) {
    const sql = await readFile(path.join(directory, filename), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const [existingRows] = await connection.query(
      "SELECT checksum FROM schema_migrations WHERE migration_name = ?",
      [filename],
    );
    const existing = existingRows[0];

    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`Applied migration ${filename} was modified. Add a new migration instead.`);
      }
      console.log(`SKIP ${filename} (already applied)`);
      continue;
    }

    // Current migrations contain ordinary DDL/DML only; no stored procedures or DELIMITER blocks.
    const statements = sql
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);

    console.log(`APPLY ${filename} (${statements.length} statements)`);
    for (const statement of statements) {
      await connection.query(statement);
    }

    await connection.query(
      "INSERT INTO schema_migrations (migration_name, checksum) VALUES (?, ?)",
      [filename, checksum],
    );
    console.log(`DONE ${filename}`);
  }

  console.log("Database migrations finished successfully.");
} catch (error) {
  console.error("Database migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  if (lockAcquired) {
    await connection.query("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => undefined);
  }
  await connection.end();
}
