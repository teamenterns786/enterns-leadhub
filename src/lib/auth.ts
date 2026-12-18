/* eslint-disable @typescript-eslint/no-explicit-any -- mysql2 rows are runtime-shaped; route inputs are validated before use. */
import "server-only";
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";

const scrypt = promisify(scryptCallback);
const COOKIE = process.env.AUTH_COOKIE_NAME || "enterns_session";
const SESSION_DAYS = Math.min(30, Math.max(1, Number(process.env.AUTH_SESSION_DAYS || 7)));
export type AppRole = "admin" | "salesperson" | "artist" | "hr";
export type AuthUser = { id: number; email: string; full_name: string; status: string; roles: AppRole[]; employee_code: string | null; joining_date: string | null };

export function hashToken(token: string): string { return createHash("sha256").update(token).digest("hex"); }
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, digest] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !digest) return false;
  try {
    const expected = Buffer.from(digest, "hex");
    const actual = (await scrypt(password, salt, expected.length)) as Buffer;
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch { return false; }
}
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12 || password.length > 200) throw new Error("Password must be 12–200 characters.");
  const salt = randomBytes(16).toString("hex");
  const digest = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${digest.toString("hex")}`;
}
export async function createSession(userId: number): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  const h = await headers();
  await db.execute("INSERT INTO user_sessions (user_id, session_token_hash, ip_address, user_agent, expires_at) VALUES (?, ?, ?, ?, ?)", [userId, tokenHash, h.get("x-forwarded-for")?.split(",")[0]?.trim() || null, h.get("user-agent")?.slice(0,500) || null, expires]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}
export async function getCurrentUser(): Promise<AuthUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [rows] = await db.execute<any[]>(`SELECT u.id, u.email, u.full_name, u.status, ep.employee_code, ep.joining_date,
    GROUP_CONCAT(DISTINCT r.role_key ORDER BY r.role_key) AS role_keys
    FROM user_sessions s JOIN users u ON u.id=s.user_id
    LEFT JOIN employee_profiles ep ON ep.user_id=u.id
    LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id
    WHERE s.session_token_hash=? AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP() AND u.status='active' AND u.deleted_at IS NULL
    GROUP BY u.id LIMIT 1`, [hashToken(token)]);
  const row = rows[0];
  if (!row) return null;
  return { id: Number(row.id), email: row.email, full_name: row.full_name, status: row.status, roles: String(row.role_keys || "").split(",").filter(Boolean) as AppRole[], employee_code: row.employee_code, joining_date: row.joining_date };
}
export async function revokeCurrentSession(): Promise<void> {
  const jar = await cookies(); const token = jar.get(COOKIE)?.value;
  if (token) await db.execute("UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE session_token_hash=? AND revoked_at IS NULL", [hashToken(token)]);
  jar.delete(COOKIE);
}
export function hasRole(user: AuthUser, allowed: AppRole[]): boolean { return user.roles.some(role => allowed.includes(role)); }
