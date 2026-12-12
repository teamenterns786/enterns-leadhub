"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, BriefcaseBusiness,
  CalendarClock, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList,
  Clock3, LayoutDashboard, LogOut, Menu, Search, Settings, ShieldCheck,
  Users, Wallet, X
} from "lucide-react";
import { supabase } from "@/lib/supabase";

type Profile = { id: string; full_name: string; role: "admin"|"salesperson"|"artist"|"hr"; status: string; must_change_password?: boolean };
type Lead = { id: string; company_name: string; status: string; created_at: string; assigned_to?: string|null };
type Project = { id: string; project_name: string; status: string; deadline?: string|null; progress?: number|null };
type FollowUp = { id: string; note: string; due_at: string; completed_at?: string|null };

const brand = { chocolate:"#30190F", cream:"#F0E8D3", terracotta:"#E84E32", beige:"#D9CBB0" };
const navByRole: Record<string,{label:string;icon:typeof LayoutDashboard;key:string}[]> = {
  admin:[{label:"Dashboard",icon:LayoutDashboard,key:"dashboard"},{label:"All Leads",icon:ClipboardList,key:"leads"},{label:"Clients & Projects",icon:BriefcaseBusiness,key:"projects"},{label:"Employees",icon:Users,key:"employees"},{label:"Teams",icon:ShieldCheck,key:"teams"},{label:"Payments & Finance",icon:Wallet,key:"finance"},{label:"Audit log",icon:Activity,key:"audit"},{label:"Notifications",icon:Bell,key:"notifications"}],
  salesperson:[{label:"Dashboard",icon:LayoutDashboard,key:"dashboard"},{label:"My Leads",icon:ClipboardList,key:"leads"},{label:"Follow-ups",icon:CalendarClock,key:"followups"},{label:"My Clients",icon:BriefcaseBusiness,key:"projects"},{label:"My Payments",icon:Wallet,key:"pay"},{label:"My Profile",icon:Users,key:"profile"},{label:"Notifications",icon:Bell,key:"notifications"}],
  artist:[{label:"Dashboard",icon:LayoutDashboard,key:"dashboard"},{label:"My Projects",icon:BriefcaseBusiness,key:"projects"},{label:"My Payments",icon:Wallet,key:"pay"},{label:"My Profile",icon:Users,key:"profile"},{label:"Notifications",icon:Bell,key:"notifications"}],
  hr:[{label:"Profiles",icon:Users,key:"profiles"}]
};

export default function Home() {
  const [profile,setProfile]=useState<Profile|null>(null);
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [page,setPage]=useState("dashboard");
  const [mobileOpen,setMobileOpen]=useState(false);
  const [leads,setLeads]=useState<Lead[]>([]);
  const [projects,setProjects]=useState<Project[]>([]);
  const [followups,setFollowups]=useState<FollowUp[]>([]);
  const [counts,setCounts]=useState({leads:0,projects:0,followups:0,employees:0,unassigned:0,overdue:0});
  const [loading,setLoading]=useState(false);
  const [notice,setNotice]=useState("");

  useEffect(()=>{ if(!supabase){setError("Supabase environment variables are missing. Add the project URL and publishable key in Vercel.");return;} supabase.auth.getSession().then(({data})=>{if(data.session) loadProfile(data.session.user.id);}); const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{if(session) loadProfile(session.user.id); else setProfile(null);}); return ()=>subscription.unsubscribe(); },[]);
  async function loadProfile(id:string){ if(!supabase)return; const {data,error}=await supabase.from("profiles").select("id,full_name,role,status,must_change_password").eq("id",id).maybeSingle(); if(error){setError(error.message);return;} if(!data||data.status!=="active"){await supabase.auth.signOut();setError("This account is inactive or its profile is unavailable. Contact the administrator.");return;} setProfile(data as Profile); setPage(data.role==="hr"?"profiles":"dashboard"); }
  async function signIn(e:React.FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);setError("");const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(error)setError(error.message);setBusy(false);}
  async function signOut(){await supabase?.auth.signOut();setProfile(null);setPassword("");}
  useEffect(()=>{if(profile) void loadDashboard();},[profile]);
  async function loadDashboard(){
    if(!supabase||!profile)return;setLoading(true);setError("");
    const isAdmin=profile.role==="admin";
    let leadQ=supabase.from("leads").select("id,company_name,status,created_at,assigned_to",{count:"exact"}).order("created_at",{ascending:false}).limit(6);
    let projectQ=supabase.from("projects").select("id,project_name,status,deadline,progress",{count:"exact"}).order("created_at",{ascending:false}).limit(6);
    if(profile.role==="salesperson"){leadQ=leadQ.or(`created_by.eq.${profile.id},assigned_to.eq.${profile.id}`);projectQ=projectQ.eq("salesperson_id",profile.id);}
    if(profile.role==="artist") projectQ=projectQ.eq("artist_id",profile.id);
    const [lr,pr,fr,er,ur,orr]=await Promise.all([
      leadQ,projectQ,
      profile.role==="salesperson"?supabase.from("follow_ups").select("id,note,due_at,completed_at",{count:"exact"}).eq("owner_id",profile.id).is("completed_at",null).order("due_at").limit(6):Promise.resolve({data:[],count:0,error:null} as any),
      isAdmin?supabase.from("profiles").select("id",{count:"exact",head:true}).neq("role","admin"):Promise.resolve({count:0,error:null} as any),
      isAdmin?supabase.from("leads").select("id",{count:"exact",head:true}).eq("assignment_status","unassigned").neq("status","converted"):Promise.resolve({count:0,error:null} as any),
      supabase.from("projects").select("id",{count:"exact",head:true}).lt("deadline",new Date().toISOString().slice(0,10)).not("status","in","(completed,cancelled)")
    ]);
    if(lr.error)setError(lr.error.message);if(pr.error)setError(pr.error.message);
    setLeads((lr.data||[]) as Lead[]);setProjects((pr.data||[]) as Project[]);setFollowups((fr.data||[]) as FollowUp[]);
    setCounts({leads:lr.count||0,projects:pr.count||0,followups:fr.count||0,employees:er.count||0,unassigned:ur.count||0,overdue:orr.count||0});
    setLoading(false);
  }
  const nav=useMemo(()=>navByRole[profile?.role||"admin"]||navByRole.admin,[profile]);
  const title=nav.find(n=>n.key===page)?.label||"Dashboard";
  const moneyAllowed=profile?.role==="admin";
  if(!profile)return <main className="login-screen"><div className="login-wrap"><div className="brand-lockup"><div className="brand-symbol">E</div><span>ENTERNS</span></div><p className="tagline">FIND. CONNECT. CONVERT.</p><form className="login-card" onSubmit={signIn}><div className="eyebrow">WELCOME BACK</div><h1>Sign in to LeadHub</h1><p className="muted">Use your company account to continue.</p><label>Email address</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@enterns.com" required/><label>Password</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" required/><button className="primary full" disabled={busy||!supabase}>{busy?"Signing in…":"Sign in"} <ArrowRight size={16}/></button>{error&&<p className="error">{error}</p>}<p className="login-foot">Secure internal workspace · EnternS</p></form></div></main>;

  return <main className="app-shell">
    <aside className={`sidebar ${mobileOpen?"open":""}`}><div className="side-brand"><div className="brand-symbol">E</div><div><b>ENTERNS</b><small>LEADHUB</small></div><button className="mobile-close" onClick={()=>setMobileOpen(false)}><X/></button></div><div className="nav-caption">WORKSPACE</div><nav>{nav.map(item=>{const Icon=item.icon;return <button key={item.key} className={`nav-link ${page===item.key?"active":""}`} onClick={()=>{setPage(item.key);setMobileOpen(false);}}><Icon size={18}/><span>{item.label}</span>{item.key==="notifications"&&<i className="nav-dot"/>}</button>})}</nav><div className="sidebar-bottom"><div className="user-card"><div className="avatar">{profile.full_name.split(" ").map(x=>x[0]).slice(0,2).join("")}</div><div className="user-copy"><b>{profile.full_name}</b><small>{profile.role==="admin"?"Administrator":profile.role==="hr"?"HR":profile.role==="artist"?"Artist":"Salesperson"}</small></div><button title="Log out" onClick={signOut}><LogOut size={16}/></button></div><div className="side-version">EnternS LeadHub · Workspace</div></div></aside>
    {mobileOpen&&<button className="scrim" onClick={()=>setMobileOpen(false)} aria-label="Close menu"/>}
    <section className="main-panel"><header className="topbar"><button className="mobile-menu" onClick={()=>setMobileOpen(true)}><Menu/></button><div className="crumb">Workspace <span>/</span> <b>{title}</b></div><div className="top-actions"><button className="search-button" onClick={()=>setNotice("Search will be enabled across your permitted records.")}><Search size={17}/><span>Search workspace</span><kbd>⌘ K</kbd></button><button className="bell-button" onClick={()=>setPage("notifications")}><Bell size={18}/></button><div className="top-avatar">{profile.full_name.split(" ").map(x=>x[0]).slice(0,2).join("")}</div></div></header>
    <div className="content-area"><div className="page-heading"><div><div className="eyebrow">{profile.role==="admin"?"COMPANY OVERVIEW":profile.role==="salesperson"?"YOUR SALES WORKSPACE":profile.role==="artist"?"YOUR CREATIVE WORKSPACE":"TALENT DIRECTORY"}</div><h1>{profile.role==="admin"?"Company dashboard":profile.role==="hr"?"Professional profiles":`Good to see you, ${profile.full_name.split(" ")[0]}.`}</h1><p>{profile.role==="admin"?"A live view of leads, delivery, people and company operations.":"Here’s your EnternS workspace at a glance."}</p></div><div className="heading-actions"><span className="date-pill"><Clock3 size={14}/> {new Date().toLocaleDateString("en",{weekday:"short",month:"short",day:"numeric",year:"numeric"})}</span><button className="refresh-button" onClick={()=>void loadDashboard()}><Activity size={15}/> Refresh</button></div></div>
    {notice&&<div className="notice" onClick={()=>setNotice("")}>{notice}<X size={15}/></div>}{error&&<div className="notice error-notice">{error}</div>}
    {profile.role==="hr"?<section className="panel hr-panel"><Users size={22}/><h2>Professional profiles</h2><p>Approved employee profiles will appear here. HR access is limited to approved public professional information.</p></section>:<>
      <div className="stats-grid">
        <Stat icon={ClipboardList} label={profile.role==="admin"?"Total leads":"My leads"} value={counts.leads} foot="Records visible to your account" tone="terra"/>
        <Stat icon={BriefcaseBusiness} label={profile.role==="admin"?"Active projects":"My projects"} value={counts.projects} foot="Projects visible to your account" tone="sand"/>
        {profile.role==="admin"?<Stat icon={Users} label="Employees" value={counts.employees} foot="Active workspace profiles" tone="olive"/>:<Stat icon={CalendarClock} label="Open follow-ups" value={counts.followups} foot="Your pending reminders" tone="olive"/>}
        {profile.role==="admin"?<Stat icon={Wallet} label="Unassigned leads" value={counts.unassigned} foot="Waiting for an owner" tone="plum"/>:<Stat icon={Clock3} label="Overdue projects" value={counts.overdue} foot="Past deadline, not completed" tone="plum"/>}
      </div>
      <div className="section-title"><div><h2>{profile.role==="admin"?"Needs attention":"Your work"} </h2><p>Latest records from your live workspace database</p></div><span className="live-tag"><i/> LIVE DATA</span></div>
      <div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><h3>{profile.role==="admin"?"Recent leads":"Recent leads assigned to you"}</h3><p>Latest lead activity</p></div><button className="text-action" onClick={()=>setPage("leads")}>View all <ArrowRight size={14}/></button></div>{loading?<Loading/>:leads.length?<div className="record-list">{leads.map(l=><div className="record-row" key={l.id}><div className="record-icon coral"><ClipboardList size={17}/></div><div className="record-main"><b>{l.company_name}</b><small>{new Date(l.created_at).toLocaleDateString()} · Lead</small></div><Status value={l.status}/></div>)}</div>:<Empty text="No leads are visible yet."/>}</section>
      <section className="panel"><div className="panel-head"><div><h3>{profile.role==="salesperson"?"Upcoming follow-ups":"Project delivery"}</h3><p>{profile.role==="salesperson"?"Your next actions":"Recent projects and deadlines"}</p></div><button className="text-action" onClick={()=>setPage(profile.role==="salesperson"?"followups":"projects")}>View all <ArrowRight size={14}/></button></div>{loading?<Loading/>:profile.role==="salesperson"?followups.length?<div className="record-list">{followups.map(f=><div className="record-row" key={f.id}><div className="record-icon sand"><CalendarClock size={17}/></div><div className="record-main"><b>{f.note||"Follow-up"}</b><small>{new Date(f.due_at).toLocaleString()}</small></div><Status value={new Date(f.due_at)<new Date()?"overdue":"upcoming"}/></div>)}</div>:<Empty text="No pending follow-ups."/>:projects.length?<div className="record-list">{projects.map(p=><div className="record-row" key={p.id}><div className="record-icon sand"><BriefcaseBusiness size={17}/></div><div className="record-main"><b>{p.project_name}</b><small>{p.deadline?new Date(p.deadline).toLocaleDateString():"No deadline set"}</small></div><Status value={p.status}/></div>)}</div>:<Empty text="No projects are visible yet."/>}</section></div>
      {moneyAllowed&&<section className="security-note"><ShieldCheck size={18}/><div><b>Finance data is protected by database permissions</b><p>Company financial totals are not exposed in this initial dashboard view. Finance actions remain restricted to approved server-side workflows and database policies.</p></div></section>}
    </>}
    <footer>© {new Date().getFullYear()} EnternS · LeadHub <span>Secure internal workspace</span></footer></div></section>
  </main>;
}
function Stat({icon:Icon,label,value,foot,tone}:{icon:typeof ClipboardList;label:string;value:number;foot:string;tone:string}){return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19}/></div><div className="stat-value">{value.toLocaleString()}</div><div className="stat-label">{label}</div><div className="stat-foot">{foot}</div></div>}
function Status({value}:{value:string}){const v=(value||"unknown").replaceAll("_"," ");return <span className={`status status-${v.replaceAll(" ","-")}`}>{v}</span>}
function Loading(){return <div className="empty-state">Loading live records…</div>}
function Empty({text}:{text:string}){return <div className="empty-state">{text}</div>}
