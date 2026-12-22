import { useState } from "react";
import { useDb } from "../store/db.js";
import { addLead, login, signupContractor } from "../store/actions.js";
import { geocodeZip } from "../lib/routing.js";
import { go, useRoute } from "../router.js";
import { Avatar, Field, PoweredByEcos, Tabs } from "../ui/kit.jsx";
import { ROLES } from "../config/access.js";

const KIND_LABEL = { contractor: "Contractor", distributor: "Distributor", corporate: "FGP Corporate" };

export default function Login() {
  const db = useDb();
  const { query } = useRoute();
  const ref = query.get("ref") || "";
  const [tab, setTab] = useState(ref || query.get("signup") ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");

  const signIn = (e) => {
    e.preventDefault();
    const u = db.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase() && x.active !== false);
    if (!u) return setErr("No account with that email. Use a demo account below.");
    login(u.id);
    go("/");
  };

  const demo = db.users.filter((u) => ["u-owner", "u-sales", "u-disp", "u-tech1", "u-dist-mw", "u-corp"].includes(u.id));
  const refDist = db.distributors.find((d) => d.referralCode === ref);

  return (
    <div className="v1-login">
      <div className="v1-login-hero">
        <div>
          <img src="/brand/fgp-logo-white.png" alt="Floorguard" style={{ height: 40 }} />
          <h1>The contractor engine for Floorguard installers.</h1>
          <p>Quote in two minutes, schedule the crew, order materials from your distributor, and know your profit before you send the price.</p>
        </div>
        <div className="row between" style={{ position: "relative", zIndex: 1 }}>
          <PoweredByEcos dark height={18} />
          <span className="tiny" style={{ opacity: 0.6 }}>Pilot build · data stays in this browser</span>
        </div>
      </div>

      <div className="v1-login-form">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "login", label: "Sign in" },
            { id: "signup", label: "Contractor sign-up" },
            { id: "lead", label: "Homeowner request (FGP site)" },
          ]}
        />

        {tab === "login" && (
          <>
            <form onSubmit={signIn} className="stack">
              <Field label="Email">
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoFocus />
              </Field>
              <Field label="Password" hint="Pilot: any password. Darriel wires real auth (Supabase) — see HANDOFF.md.">
                <input type="password" placeholder="••••••••" />
              </Field>
              {err && <div className="notice bad">{err}</div>}
              <button className="btn lg block" type="submit">Sign in</button>
            </form>
            <div className="hr" />
            <div className="small muted" style={{ marginBottom: 8 }}>Demo accounts — one per login type and role</div>
            <div className="demo-accounts">
              {demo.map((u) => (
                <button key={u.id} className="demo-acct" type="button" onClick={() => { login(u.id); go("/"); }}>
                  <Avatar user={u} />
                  <div>
                    <div className="strong">{u.name}</div>
                    <div className="r">{u.email}</div>
                  </div>
                  <span className="t pill">{u.kind === "contractor" ? ROLES[u.role]?.label : KIND_LABEL[u.kind]}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === "signup" && <Signup refDist={refDist} refCode={ref} />}
        {tab === "lead" && <LeadForm />}
      </div>
    </div>
  );
}

function Signup({ refDist, refCode }) {
  const [f, setF] = useState({ companyName: "", ownerName: "", email: "", phone: "", zip: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (!f.companyName || !f.ownerName || !f.email || !/^\d{5}$/.test(f.zip)) return setErr("Company, your name, email, and a 5-digit zip are required.");
    setBusy(true);
    const geo = await geocodeZip(f.zip);
    signupContractor({ ...f, geo, referralCode: refCode });
    setBusy(false);
    go("/c/dashboard");
  };

  return (
    <form onSubmit={submit} className="stack">
      {refDist ? (
        <div className="notice ok">Referred by <strong>{refDist.name}</strong> — your sign-up is tracked to them.</div>
      ) : (
        <div className="notice">Every distributor has its own sign-up link (e.g. <code>#/login?ref=fgp-midwest</code>) so FGP can track referrals.</div>
      )}
      <div className="form-grid">
        <Field label="Company name"><input type="text" value={f.companyName} onChange={set("companyName")} /></Field>
        <Field label="Your name"><input type="text" value={f.ownerName} onChange={set("ownerName")} /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Phone"><input type="tel" value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Shop zip" hint="Routes you to the distributor within a 2-hour drive. Unclear zips go to FGP Corporate."><input type="text" inputMode="numeric" maxLength={5} value={f.zip} onChange={set("zip")} /></Field>
      </div>
      {err && <div className="notice bad">{err}</div>}
      <button className="btn lg block" type="submit" disabled={busy}>{busy ? "Locating zip…" : "Create Bronze account (free)"}</button>
      <div className="tiny muted">You start on Bronze. Silver ($149/mo) and Gold unlock from Settings → Membership.</div>
    </form>
  );
}

function LeadForm() {
  const [f, setF] = useState({ name: "", phone: "", email: "", zip: "", project: "", sf: "" });
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (!f.name || !/^\d{5}$/.test(f.zip)) return;
    const geo = await geocodeZip(f.zip);
    addLead({ ...f, geo });
    setDone(f.name);
    setF({ name: "", phone: "", email: "", zip: "", project: "", sf: "" });
  };
  return (
    <form onSubmit={submit} className="stack">
      <div className="notice">Stand-in for the Floorguard.com "find an installer" form. Leads route to the certified installer for that zip (same routing as POs); FGP Corporate sees what each installer did with them.</div>
      <div className="form-grid">
        <Field label="Name"><input type="text" value={f.name} onChange={set("name")} /></Field>
        <Field label="Phone"><input type="tel" value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Zip"><input type="text" maxLength={5} value={f.zip} onChange={set("zip")} /></Field>
        <Field label="Approx. ft²"><input type="number" value={f.sf} onChange={set("sf")} /></Field>
      </div>
      <Field label="Project"><textarea value={f.project} onChange={set("project")} placeholder="2-car garage, old paint peeling…" /></Field>
      {done && <div className="notice ok">Thanks {done} — request received and routed.</div>}
      <button className="btn lg block" type="submit">Request a quote</button>
    </form>
  );
}
