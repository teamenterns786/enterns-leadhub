"use client";
import { FormEvent, useState } from "react";

export default function FirstAdminSetup() {
  const [token,setToken]=useState("");
  const [employeeId,setEmployeeId]=useState("");
  const [fullName,setFullName]=useState("");
  const [password,setPassword]=useState("");
  const [confirmPassword,setConfirmPassword]=useState("");
  const [showPasswords,setShowPasswords]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  async function submit(e:FormEvent) {
    e.preventDefault(); setError(""); setSuccess("");
    if(password !== confirmPassword) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      const response=await fetch("/api/auth/first-admin",{method:"POST",headers:{"Content-Type":"application/json","x-first-admin-token":token},body:JSON.stringify({employee_id:employeeId,full_name:fullName,password})});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"Setup failed.");
      setSuccess("Initial Admin account created. Sign in on the LeadHub login page with the Employee ID and password you entered. You will be required to change the password.");
      setToken(""); setPassword(""); setConfirmPassword("");
    } catch(err) { setError(err instanceof Error?err.message:"Setup failed."); }
    finally { setBusy(false); }
  }
  return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"#f5f6f8",boxSizing:"border-box",fontFamily:"Arial,sans-serif"}}>
    <form onSubmit={submit} style={{width:"min(100%,440px)",boxSizing:"border-box",background:"white",padding:28,borderRadius:16,boxShadow:"0 10px 40px #00000012",display:"grid",gap:14,color:"#30190F"}}>
      <p style={{fontSize:12,letterSpacing:2,fontWeight:700,color:"#657080"}}>ENTERNS LEADHUB · SECURE SETUP</p>
      <h1 style={{fontSize:26,margin:0}}>Owner / Admin setup</h1>
      <p style={{color:"#657080",fontSize:14}}>One-time bootstrap only. This page works only while no Admin profile exists and requires the server setup token.</p>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Setup token<input required type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Employee ID<input required value={employeeId} onChange={e=>setEmployeeId(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Full name<input required value={fullName} onChange={e=>setFullName(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Initial password (12+ characters)<input required minLength={12} type={showPasswords?"text":"password"} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} style={field}/></label>
      <label style={{display:"grid",gap:5,fontSize:13,fontWeight:700,color:"#30190F"}}>Confirm password<input required type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} style={field}/></label>
      <label style={{display:"flex",alignItems:"center",gap:8,fontSize:14,color:"#344054"}}><input type="checkbox" checked={showPasswords} onChange={e=>setShowPasswords(e.target.checked)}/> Show passwords</label>
      <button disabled={busy} style={{padding:12,border:0,borderRadius:8,background:"#172b4d",color:"white",fontWeight:700,cursor:"pointer"}}>{busy?"Creating…":"Create first Admin"}</button>
      {error&&<p role="alert" style={{color:"#b42318"}}>{error}</p>}
      {success&&<p role="status" style={{color:"#067647"}}>{success}</p>}
    </form>
  </main>;
}
const field={display:"block",width:"100%",boxSizing:"border-box" as const,padding:12,marginTop:6,background:"#ffffff",color:"#172b4d",border:"1px solid #98a2b3",borderRadius:7,fontSize:15};
