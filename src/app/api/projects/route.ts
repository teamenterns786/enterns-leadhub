/* eslint-disable @typescript-eslint/no-explicit-any -- mysql2 rows are runtime-shaped; route inputs are validated before use. */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser, hasRole } from "@/lib/auth";
export const runtime = "nodejs";
export async function GET() {
 const user=await getCurrentUser(); if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
 if(!hasRole(user,["admin","salesperson","artist","hr"]))return NextResponse.json({error:"Forbidden."},{status:403});
 let where=""; const params: number[]=[];
 if(!hasRole(user,["admin","hr"])) { where="WHERE p.salesperson_id=? OR EXISTS (SELECT 1 FROM project_assignments pa WHERE pa.project_id=p.id AND pa.user_id=? AND pa.unassigned_at IS NULL) OR EXISTS (SELECT 1 FROM project_team_assignments pta JOIN team_members tm ON tm.team_id=pta.team_id WHERE pta.project_id=p.id AND tm.user_id=? AND tm.left_at IS NULL AND tm.joined_at<=p.created_at)"; params.push(user.id,user.id,user.id); }
 const [rows]=await db.execute<any[]>(`SELECT p.id,p.project_code,p.name,p.client_id,p.salesperson_id,p.status,p.progress_percent,p.priority,p.start_date,p.deadline,p.project_value,p.currency,p.created_at FROM projects p ${where} ORDER BY p.created_at DESC LIMIT 200`,params);
 return NextResponse.json({data:rows});
}
