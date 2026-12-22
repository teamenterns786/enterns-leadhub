/* eslint-disable @typescript-eslint/no-explicit-any -- mysql2 rows are runtime-shaped; route inputs are validated before use. */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession, verifyPassword } from "@/lib/auth";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  let body: { employeeId?: string; password?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const employeeId = String(body.employeeId || "").trim(); const password = String(body.password || "");
  if (!employeeId || !password || employeeId.length > 60 || password.length > 200) return NextResponse.json({ error: "Employee ID and password are required." }, { status: 400 });
  const [rows] = await db.execute<any[]>(`SELECT u.id,u.email,u.password_hash,u.status FROM users u JOIN employee_profiles ep ON ep.user_id=u.id WHERE ep.employee_code=? AND u.deleted_at IS NULL LIMIT 1`, [employeeId]);
  const user = rows[0]; const valid = user ? await verifyPassword(password, user.password_hash) : false;
  await db.execute("INSERT INTO login_logs (user_id,email_attempted,success,ip_address,user_agent) VALUES (?,?,?,?,?)", [user?.id || null, user?.email || employeeId, valid && user.status === "active" ? 1 : 0, request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null, request.headers.get("user-agent")?.slice(0,500) || null]);
  if (!valid || user.status !== "active") return NextResponse.json({ error: "Invalid credentials or inactive account." }, { status: 401 });
  await createSession(Number(user.id));
  await db.execute("UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?", [user.id]);
  return NextResponse.json({ status: "ok" });
}
