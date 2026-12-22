import { useMemo, useState } from "react";
import { MEMBERSHIPS } from "../../config/access.js";
import { downloadText, toCsv } from "../../lib/csv.js";
import { fgpCatalog, parsePriceListCsv } from "../../lib/pricing.js";
import { orderShare } from "../../lib/revshare.js";
import { savePriceLevels, savePriceList, setContractorLevel, setOrderStatus, updateDistributor } from "../../store/actions.js";
import { byId } from "../../store/selectors.js";
import { Empty, Field, Kpi, Modal, NumberInput, PageHead, Status, Tabs, fmtDate, money, money2 } from "../../ui/kit.jsx";

export default function DistributorPortal({ db, user, route }) {
  const dist = byId(db.distributors, user.distributorId);
  const page = route.parts[1] || "orders";
  if (!dist) return <div className="v1-page"><Empty>Distributor not found.</Empty></div>;
  return (
    <>
      {page === "orders" && <Orders db={db} dist={dist} />}
      {page === "contractors" && <Contractors db={db} dist={dist} />}
      {page === "prices" && <Prices dist={dist} />}
      {page === "settings" && <DistSettings dist={dist} />}
    </>
  );
}

const NEXT = { submitted: ["accepted", "Accept"], accepted: ["staged", "Mark staged / ready"], staged: ["filled", "Mark filled"] };

function Orders({ db, dist }) {
  const [tab, setTab] = useState("open");
  const [open, setOpen] = useState(null);
  const [filled, setFilled] = useState("");
  const all = db.orders.filter((o) => o.kind === "fgp" && o.distributorId === dist.id);
  const list = all.filter((o) => (tab === "open" ? ["submitted", "accepted", "staged"].includes(o.status) : tab === "filled" ? o.status === "filled" : true));
  const month = new Date().toISOString().slice(0, 7);
  const filledMonth = all.filter((o) => o.status === "filled" && String(o.filledAt).slice(0, 7) === month);
  const order = open && byId(db.orders, open);
  const company = order && byId(db.companies, order.companyId);

  return (
    <div className="v1-page">
      <PageHead title="Purchase orders" sub={`ECOS contractors in your territory order here at the price level you set. Delivery: ${dist.poDelivery === "both" ? "email + POS" : dist.poDelivery === "pos" ? "POS" : "email"}.`} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi tone="accent" label="Open POs" value={all.filter((o) => ["submitted", "accepted", "staged"].includes(o.status)).length} />
        <Kpi label="Awaiting accept" value={all.filter((o) => o.status === "submitted").length} />
        <Kpi tone="blue" label="Filled this month" value={money(filledMonth.reduce((s, o) => s + (o.filledAmount || 0), 0))} sub={`${filledMonth.length} orders`} />
        <Kpi label="ECOS contractors" value={db.companies.filter((c) => c.distributorId === dist.id).length} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "open", label: "Open" }, { id: "filled", label: "Filled" }, { id: "all", label: "All" }]} />
      <div className="card">
        {list.length ? (
          <table className="tbl">
            <thead><tr><th>PO</th><th>Contractor</th><th>Submitted</th><th className="num">Lines</th><th className="num">Total</th><th className="num">Filled</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.map((o) => {
                const c = byId(db.companies, o.companyId);
                return (
                  <tr key={o.id} className="click" onClick={() => { setOpen(o.id); setFilled(String(o.filledAmount ?? o.total)); }}>
                    <td className="strong">{o.number}</td>
                    <td>{c?.name}<div className="tiny muted">{c?.place}</div></td>
                    <td className="small">{fmtDate(o.submittedAt)}</td>
                    <td className="num">{o.lines?.length || "—"}</td>
                    <td className="num">{money2(o.total)}</td>
                    <td className="num">{o.filledAmount != null ? money2(o.filledAmount) : "—"}</td>
                    <td><Status value={o.status} /></td>
                    <td className="right">{NEXT[o.status] && <span className="btn link">{NEXT[o.status][1]} →</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>No orders in this view.</Empty>}
      </div>

      {order && (
        <Modal title={`${order.number} — ${company?.name}`} wide onClose={() => setOpen(null)} footer={
          <>
            <button className="btn ghost" type="button" onClick={() => downloadText(`${order.number}.csv`, toCsv(["fgp_sku", "distributor_sku", "product", "kit", "qty", "unit_price", "line_total"], (order.lines || []).map((l) => [l.sku, dist.posSkus?.[l.sku] || "", l.product, l.kitSize, l.qty, l.unitCost, l.lineCost])))}>Export for POS (CSV)</button>
            {order.status !== "filled" && order.status !== "cancelled" && <button className="btn ghost" type="button" onClick={() => { setOrderStatus(order.id, "cancelled"); setOpen(null); }}>Cancel PO</button>}
            {NEXT[order.status] && NEXT[order.status][0] !== "filled" && <button className="btn" type="button" onClick={() => setOrderStatus(order.id, NEXT[order.status][0])}>{NEXT[order.status][1]}</button>}
            {["accepted", "staged", "submitted"].includes(order.status) && (
              <>
                <NumberInput value={filled} onChange={(v) => setFilled(v)} style={{ width: 130 }} />
                <button className="btn ok" type="button" onClick={() => { setOrderStatus(order.id, "filled", { filledAmount: Number(filled) || 0 }); setOpen(null); }}>Mark filled</button>
              </>
            )}
          </>
        }>
          <div className="grid g3" style={{ marginBottom: 12 }}>
            <Kpi label="Contractor" value={<span style={{ fontSize: 16 }}>{company?.name}</span>} sub={`${company?.phone} · ${company?.email}`} />
            <Kpi label="Price level" value={<span style={{ fontSize: 16 }}>{dist.priceLevels.find((l) => l.id === company?.priceLevelId)?.label || "List"}</span>} sub="Set on Contractors & levels" />
            <Kpi label="Status" value={<Status value={order.status} />} sub={order.notes || (order.jobId ? `Job ${byId(db.jobs, order.jobId)?.number}` : "")} />
          </div>
          {order.lines?.length ? (
            <table className="tbl">
              <thead><tr><th>Product</th><th>Kit</th><th>FGP SKU</th><th>Your SKU</th><th className="num">Qty</th><th className="num">Unit</th><th className="num">Line</th></tr></thead>
              <tbody>{order.lines.map((l, i) => <tr key={i}><td>{l.product}</td><td className="small">{l.kitSize}</td><td className="tiny">{l.sku}</td><td className="tiny">{dist.posSkus?.[l.sku] || <span className="muted">unmapped</span>}</td><td className="num">{l.qty}</td><td className="num">{money2(l.unitCost)}</td><td className="num">{money2(l.lineCost)}</td></tr>)}</tbody>
              <tfoot><tr><td colSpan={6} className="num">Total</td><td className="num">{money2(order.total)}</td></tr></tfoot>
            </table>
          ) : <Empty>Historical order — no line detail.</Empty>}
          <div className="tiny muted" style={{ marginTop: 10 }}>Filled amount is what FGP's revenue share is calculated on (you can fill short). Rev share on this order: {money2(orderShare({ ...order, status: "filled", filledAmount: Number(filled) || 0 }, company).amount)}.</div>
        </Modal>
      )}
    </div>
  );
}

function Contractors({ db, dist }) {
  const list = db.companies.filter((c) => c.distributorId === dist.id);
  const referred = db.companies.filter((c) => c.referredBy === dist.id);
  return (
    <div className="v1-page">
      <PageHead title="Contractors & price levels" sub="Set each contractor's price level. Their materials cost = your uploaded price, or FGP list less the level discount." />
      <div className="card">
        <table className="tbl">
          <thead><tr><th>Contractor</th><th>Membership</th><th>Class</th><th>Referred by you</th><th className="num">Filled (all time)</th><th>Price level</th></tr></thead>
          <tbody>
            {list.map((c) => {
              const filled = db.orders.filter((o) => o.companyId === c.id && o.status === "filled").reduce((s, o) => s + (o.filledAmount || 0), 0);
              return (
                <tr key={c.id}>
                  <td className="strong">{c.name}<div className="tiny muted">{c.place} · {c.routing?.miles} mi</div></td>
                  <td>{MEMBERSHIPS[c.membership]?.label}</td>
                  <td><span className="pill gray">{c.customerClass}</span>{c.fgpMidwestExisting && <span className="pill mid" style={{ marginLeft: 4 }}>FGP Midwest existing</span>}</td>
                  <td>{c.referredBy === dist.id ? "Yes" : "—"}</td>
                  <td className="num">{money(filled)}</td>
                  <td>
                    <select value={c.priceLevelId} style={{ width: 180, height: 32 }} onChange={(e) => setContractorLevel(c.id, e.target.value)}>
                      {dist.priceLevels.map((l) => <option key={l.id} value={l.id}>{l.label} ({l.discountPct}% off)</option>)}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <Empty>No ECOS contractors routed to you yet.</Empty>}
      </div>
      <div className="small muted" style={{ marginTop: 10 }}>{referred.length} sign-up{referred.length === 1 ? "" : "s"} came through your referral link.</div>
    </div>
  );
}

function Prices({ dist }) {
  const catalog = useMemo(() => fgpCatalog(), []);
  const [result, setResult] = useState(null);
  const [replace, setReplace] = useState(false);
  const [q, setQ] = useState("");
  const template = () =>
    downloadText(`${dist.id}_price_list_template.csv`, toCsv(["fgp_sku", "product", "kit_size", "fgp_list_price", "price", "distributor_sku"], catalog.map((c) => [c.sku, c.name, c.size, c.msrp, dist.priceList[c.sku] ?? "", dist.posSkus?.[c.sku] ?? ""])));
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const parsed = parsePriceListCsv(await file.text());
    setResult(parsed);
    e.target.value = "";
  };
  const rows = catalog.filter((c) => !q || `${c.name} ${c.sku}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="v1-page">
      <PageHead title="Price list" sub={`Upload your price list mapped to FGP SKUs. Anything you don't price falls back to FGP list less the contractor's level. Last update: ${dist.priceListUpdatedAt ? fmtDate(dist.priceListUpdatedAt) : "never"}.`}>
        <button className="btn ghost" type="button" onClick={template}>Download template</button>
        <label className="btn">Upload CSV<input type="file" accept=".csv,text/csv" hidden onChange={onFile} /></label>
      </PageHead>
      {result && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row between">
            <div><strong>{result.matched}</strong> prices matched to FGP SKUs · <strong>{result.unmatched.length}</strong> rows need attention</div>
            <div className="row">
              <label className="check small"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace entire list (otherwise merge)</label>
              <button className="btn" type="button" disabled={!result.matched} onClick={() => { savePriceList(dist.id, result.prices, result.posSkus, { replace }); setResult(null); }}>Apply {result.matched} prices</button>
            </div>
          </div>
          {result.unmatched.length > 0 && (
            <table className="tbl" style={{ marginTop: 10 }}>
              <thead><tr><th>CSV line</th><th>Problem</th></tr></thead>
              <tbody>{result.unmatched.slice(0, 20).map((u) => <tr key={u.line}><td>{u.line}</td><td className="small">{u.reason}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      )}
      <div className="card">
        <div className="card-head"><h3>{Object.keys(dist.priceList).length} of {catalog.length} SKUs priced</h3><input type="text" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} /></div>
        <div className="tbl-wrap" style={{ maxHeight: 560, overflowY: "auto" }}>
          <table className="tbl">
            <thead><tr><th>Product</th><th>Kit</th><th>FGP SKU</th><th className="num">FGP list</th><th className="num">Your price</th><th>Your SKU</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.sku}>
                  <td>{c.name}</td>
                  <td className="small">{c.size}</td>
                  <td className="tiny muted">{c.sku}</td>
                  <td className="num muted">{money2(c.msrp)}</td>
                  <td className="num strong">{dist.priceList[c.sku] != null ? money2(dist.priceList[c.sku]) : <span className="muted">list − level</span>}</td>
                  <td className="tiny">{dist.posSkus?.[c.sku] || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DistSettings({ dist }) {
  const [levels, setLevels] = useState(dist.priceLevels);
  const link = `${window.location.origin}${window.location.pathname}#/login?ref=${dist.referralCode}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="v1-page">
      <PageHead title="PO delivery & referral" />
      <div className="split">
        <div className="stack">
          <div className="card">
            <h3 style={{ marginBottom: 12 }}>How should POs reach you?</h3>
            <div className="steps">
              {[["email", "Email"], ["pos", "POS"], ["both", "Both"]].map(([v, l]) => <button key={v} type="button" className={dist.poDelivery === v ? "on" : ""} onClick={() => updateDistributor(dist.id, { poDelivery: v })}>{l}</button>)}
            </div>
            <div className="form-grid">
              <Field label="Order email"><input type="email" value={dist.email || ""} onChange={(e) => updateDistributor(dist.id, { email: e.target.value })} /></Field>
              <Field label="POS system" hint="Integration is a stub — POs land in the outbox">
                <select value={dist.posSource || "none"} onChange={(e) => updateDistributor(dist.id, { posSource: e.target.value })}>
                  {["none", "square", "quickbooks-pos", "lightspeed", "epicor", "csv"].map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </Field>
            </div>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 12 }}>Price levels</h3>
            {levels.map((l, i) => (
              <div key={l.id} className="row" style={{ marginBottom: 8, flexWrap: "nowrap" }}>
                <input className="cell" type="text" value={l.label} onChange={(e) => setLevels(levels.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} />
                <NumberInput className="cell num" style={{ width: 100 }} value={l.discountPct} onChange={(v) => setLevels(levels.map((x, k) => (k === i ? { ...x, discountPct: v } : x)))} />
                <span className="small muted nowrap">% off list</span>
              </div>
            ))}
            <button className="btn sm" type="button" onClick={() => savePriceLevels(dist.id, levels)}>Save levels</button>
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Your contractor sign-up link</h3>
          <p className="small muted">Share it with contractors. Sign-ups are tracked to {dist.name} for FGP.</p>
          <input type="text" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button className="btn block" style={{ marginTop: 10 }} type="button" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
          <div className="hr" />
          <div className="kv small">
            <span>Location</span><span>{dist.address}</span>
            <span>Territory</span><span>~2-hour drive radius</span>
            <span>Phone</span><span>{dist.phone}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
