import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;

function clients() {
  if (!url || !anon || !service) throw new Error("Supabase server configuration is incomplete. Set SUPABASE_SERVICE_ROLE_KEY.");
  return {
    auth: createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }),
    admin: createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
  };
}
async function requireAdmin(request: NextRequest) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) } as const;
  const c = clients();
  const { data: { user }, error } = await c.auth.auth.getUser(token);
  if (error || !user) return { error: NextResponse.json({ error: "Invalid session." }, { status: 401 }) } as const;
  const [{ data: profile, error: profileError }, { data: owner, error: ownerError }] = await Promise.all([
    c.admin.from("profiles").select("id,role,status").eq("id", user.id).maybeSingle(),
    c.admin.from("owner_profiles").select("auth_user_id").eq("auth_user_id", user.id).eq("status", "active").maybeSingle()
  ]);
  if (profileError || ownerError) {
    return { error: NextResponse.json({ error: "Owner authorization could not be verified." }, { status: 503 }) } as const;
  }
  if (!profile || profile.role !== "admin" || profile.status !== "active" || !owner) {
    return { error: NextResponse.json({ error: "Permanent Owner access required." }, { status: 403 }) } as const;
  }
  return { admin: c.admin, actorId: user.id } as const;
}
export async function POST(request: NextRequest) {
  try {
    const gate = await requireAdmin(request); if ("error" in gate) return gate.error;
    const body = await request.json();
    const fullName = String(body.full_name || "").trim();
    const employeeId = String(body.employee_id || "").trim().toUpperCase();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const role = String(body.role || "");
    const source = String(body.source || "").trim().slice(0, 200);
    if (!fullName || fullName.length > 160 || !/^[A-Z0-9_-]{2,32}$/.test(employeeId) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        password.length < 12 || password.length > 200 ||
        !["salesperson","artist","hr"].includes(role)) {
      return NextResponse.json({ error: "Name, employee ID, email, a 12+ character temporary password and a non-admin role are required." }, { status: 400 });
    }
    const { data: existing, error: lookupError } = await gate.admin.from("profiles").select("id").ilike("employee_id", employeeId).maybeSingle();
    if (lookupError) return NextResponse.json({ error: lookupError.message }, { status: 500 });
    if (existing) return NextResponse.json({ error: "Employee ID already exists." }, { status: 409 });
    const { data: created, error: authError } = await gate.admin.auth.admin.createUser({ email: `${employeeId.toLowerCase()}@enterns.local`, password, email_confirm: true, user_metadata: { full_name: fullName, contact_email: email } });
    if (authError || !created.user) return NextResponse.json({ error: authError?.message || "Could not create login account." }, { status: 400 });
    const { error: profileError } = await gate.admin.from("profiles").insert({
      id: created.user.id, employee_id: employeeId, full_name: fullName, role, source: source || null,
      status: "active", employee_management_state: "active", must_change_password: true, password_changed_at: new Date().toISOString()
    });
    if (profileError) {
      await gate.admin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json({ error: profileError.message }, { status: 400 });
    }
    await gate.admin.from("audit_logs").insert({ actor_id: gate.actorId, action: "employee.created", entity_type: "profile", entity_id: created.user.id, detail: { employee_id: employeeId, role } });
    return NextResponse.json({ employee: { id: created.user.id, employee_id: employeeId, full_name: fullName, role, status: "active" } }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Employee creation failed." }, { status: 500 });
  }
}
export async function PATCH(request: NextRequest) {
  try {
    const gate = await requireAdmin(request); if ("error" in gate) return gate.error;
    const body = await request.json();
    const id = String(body.id || "");
    const status = String(body.status || "");
    if (!id || !["active","frozen","deleted"].includes(status)) return NextResponse.json({ error: "Valid employee and status are required." }, { status: 400 });
    if (id === gate.actorId) return NextResponse.json({ error: "You cannot freeze or delete your own admin account." }, { status: 400 });
    const { data: target, error: targetError } = await gate.admin.from("profiles").select("id,role,status,employee_management_state").eq("id", id).maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: targetError?.message || "Employee not found." }, { status: 404 });
    if (target.role === "admin") return NextResponse.json({ error: "Admin accounts cannot be changed from employee management." }, { status: 403 });
    if (target.employee_management_state === "deleted" && status !== "deleted") {
      return NextResponse.json({ error: "Deleted employee accounts cannot be reactivated." }, { status: 409 });
    }
    const { error: authStatusError } = await gate.admin.auth.admin.updateUserById(id, { ban_duration: status === "active" ? "none" : "876000h" });
    if (authStatusError) return NextResponse.json({ error: authStatusError.message }, { status: 502 });
    const { error: profileError } = await gate.admin.from("profiles")
      .update({
        status: status === "active" ? "active" : "inactive",
        employee_management_state: status
      })
      .eq("id", id);
    if (profileError) {
      const previousBan = target.status === "active" ? "none" : "876000h";
      const { error: rollbackError } = await gate.admin.auth.admin.updateUserById(id, { ban_duration: previousBan });
      if (rollbackError) {
        return NextResponse.json({ error: `Profile status update failed (${profileError.message}); Auth status rollback also failed (${rollbackError.message}).` }, { status: 500 });
      }
      return NextResponse.json({ error: profileError.message }, { status: 400 });
    }
    await gate.admin.from("audit_logs").insert({ actor_id: gate.actorId, action: `employee.${status}`, entity_type: "profile", entity_id: id, detail: { previous_status: target.status, status } });
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Employee update failed." }, { status: 500 });
  }
}
