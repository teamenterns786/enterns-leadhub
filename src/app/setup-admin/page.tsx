"use client";
import { FormEvent, useState } from "react";

export default function FirstAdminSetup() {
  const [token,setToken]=useState("");
  const [employeeId,setEmployeeId]=useState("");
  const [fullName,setFullName]=useState("");
  const [password,setPassword]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  async function submit(e:FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      const response=await fetch("/api/auth/first-admin",{method:"POST",headers:{"Content-Type":"application/json","x-first-admin-token":token},body:JSON.stringify({employee_id:employeeId,full_name:fullName,password})});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"Setup failed.");
      setSuccess("Initial Admin account created. Sign in on the LeadHub login page with the Employee ID and password you entered. You will be required to change the password.");
      setToken(""); setPassword("");
    } catch(err) { setError(err instanceof Error?err.message:"Setup failed."); }
    finally { setBusy(false); }
  }
  return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"#f5f6f8",fontFamily:"Arial,sans-serif"}}>
    <form onSubmit={submit} style={{width:"min(100%,440px)",background:"white",padding:28,borderRadius:16,boxShadow:"0 10px 40px #00000012",display:"grid",gap:14,color:"#30190F"}}>
      <p style={{fontSize:12,letterSpacing:2,fontWeight:700,color:"#657080"}}>ENTERNS LEADHUB · SECURE SETUP</p>
      <h1 style={{fontSize:26,margin:0}}>First Admin setup</h1>
      <p style={{color:"#657080",fontSize:14}}>One-time bootstrap only. This page works only while no Admin profile exists and requires the server setup token.</p>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Setup token<input required type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Employee ID<input required value={employeeId} onChange={e=>setEmployeeId(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Full name<input required value={fullName} onChange={e=>setFullName(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Initial password (12+ characters)<input required minLength={12} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} style={field}/></label>
      <button disabled={busy} style={{padding:12,border:0,borderRadius:8,background:"#172b4d",color:"white",fontWeight:700,cursor:"pointer"}}>{busy?"Creating…":"Create first Admin"}</button>
      {error&&<p role="alert" style={{color:"#b42318"}}>{error}</p>}
      {success&&<p role="status" style={{color:"#067647"}}>{success}</p>}
    </form>
  </main>;
}
const field={display:"block",width:"100%",boxSizing:"border-box" as const,padding:11,marginTop:6,border:"1px solid #cfd5dd",borderRadius:7,fontSize:15};
