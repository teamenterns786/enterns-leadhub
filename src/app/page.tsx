import {
  ArrowUpRight, Bell, BriefcaseBusiness, ChartNoAxesCombined,
  CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList,
  LayoutDashboard, Search, Settings2, Users, UserRound, Zap
} from "lucide-react";

const modules = [
  { title: "Lead Management", detail: "Capture, qualify and track prospects", icon: ClipboardList, tone: "coral", count: "Leads" },
  { title: "Clients & Projects", detail: "Manage converted clients and delivery", icon: BriefcaseBusiness, tone: "sand", count: "Projects" },
  { title: "Team & Employees", detail: "People, roles and team assignments", icon: Users, tone: "olive", count: "People" },
  { title: "Payments & Finance", detail: "Receipts, payouts and commissions", icon: CircleDollarSign, tone: "plum", count: "Finance" }
];

export default function Home() {
  return (
    <main className="shell">
      <aside className="sidebar">
        <a className="brand" href="#"><span className="brand-mark">E</span><span>EnternS <b>LeadHub</b></span></a>
        <div className="workspace-label">WORKSPACE</div>
        <a className="nav-item active" href="#"><LayoutDashboard size={18}/> Overview</a>
        <a className="nav-item" href="#"><ClipboardList size={18}/> Leads</a>
        <a className="nav-item" href="#"><BriefcaseBusiness size={18}/> Clients & Projects</a>
        <a className="nav-item" href="#"><Users size={18}/> People & Teams</a>
        <a className="nav-item" href="#"><ChartNoAxesCombined size={18}/> Reports</a>
        <div className="sidebar-bottom">
          <a className="nav-item" href="#"><Settings2 size={18}/> Settings</a>
          <div className="profile-mini"><span className="avatar">EA</span><span><b>EnternS Admin</b><small>Administrator</small></span><ChevronDown size={15}/></div>
        </div>
      </aside>
      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <b>Overview</b></div>
          <div className="top-actions"><button className="icon-button" aria-label="Search"><Search size={18}/></button><button className="icon-button" aria-label="Notifications"><Bell size={18}/></button><span className="avatar">EA</span></div>
        </header>
        <div className="content">
          <div className="welcome-row"><div><div className="eyebrow">YOUR BUSINESS, IN ONE PLACE</div><h1>Good to see you.</h1><p className="subheading">Here’s your EnternS workspace at a glance.</p></div><button className="date-chip">Today <ChevronDown size={15}/></button></div>
          <div className="notice"><Zap size={17}/><span><b>Workspace foundation</b> — the Next.js project is ready for your product structure and workflow requirements.</span><ArrowUpRight size={17}/></div>
          <div className="section-heading"><div><h2>Workspace modules</h2><p>Core areas of your business operations</p></div><span className="muted-tag">INITIAL SCAFFOLD</span></div>
          <div className="module-grid">
            {modules.map((item) => {
              const Icon = item.icon;
              return <article className="module-card" key={item.title}><div className={`module-icon ${item.tone}`}><Icon size={21}/></div><div className="module-arrow"><ArrowUpRight size={17}/></div><h3>{item.title}</h3><p>{item.detail}</p><div className="card-foot"><span>{item.count}</span><span className="coming">Structure pending</span></div></article>;
            })}
          </div>
          <div className="lower-grid"><section className="panel"><div className="panel-head"><div><h2>Build status</h2><p>Project foundation</p></div><CheckCircle2 size={19}/></div><div className="status-line"><span className="status-dot"/> Next.js app structure <b>Created</b></div><div className="status-line"><span className="status-dot"/> Supabase connection layer <b>Pending</b></div><div className="status-line"><span className="status-dot"/> Role-based workflows <b>Pending</b></div></section><section className="panel accent-panel"><UserRound size={20}/><h2>Designed around your workflow</h2><p>Share the full project structure and explain how each role should work. We’ll shape the application around those requirements before wiring live data.</p></section></div>
          <footer>© 2026 EnternS · LeadHub <span>Secure internal workspace</span></footer>
        </div>
      </section>
    </main>
  );
}
