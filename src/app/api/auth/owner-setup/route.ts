import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

function getClients() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) throw new Error("Owner setup is not configured. Set the Supabase URL, publishable key and server-only service-role key.");
  return {
    auth: createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }),
    admin: createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
  };
}

type SupabaseAdminClient = ReturnType<typeof getClients>["admin"];

async function ownerExists(admin: SupabaseAdminClient) {
  const [{ data: owner, error: ownerError }, { data: adminProfile, error: adminError }] = await Promise.all([
    admin.from("owner_profiles").select("owner_id").eq("owner_id", 1).maybeSingle(),
    admin.from("profiles").select("id").eq("role", "admin").limit(1).maybeSingle()
  ]);
  if (ownerError) throw new Error(ownerError.message);
  if (adminError) throw new Error(adminError.message);
  return Boolean(owner || adminProfile);
}

export async function GET() {
  try {
    const { admin } = getClients();
    return NextResponse.json({ exists: await ownerExists(admin) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not check Owner setup status." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: { email?: string; password?: string; confirm_password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const confirmPassword = String(body.confirm_password || "");
  const allowedEmail = process.env.FIRST_OWNER_SETUP_EMAIL?.trim().toLowerCase();

  if (!allowedEmail) {
    return NextResponse.json({ error: "Owner setup is disabled until FIRST_OWNER_SETUP_EMAIL is configured on the server." }, { status: 503 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || email !== allowedEmail) {
    return NextResponse.json({ error: "Use the email address authorized for Owner setup." }, { status: 400 });
  }
  if (password.length < 12 || password.length > 200) {
    return NextResponse.json({ error: "Password must be 12–200 characters." }, { status: 400 });
  }
  if (password !== confirmPassword) {
    return NextResponse.json({ error: "Passwords do not match." }, { status: 400 });
  }

  try {
    const { auth, admin } = getClients();
    if (await ownerExists(admin)) {
      return NextResponse.json({ error: "An Owner/Admin profile already exists. Setup will not create a second Admin; sign in with the existing account." }, { status: 409 });
    }

    const { data: created, error: authError } = await auth.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${request.nextUrl.origin}/` }
    });
    if (authError) return NextResponse.json({ error: authError.message }, { status: 400 });
    if (!created.user) return NextResponse.json({ error: "Supabase did not create the Owner identity." }, { status: 500 });
    if (!created.user.identities?.length) {
      return NextResponse.json({ error: "An account already exists for this email address." }, { status: 409 });
    }
    if (created.session || created.user.email_confirmed_at) {
      if (created.session) await admin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json({ error: "Email confirmation must be enabled in Supabase Auth before Owner setup can continue." }, { status: 503 });
    }

    const { error: registrationError } = await admin.rpc("register_owner_profile", {
      p_auth_user_id: created.user.id,
      p_email: email
    });
    if (registrationError) {
      const { error: deleteError } = await admin.auth.admin.deleteUser(created.user.id);
      if (deleteError) {
        return NextResponse.json({ error: `Owner registration failed (${registrationError.message}); Auth cleanup failed (${deleteError.message}).` }, { status: 500 });
      }
      if (registrationError.code === "23505") {
        return NextResponse.json({ error: "Owner setup is already complete. Sign in instead." }, { status: 409 });
      }
      return NextResponse.json({ error: registrationError.message }, { status: 400 });
    }

    const { data: verifiedUser, error: verifyLookupError } = await admin.auth.admin.getUserById(created.user.id);
    if (verifyLookupError) {
      return NextResponse.json({ error: `Owner setup was saved, but verification status could not be confirmed: ${verifyLookupError.message}` }, { status: 502 });
    }
    if (verifiedUser.user?.email_confirmed_at) {
      const { error: activationError } = await admin.from("owner_profiles")
        .update({ status: "active", email_verified_at: verifiedUser.user.email_confirmed_at })
        .eq("auth_user_id", created.user.id)
        .eq("status", "pending");
      if (activationError) {
        return NextResponse.json({ error: `Owner was verified, but profile activation failed: ${activationError.message}` }, { status: 500 });
      }
    }

    await admin.from("audit_logs").insert({
      actor_id: created.user.id,
      action: "owner.setup_started",
      entity_type: "owner_profile",
      entity_id: created.user.id,
      detail: { email }
    });
    return NextResponse.json({ status: "verification_sent" }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Owner setup failed." }, { status: 500 });
  }
}
