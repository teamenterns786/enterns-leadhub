import { NextResponse } from "next/server";
import { checkDatabaseConnection } from "@/lib/db";
export const runtime = "nodejs";
export async function GET() {
  try { await checkDatabaseConnection(); return NextResponse.json({ status: "ok", database: "available" }); }
  catch { return NextResponse.json({ status: "unavailable", database: "unavailable" }, { status: 503 }); }
}
