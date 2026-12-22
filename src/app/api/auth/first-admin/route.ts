import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const setupToken = process.env.FIRST_ADMIN_SETUP_TOKEN;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!setupToken || !url || !service) return NextResponse.json({ error: "First-admin setup is not configured. Set FIRST_ADMIN_SETUP_TOKEN and SUPABASE_SERVICE_ROLE_KEY on the server." }, { status: 503 });
    const supplied = request.headers.get("x-first-admin-token") || "";
    if (supplied.length !== setupToken.length || supplied !== setupToken) return NextResponse.json({ error: "Invalid setup token." }, { status: 401 });
    const body = await request.json();
    const employeeId = String(body.employee_id || "").trim();
    const fullName = String(body.full_name || "").trim();
    const password = String(body.password || "");
    if (!employeeId || !fullName || password.length < 12 || !/^[a-zA-Z0-9_-]{2,32}$/.test(employeeId)) return NextResponse.json({ error: "Valid employee ID, full name and a 12+ character initial password are required." }, { status: 400 });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { count, error: countError } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
    if (countError) return NextResponse.json({ error: countError.message }, { status: 500 });
    if ((count || 0) > 0) return NextResponse.json({ error: "First-admin setup is already closed because an admin account exists." }, { status: 409 });
    const { data: created, error: authError } = await admin.auth.admin.createUser({ email: employeeId.toLowerCase() + "@enterns.local", password, email_confirm: true, user_metadata: { full_name: fullName } });
    if (authError || !created.user) return NextResponse.json({ error: authError?.message || "Could not create initial admin login." }, { status: 400 });
    const { error: profileError } = await admin.from("profiles").insert({ id: created.user.id, employee_id: employeeId, full_name: fullName, role: "admin", status: "active", must_change_password: true });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json({ error: profileError.message }, { status: 400 });
    }
    await admin.from("audit_logs").insert({ actor_id: created.user.id, action: "admin.first_admin_created", entity_type: "profile", entity_id: created.user.id, detail: { employee_id: employeeId } });
    return NextResponse.json({ status: "created", employee_id: employeeId }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "First-admin setup failed." }, { status: 500 });
  }
}
