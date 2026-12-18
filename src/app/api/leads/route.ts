/* eslint-disable @typescript-eslint/no-explicit-any -- mysql2 rows are runtime-shaped; route inputs are validated before use. */
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import type { ResultSetHeader } from "mysql2";
import { getCurrentUser, hasRole } from "@/lib/auth";
export const runtime = "nodejs";
const fail = (message: string, status: number) => NextResponse.json({ error: message }, { status });
export async function GET() {
  const user = await getCurrentUser(); if (!user) return fail("Authentication required.", 401);
  if (!hasRole(user, ["admin", "salesperson"])) return fail("Forbidden.", 403);
  const where = hasRole(user, ["admin"]) ? "" : "AND (l.created_by=? OR EXISTS (SELECT 1 FROM lead_assignments la WHERE la.lead_id=l.id AND la.salesperson_id=? AND la.is_current=1))";
  const params = hasRole(user, ["admin"]) ? [] : [user.id, user.id];
  const [rows] = await db.execute<any[]>(`SELECT l.id,l.lead_code,l.title,l.contact_name,l.email,l.phone,l.website,l.location,l.service,l.source,l.status,l.priority,l.client_deadline,l.client_requirements,l.research_notes,l.price_asked,l.negotiated_price,l.final_deal_price,l.advance_received,l.currency,l.created_by,l.created_at,l.updated_at FROM leads l WHERE l.deleted_at IS NULL ${where} ORDER BY l.created_at DESC LIMIT 200`, params);
  return NextResponse.json({ data: rows });
}
export async function POST(request: NextRequest) {
  const user = await getCurrentUser(); if (!user) return fail("Authentication required.", 401);
  if (!hasRole(user, ["admin", "salesperson"])) return fail("Forbidden.", 403);
  let b: Record<string, unknown>; try { b = await request.json(); } catch { return fail("Invalid request.", 400); }
  const title = String(b.title || b.company_name || "").trim(); const contact = String(b.contact_name || "").trim();
  if (!title || !contact || title.length > 180 || contact.length > 180) return fail("Company/title and contact name are required.", 400);
  const status = ["new","in_progress","follow_up","converted","lost","on_hold"].includes(String(b.status)) ? String(b.status) : "new";
  const priority = ["low","medium","high","urgent"].includes(String(b.priority)) ? String(b.priority) : "medium";
  const code = "LD-" + Date.now().toString(36).toUpperCase() + "-" + randomBytes(2).toString("hex").toUpperCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.execute<ResultSetHeader>(`INSERT INTO leads (lead_code,title,contact_name,email,phone,website,location,service,source,status,priority,client_deadline,client_requirements,research_notes,price_asked,negotiated_price,final_deal_price,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [code,title,contact,b.email||null,b.phone||null,b.website||null,b.location||null,b.service||null,b.source||null,status,priority,b.client_deadline||null,b.client_requirements||b.requirements||null,b.research_notes||null,b.price_asked??b.asked_price??null,b.negotiated_price??null,b.final_deal_price??b.final_price??null,user.id]);
    await conn.execute("INSERT INTO lead_status_history (lead_id,old_status,new_status,changed_by,note) VALUES (?,NULL,?,?,?)", [result.insertId,status,user.id,"Lead created"]);
    if (hasRole(user, ["admin"]) && b.assigned_to) {
      await conn.execute("INSERT INTO lead_assignments (lead_id,salesperson_id,assigned_by,is_current) VALUES (?,?,?,1)", [result.insertId,Number(b.assigned_to),user.id]);
    }
    await conn.execute("INSERT INTO audit_logs (actor_user_id,action_key,entity_type,entity_id,after_data) VALUES (?,?,?,?,?)", [user.id,"lead.created","lead",result.insertId,JSON.stringify({lead_code:code,status,priority})]);
    await conn.commit(); return NextResponse.json({ id: result.insertId, lead_code: code }, { status: 201 });
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}
