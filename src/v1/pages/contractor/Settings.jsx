import { useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { MEMBERSHIPS, MEMBERSHIP_ORDER, ROLES } from "../../config/access.js";
import { DEFAULT_MULTIPLIERS, DEFAULT_PRODUCTION_RATES } from "../../config/productionRates.js";
import { SYSTEM_KEYS, overheadPerLaborHour } from "../../lib/quoteEngine.js";
import { saveUser, updateCompany, updateSettings } from "../../store/actions.js";
import { companyUsers, distributorFor, priceCtxFor, settingsOf } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Avatar, Field, Modal, NumberInput, PageHead, Tabs, money2 } from "../../ui/kit.jsx";

const BUCKETS = [["rent", "Rent / shop"], ["insurance", "Insurance"], ["vehicles", "Vehicles + fuel"], ["software", "Software"], ["adminPayroll", "Admin payroll"], ["marketing", "Marketing"], ["other", "Other"]];
const MULT_GROUPS = [["existingFloor", "Existing floor"], ["condition", "Condition"], ["access", "Access"], ["layout", "Layout"], ["equipment", "Equipment"]];

export default function SettingsPage({ db, company, route }) {
  const tab = route.parts[2] || "shop";
  return (
    <div className="v1-page">
      <PageHead title="Settings" sub="Owner only. These numbers drive every quote's price and profit after overhead." />
      <Tabs value={tab} onChange={(t) => go(`/c/settings/${t}`)} tabs={[
        { id: "shop", label: "Shop & overhead" },
        { id: "rates", label: "Production rates" },
        { id: "team", label: "Team & pay" },
        { id: "membership", label: "Membership" },
        { id: "company", label: "Company & brand" },
      ]} />
      {tab === "shop" && <Shop company={company} />}
      {tab === "rates" && <Rates company={company} />}
      {tab === "team" && <Team db={db} company={company} />}
      {tab === "membership" && <Membership db={db} company={company} />}
      {tab === "company" && <Company db={db} company={company} />}
    </div>
  );
}

function Shop({ company }) {
  const [s, setS] = useState(() => settingsOf(company));
  const oh = overheadPerLaborHour(s);
  const set = (patch) => setS({ ...s, ...patch });
  const setOh = (patch) => setS({ ...s, overhead: { ...s.overhead, ...patch } });
  return (
    <div className="split">
      <div className="stack">
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Crew & cost basics</h3>
          <div className="form-grid">
            <Field label="Hours per crew day"><NumberInput value={s.hoursPerDay} onChange={(v) => set({ hoursPerDay: v })} /></Field>
            <Field label="Payroll burden %" hint="Taxes, workers comp, benefits"><NumberInput value={s.payrollBurdenPct} onChange={(v) => set({ payrollBurdenPct: v })} /></Field>
            <Field label="Travel $/mile"><NumberInput value={s.travelRatePerMile} onChange={(v) => set({ travelRatePerMile: v })} /></Field>
            <Field label="Ancillary % of materials" hint="Tape, rollers, PPE, blades"><NumberInput value={s.ancillaryPct} onChange={(v) => set({ ancillaryPct: v })} /></Field>
            <Field label="Default tax %"><NumberInput value={s.taxRatePct} onChange={(v) => set({ taxRatePct: v })} /></Field>
            <Field label="Presence check (min)" hint="Time clock prompt"><NumberInput value={s.presencePromptMinutes} onChange={(v) => set({ presencePromptMinutes: v })} /></Field>
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Profit targets</h3>
          <div className="form-grid">
            <Field label="Target profit after overhead %"><NumberInput value={s.targetProfitPct} onChange={(v) => set({ targetProfitPct: v })} /></Field>
            <Field label="Minimum (floor) %" hint="Below this is red — owner approval to send"><NumberInput value={s.minProfitPct} onChange={(v) => set({ minProfitPct: v })} /></Field>
            <Field label="Default commission %"><NumberInput value={s.defaultCommissionPct} onChange={(v) => set({ defaultCommissionPct: v })} /></Field>
            <Field label="Default contingency %"><NumberInput value={s.defaultContingencyPct} onChange={(v) => set({ defaultContingencyPct: v })} /></Field>
          </div>
          <h3 style={{ margin: "16px 0 12px" }}>Weekly targets (crew)</h3>
          <div className="form-grid">
            <Field label="ft² / week"><NumberInput value={s.weeklyTargets.sf} onChange={(v) => set({ weeklyTargets: { ...s.weeklyTargets, sf: v } })} /></Field>
            <Field label="Revenue / week"><NumberInput value={s.weeklyTargets.revenue} onChange={(v) => set({ weeklyTargets: { ...s.weeklyTargets, revenue: v } })} /></Field>
            <Field label="Profit / week"><NumberInput value={s.weeklyTargets.profit} onChange={(v) => set({ weeklyTargets: { ...s.weeklyTargets, profit: v } })} /></Field>
          </div>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 12 }}>Overhead</h3>
        <div className="steps">
          {[["known", "I know my monthly overhead"], ["buckets", "Estimate by bucket"], ["placeholder", "Placeholder for now"]].map(([m, l]) => (
            <button key={m} type="button" className={s.overhead.mode === m ? "on" : ""} onClick={() => setOh({ mode: m })}>{l}</button>
          ))}
        </div>
        {s.overhead.mode === "known" && <Field label="Monthly overhead $"><NumberInput value={s.overhead.knownMonthly} onChange={(v) => setOh({ knownMonthly: v })} /></Field>}
        {s.overhead.mode === "buckets" && (
          <div className="form-grid">
            {BUCKETS.map(([k, l]) => <Field key={k} label={l}><NumberInput value={s.overhead.buckets[k]} onChange={(v) => setOh({ buckets: { ...s.overhead.buckets, [k]: v } })} /></Field>)}
          </div>
        )}
        {s.overhead.mode === "placeholder" && <Field label="Placeholder $ per labor hour" hint="Shown as a labeled placeholder on every quote until replaced"><NumberInput value={s.overhead.placeholderPerHour} onChange={(v) => setOh({ placeholderPerHour: v })} /></Field>}
        {s.overhead.mode !== "placeholder" && <Field label="Crew labor hours per month" hint="Spreads overhead across billable hours" style={{ marginTop: 12 }}><NumberInput value={s.overhead.monthlyLaborHours} onChange={(v) => setOh({ monthlyLaborHours: v })} /></Field>}
        <div className={`notice ${oh.isPlaceholder ? "warn" : "ok"}`} style={{ marginTop: 14 }}>{money2(oh.perHour)} overhead per labor hour — {oh.label}</div>
        <button className="btn lg block" style={{ marginTop: 16 }} type="button" onClick={() => updateSettings(company.id, s)}>Save shop settings</button>
      </div>
    </div>
  );
}

function Rates({ company }) {
  const [s, setS] = useState(() => settingsOf(company));
  const setRate = (k, patch) => setS({ ...s, productionRates: { ...s.productionRates, [k]: { ...s.productionRates[k], ...patch } } });
  const setMult = (g, k, mult) => setS({ ...s, multipliers: { ...s.multipliers, [g]: { ...s.multipliers[g], [k]: { ...s.multipliers[g][k], mult } } } });
  return (
    <div className="stack">
      <div className="card">
        <div className="card-head">
          <div><h3>Production rate table</h3><p>Editable per shop — never hard-coded. Days = ft² ÷ rate × multipliers × (baseline crew ÷ crew), rounded up.</p></div>
          <div className="row">
            <button className="btn ghost sm" type="button" onClick={() => setS({ ...s, productionRates: DEFAULT_PRODUCTION_RATES, multipliers: DEFAULT_MULTIPLIERS })}>Reset to defaults</button>
            <button className="btn sm" type="button" onClick={() => updateSettings(company.id, s)}>Save</button>
          </div>
        </div>
        <table className="tbl">
          <thead><tr><th>System</th><th className="num">ft² / day</th><th className="num">Baseline crew</th><th className="num">Recoat gap days</th><th className="num">Min days</th></tr></thead>
          <tbody>
            {SYSTEM_KEYS.map((k) => {
              const r = s.productionRates[k] || {};
              return (
                <tr key={k}>
                  <td className="strong">{SYSTEMS[k]?.label}</td>
                  {["sfPerDay", "crewBaseline", "recoatGapDays", "minDays"].map((f) => (
                    <td key={f} style={{ width: 130 }}><NumberInput className="cell num" value={r[f]} onChange={(v) => setRate(k, { [f]: v })} /></td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 12 }}>Condition multipliers</h3>
        <div className="grid g3">
          {MULT_GROUPS.map(([g, label]) => (
            <div key={g}>
              <div className="small strong" style={{ marginBottom: 6 }}>{label}</div>
              {Object.entries(s.multipliers[g] || {}).map(([k, o]) => (
                <div key={k} className="row" style={{ marginBottom: 6, flexWrap: "nowrap" }}>
                  <span className="small" style={{ flex: 1 }}>{o.label}</span>
                  <NumberInput className="cell num" style={{ width: 80 }} step={0.05} value={o.mult} onChange={(v) => setMult(g, k, v)} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Team({ db, company }) {
  const [edit, setEdit] = useState(null);
  const users = companyUsers(db, company.id, { activeOnly: false });
  return (
    <div className="card">
      <div className="card-head">
        <div><h3>Staff & techs</h3><p>Owner creates everyone, with role and pay rate. Techs never see prices; salespeople see go/no-go only.</p></div>
        <button className="btn sm" type="button" onClick={() => setEdit({ name: "", email: "", role: "tech", payRate: 20, commissionPct: 0, color: "#25396e", active: true })}>Add person</button>
      </div>
      <table className="tbl">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th className="num">Pay rate</th><th className="num">Commission</th><th>Status</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td><span className="row"><Avatar user={u} size={26} /> <strong>{u.name}</strong></span></td>
              <td className="small">{u.email}</td>
              <td>{ROLES[u.role]?.label}</td>
              <td className="num">{u.payRate ? `$${u.payRate}/hr` : "—"}</td>
              <td className="num">{u.commissionPct ? `${u.commissionPct}%` : "—"}</td>
              <td>{u.active !== false ? <span className="pill ok">Active</span> : <span className="pill gray">Inactive</span>}</td>
              <td className="right"><button className="btn link" type="button" onClick={() => setEdit(u)}>Edit</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit && (
        <Modal title={edit.id ? `Edit ${edit.name}` : "Add person"} onClose={() => setEdit(null)} footer={<button className="btn" type="button" disabled={!edit.name || !edit.email} onClick={() => { saveUser(company.id, edit); setEdit(null); }}>Save</button>}>
          <div className="form-grid">
            <Field label="Name"><input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Email (login)"><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label="Role"><select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>{Object.values(ROLES).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
            <Field label="Pay rate $/hr"><NumberInput value={edit.payRate ?? ""} onChange={(v) => setEdit({ ...edit, payRate: v === "" ? null : v })} /></Field>
            <Field label="Commission %"><NumberInput value={edit.commissionPct ?? 0} onChange={(v) => setEdit({ ...edit, commissionPct: v })} /></Field>
            <Field label="Calendar color"><input type="text" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
          </div>
          <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label>
        </Modal>
      )}
    </div>
  );
}

function Membership({ db, company }) {
  const pricing = db.corporate.membershipPricing;
  return (
    <div className="stack">
      <div className="notice">Pilot: switching tiers here is instant so you can demo gating. Billing stays on the existing Stripe flow (PlansModal / VITE_API_BASE_URL) — unchanged.</div>
      <div className="grid g3">
        {MEMBERSHIP_ORDER.map((id) => {
          const m = MEMBERSHIPS[id];
          const price = pricing[id];
          const on = company.membership === id;
          return (
            <div key={id} className="card" style={on ? { borderColor: "var(--fg-blue)", boxShadow: "inset 0 0 0 1px var(--fg-blue)" } : undefined}>
              <div className="row between"><h2>{m.label}</h2>{on && <span className="pill ok">Current</span>}</div>
              <div className="money-lead" style={{ fontSize: 26, margin: "8px 0" }}>{price === 0 ? "Free" : price ? `$${price}/mo` : "Pricing TBD"}</div>
              <p className="small muted">{m.blurb}</p>
              <ul className="small" style={{ paddingLeft: 18 }}>{m.features.map((f) => <li key={f}>{f}</li>)}</ul>
              <button className={`btn block ${on ? "ghost" : ""}`} type="button" disabled={on} onClick={() => updateCompany(company.id, { membership: id })}>{on ? "Current plan" : `Switch to ${m.label}`}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Company({ db, company }) {
  const [c, setC] = useState({ name: company.name, phone: company.phone, email: company.email, logo: company.brand?.logo || "" });
  const dist = distributorFor(db, company);
  const ctx = priceCtxFor(db, company);
  return (
    <div className="split">
      <div className="card">
        <h3 style={{ marginBottom: 12 }}>Company</h3>
        <div className="form-grid">
          <Field label="Company name"><input type="text" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
          <Field label="Phone"><input type="text" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></Field>
          <Field label="Email"><input type="text" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} /></Field>
          <Field label="Logo URL" hint="Branded estimates (Silver+). Upload → storage bucket in production."><input type="text" value={c.logo} onChange={(e) => setC({ ...c, logo: e.target.value })} /></Field>
        </div>
        {c.logo && <img src={c.logo} alt="" style={{ height: 60, marginTop: 12, objectFit: "contain" }} />}
        <button className="btn" style={{ marginTop: 14 }} type="button" onClick={() => updateCompany(company.id, { name: c.name, phone: c.phone, email: c.email, brand: { ...company.brand, logo: c.logo || null } })}>Save</button>
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 12 }}>Floorguard account</h3>
        <div className="kv">
          <span>Distributor</span><span>{dist?.name || "Pending FGP routing"}</span>
          <span>Routing</span><span>{company.routing?.reason}{company.routing?.miles ? ` (${company.routing.miles} mi)` : ""}</span>
          <span>Price level</span><span>{ctx.level.label} · {ctx.level.discountPct}% off list</span>
          <span>Certified installer</span><span>{company.certified ? "Yes" : "Not yet"}</span>
          <span>Shop zip</span><span>{company.zip} {company.place}</span>
        </div>
        <div className="tiny muted" style={{ marginTop: 10 }}>Price level is set by your distributor. Website / content menu ships after the FGP agreements are in place.</div>
      </div>
    </div>
  );
}
