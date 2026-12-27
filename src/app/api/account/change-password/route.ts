import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function POST(request: NextRequest) {
  try {
    if (!url || !anon || !service) {
      return NextResponse.json({ error: "Server auth configuration is incomplete." }, { status: 500 });
    }
    const token = request.headers.get("authorization")?.replace(/^Bearer\\s+/i, "");
    if (!token) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (authError || !user) return NextResponse.json({ error: "Your session is invalid. Sign in again." }, { status: 401 });

    const body = await request.json();
    const password = String(body.password || "");
    if (password.length < 12 || password.length > 200) {
      return NextResponse.json({ error: "Password must be between 12 and 200 characters." }, { status: 400 });
    }
    const { data: profile, error: profileReadError } = await admin.from("profiles")
      .select("id,status,role").eq("id", user.id).maybeSingle();
    if (profileReadError || !profile || profile.status !== "active") {
      return NextResponse.json({ error: "Active employee account not found." }, { status: 403 });
    }

    const { error: passwordError } = await admin.auth.admin.updateUserById(user.id, { password });
    if (passwordError) return NextResponse.json({ error: passwordError.message }, { status: 400 });

    const changedAt = new Date().toISOString();
    const { error: updateError } = await admin.from("profiles")
      .update({ must_change_password: false, password_changed_at: changedAt }).eq("id", user.id);
    if (updateError) {
      return NextResponse.json({ error: "Password changed, but the expiry date could not be saved. Please contact Admin." }, { status: 500 });
    }
    await admin.from("audit_logs").insert({
      actor_id: user.id, action: "employee.password_changed", entity_type: "profile",
      entity_id: user.id, detail: { password_expiry_days: 15 }
    });
    return NextResponse.json({ success: true, password_changed_at: changedAt, expires_in_days: 15 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Password update failed." }, { status: 500 });
  }
}
