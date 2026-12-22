import { lazy, Suspense, useMemo, useState } from "react";
import { MEMBERSHIPS, MEMBERSHIP_ORDER } from "../../config/access.js";
import { downloadText, parseCsvObjects } from "../../lib/csv.js";
import { monthKey, monthlyReport, monthlyReportCsv, REV_SHARE_RATES } from "../../lib/revshare.js";
import { assignLead, assignOrderDistributor, importSystems, overrideCompanyRouting, reviewSystem, setCompanyFlags, setMembershipPricing, updateSystem } from "../../store/actions.js";
import { byId } from "../../store/selectors.js";
import { Empty, Field, Kpi, Modal, NumberInput, PageHead, Status, Tabs, fmtDate, fmtDateTime, money, money2 } from "../../ui/kit.jsx";

const ReportingDashboard = lazy(() => import("./CfoDashboard.jsx"));

export default function CorporatePortal({ db, user, route }) {
  const page = route.parts[1] || "dashboard";
  const props = { db, user };
  switch (page) {
    case "revshare": return <RevShare {...props} />;
    case "routing": return <Routing {...props} />;
    case "contractors": return <Contractors {...props} />;
    case "leads": return <Leads {...props} />;
    case "systems": return <Systems {...props} />;
    case "distributors": return <Distributors {...props} />;
    case "memberships": return <Memberships {...props} />;
    case "outbox": return <Outbox {...props} />;
    default:
      return (
        <Suspense fallback={<div className="v1-page muted">Loading dashboard…</div>}>
          <ReportingDashboard db={db} />
        </Suspense>
      );
  }
}

function monthsBack(n) {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
}

function RevShare({ db }) {
  const months = monthsBack(6);
  const [month, setMonth] = useState(months[0]);
  const report = monthlyReport({ orders: db.orders, contractors: db.companies, distributors: db.distributors, month });
  const trend = months.slice().reverse().map((m) => ({ m, r: monthlyReport({ orders: db.orders, contractors: db.companies, distributors: db.distributors, month: m }) }));
  const maxShare = Math.max(1, ...trend.map((t) => t.r.totals.share));
  return (
    <div className="v1-page">
      <PageHead title="Revenue share" sub={`Owed on orders FGP or a distributor actually filled: ${REV_SHARE_RATES.new * 100}% new/returning (no purchase in 6 months), ${REV_SHARE_RATES.current * 100}% current. FGP Midwest's existing customers excluded.`}>
        <select value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 160 }}>{months.map((m) => <option key={m} value={m}>{new Date(`${m}-15`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</option>)}</select>
        <button className="btn" type="button" onClick={() => downloadText(`ecos_rev_share_${month}.csv`, monthlyReportCsv(report))}>Export for reconciliation</button>
      </PageHead>
      <div className="grid g4">
        <Kpi tone="accent" label="Share owed" value={money2(report.totals.share)} sub={new Date(`${month}-15`).toLocaleDateString("en-US", { month: "long" })} />
        <Kpi tone="blue" label="Filled through ECOS" value={money(report.totals.filled)} sub={`${report.totals.orders} orders`} />
        <Kpi label="Effective rate" value={report.totals.filled ? `${((report.totals.share / report.totals.filled) * 100).toFixed(2)}%` : "—"} />
        <Kpi label="Excluded (FGP Midwest existing)" value={money(report.rows.filter((r) => r.fgpMidwestExisting).reduce((s, r) => s + r.filledAmount, 0))} />
      </div>
      <div className="split" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="card-head"><h3>Filled orders</h3></div>
          {report.rows.length ? (
            <table className="tbl">
              <thead><tr><th>Order</th><th>Filled</th><th>Contractor</th><th>Distributor</th><th>Class</th><th className="num">Filled $</th><th className="num">Rate</th><th className="num">Share</th></tr></thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.orderId}>
                    <td className="strong">{r.orderId}</td>
                    <td className="small">{fmtDate(r.filledAt)}</td>
                    <td>{r.contractor}{r.fgpMidwestExisting && <div><span className="pill mid">FGP Midwest existing</span></div>}</td>
                    <td className="small">{r.distributor}</td>
                    <td><span className="pill gray">{r.customerClass}</span></td>
                    <td className="num">{money2(r.filledAmount)}</td>
                    <td className="num">{(r.rate * 100).toFixed(0)}%</td>
                    <td className="num strong">{money2(r.share)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={5}>Total</td><td className="num">{money2(report.totals.filled)}</td><td /><td className="num">{money2(report.totals.share)}</td></tr></tfoot>
            </table>
          ) : <Empty>No filled orders this month.</Empty>}
        </div>
        <div className="stack">
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>By distributor</h3>
            {report.totalsByDistributor.map((t) => <div key={t.distributor} className="list-item"><div style={{ flex: 1 }}><strong>{t.distributor}</strong><div className="small muted">{t.orders} orders · {money(t.filled)}</div></div><strong>{money2(t.share)}</strong></div>)}
            {!report.totalsByDistributor.length && <Empty>—</Empty>}
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>6-month trend</h3>
            {trend.map(({ m, r }) => (
              <div key={m} className="row" style={{ marginBottom: 6, flexWrap: "nowrap" }}>
                <span className="small" style={{ width: 60 }}>{new Date(`${m}-15`).toLocaleDateString("en-US", { month: "short" })}</span>
                <div className="bar red" style={{ flex: 1 }}><span style={{ width: `${(r.totals.share / maxShare) * 100}%` }} /></div>
                <span className="small strong" style={{ width: 80, textAlign: "right" }}>{money2(r.totals.share)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Routing({ db, user }) {
  const companies = db.companies.filter((c) => c.routing?.status === "review" && !c.distributorId);
  const allCompanies = db.companies;
  const leads = db.leads.filter((l) => !l.assignedCompanyId);
  const orders = db.orders.filter((o) => o.status === "routing_review");
  const [pick, setPick] = useState({});
  const distName = (id) => byId(db.distributors, id)?.name || id;
  return (
    <div className="v1-page">
      <PageHead title="Routing queue" sub="Unclear or uncovered zips land here. FGP Corporate can assign — and override any assignment." />
      <div className="card">
        <div className="card-head"><h3>Contractors needing a distributor ({companies.length})</h3></div>
        {companies.length ? companies.map((c) => (
          <div key={c.id} className="list-item">
            <div style={{ flex: 1 }}><strong>{c.name}</strong> <Status value={c.status} /><div className="small muted">{c.zip} {c.place} · {c.routing.reason} {c.routing.candidates?.length ? `Nearest: ${c.routing.candidates.map((x) => `${distName(x.id)} ${x.miles} mi`).join(", ")}` : ""}</div></div>
            <select value={pick[c.id] || c.routing.candidates?.[0]?.id || ""} onChange={(e) => setPick({ ...pick, [c.id]: e.target.value })} style={{ width: 230 }}>
              {db.distributors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button className="btn sm" type="button" onClick={() => overrideCompanyRouting(c.id, pick[c.id] || c.routing.candidates?.[0]?.id || db.distributors[0].id, user.id)}>Assign</button>
          </div>
        )) : <Empty>Queue clear.</Empty>}
      </div>
      <div className="card">
        <div className="card-head"><h3>Leads with no certified installer ({leads.length})</h3></div>
        {leads.length ? leads.map((l) => (
          <div key={l.id} className="list-item">
            <div style={{ flex: 1 }}><strong>{l.name}</strong><div className="small muted">{l.zip} {l.place} · {l.project} · {l.routing?.reason}</div></div>
            <select value={pick[l.id] || ""} onChange={(e) => setPick({ ...pick, [l.id]: e.target.value })} style={{ width: 230 }}>
              <option value="">Choose installer…</option>
              {allCompanies.filter((c) => c.status === "active").map((c) => <option key={c.id} value={c.id}>{c.name} ({c.place})</option>)}
            </select>
            <button className="btn sm" type="button" disabled={!pick[l.id]} onClick={() => assignLead(l.id, pick[l.id], user.id)}>Assign</button>
          </div>
        )) : <Empty>Queue clear.</Empty>}
      </div>
      <div className="card">
        <div className="card-head"><h3>POs from unrouted contractors ({orders.length})</h3></div>
        {orders.length ? orders.map((o) => (
          <div key={o.id} className="list-item">
            <div style={{ flex: 1 }}><strong>{o.number}</strong> · {byId(db.companies, o.companyId)?.name}<div className="small muted">{money2(o.total)} · {fmtDate(o.submittedAt)}</div></div>
            <select value={pick[o.id] || ""} onChange={(e) => setPick({ ...pick, [o.id]: e.target.value })} style={{ width: 230 }}>
              <option value="">Choose distributor…</option>
              {db.distributors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button className="btn sm" type="button" disabled={!pick[o.id]} onClick={() => assignOrderDistributor(o.id, pick[o.id])}>Send</button>
          </div>
        )) : <Empty>Queue clear.</Empty>}
      </div>
      <div className="card">
        <div className="card-head"><h3>Override an existing assignment</h3></div>
        <table className="tbl">
          <thead><tr><th>Contractor</th><th>Zip</th><th>Current distributor</th><th>Reason</th><th /></tr></thead>
          <tbody>
            {db.companies.filter((c) => c.distributorId).map((c) => (
              <tr key={c.id}>
                <td className="strong">{c.name}</td>
                <td className="small">{c.zip} {c.place}</td>
                <td>
                  <select value={c.distributorId} style={{ width: 230, height: 32 }} onChange={(e) => overrideCompanyRouting(c.id, e.target.value, user.id)}>
                    {db.distributors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </td>
                <td className="small muted">{c.routing?.overriddenBy ? "FGP override" : `${c.routing?.reason} ${c.routing?.miles ?? ""} mi`}</td>
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Contractors({ db }) {
  return (
    <div className="v1-page">
      <PageHead title="Contractors" sub="Revenue-share class is taken at sign-up and snapshotted on each order. Flag FGP Midwest's existing customers to exclude them." />
      <div className="card">
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Contractor</th><th>Status</th><th>Membership</th><th>Distributor</th><th>Referred by</th><th>Class</th><th>FGP Midwest existing</th><th>Certified</th><th className="num">Filled YTD</th></tr></thead>
            <tbody>
              {db.companies.map((c) => {
                const year = String(new Date().getFullYear());
                const filled = db.orders.filter((o) => o.companyId === c.id && o.status === "filled" && String(o.filledAt).startsWith(year)).reduce((s, o) => s + (o.filledAmount || 0), 0);
                return (
                  <tr key={c.id}>
                    <td className="strong">{c.name}<div className="tiny muted">{c.place}</div></td>
                    <td>
                      <select value={c.status} style={{ height: 30, width: 110 }} onChange={(e) => setCompanyFlags(c.id, { status: e.target.value })}>
                        {["pending", "active", "suspended"].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td>{MEMBERSHIPS[c.membership]?.label}</td>
                    <td className="small">{byId(db.distributors, c.distributorId)?.name || <span className="pill bad">Unrouted</span>}</td>
                    <td className="small">{byId(db.distributors, c.referredBy)?.name || "—"}</td>
                    <td>
                      <select value={c.customerClass} style={{ height: 30, width: 120 }} onChange={(e) => setCompanyFlags(c.id, { customerClass: e.target.value })}>
                        {["new", "returning", "current"].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td style={{ textAlign: "center" }}><input type="checkbox" checked={Boolean(c.fgpMidwestExisting)} onChange={(e) => setCompanyFlags(c.id, { fgpMidwestExisting: e.target.checked })} /></td>
                    <td style={{ textAlign: "center" }}><input type="checkbox" checked={Boolean(c.certified)} onChange={(e) => setCompanyFlags(c.id, { certified: e.target.checked })} /></td>
                    <td className="num">{money(filled)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Leads({ db, user }) {
  const [tab, setTab] = useState("all");
  const list = db.leads.filter((l) => tab === "all" || (tab === "unassigned" ? !l.assignedCompanyId : l.status === tab));
  const by = (s) => db.leads.filter((l) => l.status === s).length;
  return (
    <div className="v1-page">
      <PageHead title="Leads" sub="Routed to the certified installer for the zip. You can see what each installer did with every lead." />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Total" value={db.leads.length} />
        <Kpi label="Worked (contacted+)" value={db.leads.filter((l) => l.status !== "new").length} />
        <Kpi tone="blue" label="Won" value={by("won")} />
        <Kpi tone="accent" label="Unassigned" value={db.leads.filter((l) => !l.assignedCompanyId).length} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "all", label: "All" }, { id: "unassigned", label: "Unassigned" }, { id: "new", label: "Untouched" }, { id: "won", label: "Won" }, { id: "lost", label: "Lost" }]} />
      <div className="card">
        <table className="tbl">
          <thead><tr><th>Lead</th><th>Zip</th><th>Installer</th><th>Status</th><th>History</th><th>Quote</th><th>Reassign</th></tr></thead>
          <tbody>
            {list.map((l) => {
              const q = l.quoteId && byId(db.quotes, l.quoteId);
              return (
                <tr key={l.id}>
                  <td className="strong">{l.name}<div className="tiny muted">{l.project} · {fmtDate(l.createdAt)} · {l.source === "ghl" ? "GHL" : "Floorguard.com"}</div></td>
                  <td className="small">{l.zip} {l.place}</td>
                  <td className="small">{byId(db.companies, l.assignedCompanyId)?.name || <span className="pill bad">Unassigned</span>}{l.routing?.miles ? <div className="tiny muted">{l.routing.miles} mi</div> : null}</td>
                  <td><Status value={l.status} /></td>
                  <td className="tiny muted">{(l.history || []).map((h) => `${h.status} ${fmtDate(h.at)}`).join(" → ") || "—"}</td>
                  <td className="small">{q ? `${q.number} · ${money(q.totalsSnapshot?.total)}` : "—"}</td>
                  <td>
                    <select value={l.assignedCompanyId || ""} style={{ height: 30, width: 170 }} onChange={(e) => e.target.value && assignLead(l.id, e.target.value, user.id)}>
                      <option value="">—</option>
                      {db.companies.filter((c) => c.status === "active").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const IMPORT_COLUMNS = "system_code, label, primer, layer, product, notes (one row per layer)";

function Systems({ db, user }) {
  const [tab, setTab] = useState("review");
  const [open, setOpen] = useState(null);
  const [notes, setNotes] = useState("");
  const lib = db.systemsLibrary.filter((s) => s.scope === "fgp");
  const list = lib.filter((s) => (tab === "review" ? s.status === "review" : tab === "published" ? s.status === "published" : true));
  const sys = open && byId(db.systemsLibrary, open);

  const onCsv = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const rows = parseCsvObjects(await file.text());
    const grouped = {};
    rows.forEach((r) => {
      const code = r.system_code || r.code;
      if (!code) return;
      const g = (grouped[code] ||= { code, label: r.label || code, primer: r.primer || "HyperPrime MVB", priceRange: r.price_range || "", layers: [] });
      if (r.layer || r.product) g.layers.push({ layer: r.layer || "", product: r.product || "", notes: r.notes || "" });
    });
    importSystems(Object.values(grouped).map((g) => ({ ...g, warnings: ["Imported from spreadsheet — review every layer before publishing."] })), user.id, "Spreadsheet import");
    e.target.value = "";
  };

  return (
    <div className="v1-page">
      <PageHead title="Systems library" sub="Imports (spreadsheet or TDS-PDF pre-fill) always go through human review, then FGP sign-off. No unattended scraping. MVB is always the listed primer.">
        <label className="btn ghost">Import spreadsheet<input type="file" accept=".csv" hidden onChange={onCsv} /></label>
        <button className="btn ghost" type="button" onClick={() => importSystems([{ code: "TDS-DRAFT", label: "TDS pre-fill (draft)", primer: "HyperPrime MVB", priceRange: "", layers: [{ layer: "Primer", product: "HyperPrime MVB", notes: "" }, { layer: "Basecoat", product: "(from TDS)", notes: "Verify coverage" }], warnings: ["Pre-filled from a TDS PDF — values must be confirmed by a person."] }], user.id, "TDS PDF pre-fill — needs human review")}>TDS PDF pre-fill</button>
      </PageHead>
      <div className="tiny muted" style={{ marginBottom: 10 }}>Spreadsheet columns: {IMPORT_COLUMNS}. TDS parsing is a stub — Darriel wires the PDF extractor; the review step stays.</div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "review", label: `Needs review (${lib.filter((s) => s.status === "review").length})` }, { id: "published", label: "Published" }, { id: "all", label: "All" }]} />
      <div className="grid g2">
        {list.map((s) => (
          <div key={s.id} className="card" style={{ cursor: "pointer" }} onClick={() => { setOpen(s.id); setNotes(s.reviewNotes || ""); }}>
            <div className="row between"><h3>{s.label}</h3><Status value={s.status} /></div>
            <div className="small muted" style={{ margin: "4px 0 8px" }}>{s.code} · primer {s.primer} · {s.source}</div>
            <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>{s.layers.slice(0, 6).map((l, i) => <li key={i}>{l.layer} — {l.product}</li>)}</ol>
          </div>
        ))}
        {!list.length && <Empty>Nothing here.</Empty>}
      </div>
      {sys && (
        <Modal title={`Review — ${sys.label}`} wide onClose={() => setOpen(null)} footer={
          <>
            <button className="btn ghost" type="button" onClick={() => { reviewSystem(sys.id, "reject", user.id, notes); setOpen(null); }}>Reject</button>
            <button className="btn ok" type="button" disabled={!/mvb|mv2112/i.test(sys.primer)} onClick={() => { reviewSystem(sys.id, "publish", user.id, notes); setOpen(null); }}>FGP sign-off · publish</button>
          </>
        }>
          {sys.warnings?.map((w) => <div key={w} className="notice warn small" style={{ marginBottom: 8 }}>{w}</div>)}
          {!/mvb|mv2112/i.test(sys.primer) && <div className="notice bad small" style={{ marginBottom: 8 }}>Primer must be an MVB product before publishing.</div>}
          <div className="form-grid">
            <Field label="Label"><input type="text" value={sys.label} onChange={(e) => updateSystem(sys.id, { label: e.target.value })} /></Field>
            <Field label="Code"><input type="text" value={sys.code} onChange={(e) => updateSystem(sys.id, { code: e.target.value })} /></Field>
            <Field label="Primer"><input type="text" value={sys.primer} onChange={(e) => updateSystem(sys.id, { primer: e.target.value })} /></Field>
            <Field label="Price range"><input type="text" value={sys.priceRange} onChange={(e) => updateSystem(sys.id, { priceRange: e.target.value })} /></Field>
          </div>
          <table className="tbl" style={{ marginTop: 12 }}>
            <thead><tr><th>Layer</th><th>Product</th><th>Notes / coverage</th></tr></thead>
            <tbody>
              {sys.layers.map((l, i) => (
                <tr key={i}>
                  {["layer", "product", "notes"].map((k) => (
                    <td key={k}><input className="cell" type="text" value={l[k]} onChange={(e) => updateSystem(sys.id, { layers: sys.layers.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <Field label="Review notes" style={{ marginTop: 12 }}><input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <div className="tiny muted" style={{ marginTop: 8 }}>Submitted by {byId(db.users, sys.submittedBy)?.name || "FGP"} · {sys.source}</div>
        </Modal>
      )}
    </div>
  );
}

function Distributors({ db }) {
  const month = monthKey(new Date().toISOString());
  return (
    <div className="v1-page">
      <PageHead title="Distributors" sub="16 locations. Territory ≈ 2-hour drive; overlaps split at the midpoint." />
      <div className="card">
        <table className="tbl">
          <thead><tr><th>Distributor</th><th>Location</th><th className="num">Contractors</th><th className="num">Referrals</th><th className="num">SKUs priced</th><th>PO delivery</th><th className="num">Filled this month</th></tr></thead>
          <tbody>
            {db.distributors.map((d) => (
              <tr key={d.id}>
                <td className="strong">{d.name}<div className="tiny muted">{d.email}</div></td>
                <td className="small">{d.address}</td>
                <td className="num">{db.companies.filter((c) => c.distributorId === d.id).length}</td>
                <td className="num">{db.companies.filter((c) => c.referredBy === d.id).length}</td>
                <td className="num">{Object.keys(d.priceList || {}).length}</td>
                <td className="small">{d.poDelivery}{d.posSource && d.posSource !== "none" ? ` · ${d.posSource}` : ""}</td>
                <td className="num">{money(db.orders.filter((o) => o.distributorId === d.id && o.status === "filled" && monthKey(o.filledAt) === month).reduce((s, o) => s + (o.filledAmount || 0), 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Memberships({ db }) {
  const [p, setP] = useState(db.corporate.membershipPricing);
  const counts = useMemo(() => Object.fromEntries(MEMBERSHIP_ORDER.map((m) => [m, db.companies.filter((c) => c.membership === m).length])), [db.companies]);
  const mrr = MEMBERSHIP_ORDER.reduce((s, m) => s + (Number(p[m]) || 0) * counts[m], 0);
  return (
    <div className="v1-page">
      <PageHead title="Memberships" sub="Bronze free · Silver $149/mo · Gold priced later (likely $300+). No $49 tier. Stripe flow unchanged." />
      <div className="grid g3">
        {MEMBERSHIP_ORDER.map((m) => (
          <div key={m} className="card">
            <div className="row between"><h2>{MEMBERSHIPS[m].label}</h2><span className="pill">{counts[m]} contractors</span></div>
            <Field label="Monthly price ($)" hint={m === "gold" ? "Leave blank until FGP sets it" : ""} style={{ marginTop: 10 }}>
              <NumberInput value={p[m] ?? ""} onChange={(v) => setP({ ...p, [m]: v === "" ? null : v })} />
            </Field>
            <ul className="small" style={{ paddingLeft: 18 }}>{MEMBERSHIPS[m].features.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn" type="button" onClick={() => setMembershipPricing(p)}>Save pricing</button>
        <span className="small muted">Pilot MRR at these prices: <strong>{money(mrr)}</strong></span>
      </div>
    </div>
  );
}

function Outbox({ db }) {
  return (
    <div className="v1-page">
      <PageHead title="Integration outbox" sub="Every event that would go to GHL, QBO, a distributor POS, or email. All stubs in the pilot — nothing leaves the browser. Darriel connects each system; we don't rebuild them." />
      <div className="card">
        <table className="tbl">
          <thead><tr><th>When</th><th>System</th><th>Event</th><th>Ref</th><th>Summary</th><th>Status</th></tr></thead>
          <tbody>
            {db.outbox.slice(0, 200).map((e) => (
              <tr key={e.id}>
                <td className="small nowrap">{fmtDateTime(e.at)}</td>
                <td><span className="pill">{e.system}</span></td>
                <td className="small">{e.event}</td>
                <td className="small strong">{e.ref}</td>
                <td className="small">{e.summary}</td>
                <td><span className="pill gray">{e.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
