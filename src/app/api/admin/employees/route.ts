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
    const role = body.role == null ? null : String(body.role);
    if (!id || (status && !["active","frozen","deleted"].includes(status)) || (role && !["salesperson","artist","hr"].includes(role)) || (!status && !role)) return NextResponse.json({ error: "Valid employee, status or role are required." }, { status: 400 });
    if (id === gate.actorId) return NextResponse.json({ error: "You cannot freeze or delete your own admin account." }, { status: 400 });
    const { data: target, error: targetError } = await gate.admin.from("profiles").select("id,role,status,employee_management_state").eq("id", id).maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: targetError?.message || "Employee not found." }, { status: 404 });
    if (target.role === "admin") return NextResponse.json({ error: "Admin accounts cannot be changed from employee management." }, { status: 403 });
    if (role) {
      const { error: roleError } = await gate.admin.from("profiles").update({ role }).eq("id", id);
      if (roleError) return NextResponse.json({ error: roleError.message }, { status: 400 });
      await gate.admin.from("audit_logs").insert({ actor_id: gate.actorId, action: "employee.role_changed", entity_type: "profile", entity_id: id, detail: { previous_role: target.role, role } });
      if (!status) return NextResponse.json({ status: "ok", role });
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
    await gate.admin.from("audit_logs").insert({ actor_id: gate.actorId, action: `employee.${status === "active" && target.employee_management_state === "deleted" ? "restored" : status}`, entity_type: "profile", entity_id: id, detail: { previous_status: target.status, status } });
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Employee update failed." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const gate = await requireAdmin(request); if ("error" in gate) return gate.error;
    const body = await request.json();
    const id = String(body.id || "");
    const confirmation = String(body.confirmation || "");
    if (!id || confirmation !== "PERMANENTLY DELETE") return NextResponse.json({ error: "Type PERMANENTLY DELETE to confirm this action." }, { status: 400 });
    if (id === gate.actorId) return NextResponse.json({ error: "You cannot delete your own account." }, { status: 400 });
    const { data: target, error: targetError } = await gate.admin.from("profiles").select("id,role,employee_id").eq("id", id).maybeSingle();
    if (targetError || !target) return NextResponse.json({ error: targetError?.message || "Employee not found." }, { status: 404 });
    if (target.role === "admin") return NextResponse.json({ error: "Admin accounts cannot be permanently deleted here." }, { status: 403 });
    const checkRef = async (label: string, query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
      const result = await query;
      return { label, count: result.count || 0, error: result.error?.message || null };
    };
    const refs = await Promise.all([
      checkRef("audit logs", gate.admin.from("audit_logs").select("id",{count:"exact",head:true}).or("actor_id.eq."+id+",entity_id.eq."+id)),
      checkRef("leads", gate.admin.from("leads").select("id",{count:"exact",head:true}).or("created_by.eq."+id+",original_creator_id.eq."+id+",assigned_to.eq."+id)),
      checkRef("projects", gate.admin.from("projects").select("id",{count:"exact",head:true}).or("artist_id.eq."+id+",salesperson_id.eq."+id+",source_salesperson_id.eq."+id+",completion_reviewed_by.eq."+id)),
      checkRef("follow-ups", gate.admin.from("follow_ups").select("id",{count:"exact",head:true}).eq("owner_id",id)),
      checkRef("payments", gate.admin.from("client_payments").select("id",{count:"exact",head:true}).eq("created_by",id)),
      checkRef("payouts", gate.admin.from("payouts").select("id",{count:"exact",head:true}).or("payee_id.eq."+id+",created_by.eq."+id)),
      checkRef("team membership", gate.admin.from("team_members").select("team_id",{count:"exact",head:true}).eq("user_id",id)),
      checkRef("team messages", gate.admin.from("team_messages").select("id",{count:"exact",head:true}).eq("sender_id",id)),
      checkRef("notifications", gate.admin.from("notifications").select("id",{count:"exact",head:true}).eq("user_id",id)),
      checkRef("project daily updates", gate.admin.from("project_daily_updates").select("id",{count:"exact",head:true}).eq("author_id",id)),
      checkRef("lead activity", gate.admin.from("lead_activities").select("id",{count:"exact",head:true}).eq("actor_id",id)),
      checkRef("project history", gate.admin.from("project_updates").select("id",{count:"exact",head:true}).eq("author_id",id)),
      checkRef("commission history", gate.admin.from("commission_versions").select("id",{count:"exact",head:true}).eq("created_by",id)),
      checkRef("commission settings", gate.admin.from("commission_settings").select("id",{count:"exact",head:true}).eq("updated_by",id)),
      checkRef("created teams", gate.admin.from("teams").select("id",{count:"exact",head:true}).eq("created_by",id))
    ]);
    const blocked = refs.filter((entry) => entry.error || entry.count > 0).map((entry) => entry.error ? entry.label + " (verification failed)" : entry.label);
    if (blocked.length) return NextResponse.json({ error: "Cannot permanently delete this employee because linked history exists: " + blocked.join(", ") + ". The account remains archived and inaccessible; historical records are preserved." }, { status: 409 });
    const { error: privateError } = await gate.admin.from("profile_private").delete().eq("user_id",id);
    if (privateError) return NextResponse.json({ error: privateError.message }, { status: 409 });
    const { error: publicError } = await gate.admin.from("profile_public").delete().eq("user_id",id);
    if (publicError) return NextResponse.json({ error: publicError.message }, { status: 409 });
    const { error: authDeleteError } = await gate.admin.auth.admin.deleteUser(id);
    if (authDeleteError) return NextResponse.json({ error: authDeleteError.message }, { status: 409 });
    return NextResponse.json({ status: "permanently_deleted", employee_id: target.employee_id });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Permanent deletion failed." }, { status: 500 });
  }
}
