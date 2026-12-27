import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function POST(request: NextRequest) {
  try {
    if (!url || !anon || !service) return NextResponse.json({ error: "Server auth configuration is incomplete." }, { status: 500 });
    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (authError || !user) return NextResponse.json({ error: "Invalid session." }, { status: 401 });
    const [{ data: actor, error: actorError }, { data: owner, error: ownerError }] = await Promise.all([
      admin.from("profiles").select("id,role,status").eq("id", user.id).maybeSingle(),
      admin.from("owner_profiles").select("auth_user_id").eq("auth_user_id", user.id).eq("status", "active").maybeSingle()
    ]);
    if (actorError || ownerError) return NextResponse.json({ error: "Owner authorization could not be verified." }, { status: 503 });
    if (!actor || actor.role !== "admin" || actor.status !== "active" || !owner) return NextResponse.json({ error: "Permanent Owner access required." }, { status: 403 });
    const body = await request.json();
    const id = String(body.id || "");
    if (!id || id === user.id) return NextResponse.json({ error: "Select another employee account." }, { status: 400 });
    const { data: target, error: targetError } = await admin.from("profiles").select("id,employee_id,role,status,employee_management_state").eq("id", id).maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: targetError?.message || "Employee not found." }, { status: 404 });
    if (target.role === "admin" || target.employee_management_state === "deleted") return NextResponse.json({ error: "Only non-admin, non-retired employee accounts can be reset." }, { status: 403 });
    const temporaryPassword = randomBytes(24).toString("base64url").slice(0, 24) + "aA7!";
    const { error: passwordError } = await admin.auth.admin.updateUserById(id, { password: temporaryPassword });
    if (passwordError) return NextResponse.json({ error: passwordError.message }, { status: 400 });
    const { error: profileError } = await admin.from("profiles").update({ must_change_password: true, password_changed_at: new Date().toISOString() }).eq("id", id);
    if (profileError) return NextResponse.json({ error: "Password reset, but the password-change flag could not be saved. Contact support." }, { status: 500 });
    await admin.from("audit_logs").insert({ actor_id: user.id, action: "employee.password_reset", entity_type: "profile", entity_id: id, detail: { employee_id: target.employee_id } });
    return NextResponse.json({ temporary_password: temporaryPassword, employee_id: target.employee_id });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Password reset failed." }, { status: 500 });
  }
}
