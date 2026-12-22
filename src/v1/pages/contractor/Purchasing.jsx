import { useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import { hasFeature } from "../../config/access.js";
import { fgpCatalog, round2, unitCost } from "../../lib/pricing.js";
import { markVendorOrderSent, saveVendor, saveVendorOrder, submitFgpOrder } from "../../store/actions.js";
import { byId, priceCtxFor } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Empty, Field, Locked, Modal, NumberInput, PageHead, Status, Tabs, fmtDate, money, money2 } from "../../ui/kit.jsx";

export default function PurchasingPage({ db, user, company, query }) {
  const [tab, setTab] = useState(query.get("tab") || "fgp");
  const ctx = priceCtxFor(db, company);
  const orders = db.orders.filter((o) => o.companyId === company.id);
  const [open, setOpen] = useState(null);
  return (
    <div className="v1-page">
      <PageHead title="Purchasing" sub={ctx.distributor ? `FGP orders route to ${ctx.distributor.name} at your ${ctx.level.label} pricing (${ctx.level.discountPct}% off list unless they set a price).` : "No distributor assigned yet — FGP Corporate is routing your zip. Orders go to their queue."}>
        <button className="btn ghost" type="button" onClick={() => go("/c/materials")}>Materials calculator</button>
      </PageHead>
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: "fgp", label: `FGP orders (${orders.filter((o) => o.kind === "fgp").length})` },
        { id: "new", label: "New FGP PO" },
        { id: "vendor", label: `Other vendors (${orders.filter((o) => o.kind === "vendor").length})` },
      ]} />

      {tab === "fgp" && (
        <div className="card">
          {orders.filter((o) => o.kind === "fgp").length ? (
            <table className="tbl">
              <thead><tr><th>PO</th><th>Distributor</th><th>Job</th><th>Source</th><th className="num">Total</th><th className="num">Filled</th><th>Submitted</th><th>Status</th></tr></thead>
              <tbody>
                {orders.filter((o) => o.kind === "fgp").map((o) => (
                  <tr key={o.id} className="click" onClick={() => setOpen(o)}>
                    <td className="strong">{o.number}</td>
                    <td className="small">{byId(db.distributors, o.distributorId)?.name || <span className="pill bad">FGP routing</span>}</td>
                    <td className="small">{byId(db.jobs, o.jobId)?.number || "—"}</td>
                    <td className="small">{o.source}</td>
                    <td className="num">{money2(o.total)}</td>
                    <td className="num">{o.filledAmount != null ? money2(o.filledAmount) : "—"}</td>
                    <td className="small muted">{fmtDate(o.submittedAt)}</td>
                    <td><Status value={o.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No FGP orders yet. Order from a job's ordering sheet or the materials calculator.</Empty>}
        </div>
      )}

      {tab === "new" && (hasFeature(company.membership, "manualPo") ? <ManualPo db={db} company={company} ctx={ctx} onDone={() => setTab("fgp")} /> : <Locked tier="silver" feature="Manual FGP purchase orders" onUpgrade={() => go("/c/settings/membership")} />)}
      {tab === "vendor" && (hasFeature(company.membership, "vendorPo") ? <VendorPos db={db} company={company} user={user} /> : <Locked tier="silver" feature="Other-vendor purchase orders" onUpgrade={() => go("/c/settings/membership")} />)}

      {open && (
        <Modal title={`${open.number} — ${byId(db.distributors, open.distributorId)?.name || "FGP routing"}`} onClose={() => setOpen(null)}>
          <PoLines lines={open.lines} />
          {open.notes && <div className="notice small" style={{ marginTop: 10 }}>{open.notes}</div>}
          <div className="small muted" style={{ marginTop: 10 }}>{(open.history || []).map((h) => `${h.status} ${fmtDate(h.at)}`).join(" → ")}</div>
        </Modal>
      )}
    </div>
  );
}

function PoLines({ lines }) {
  if (!lines?.length) return <Empty>Line detail not captured for this historical order.</Empty>;
  return (
    <table className="tbl">
      <thead><tr><th>Product</th><th>Kit</th><th className="num">Qty</th><th className="num">Unit</th><th className="num">Line</th></tr></thead>
      <tbody>{lines.map((l, i) => <tr key={i}><td>{l.product}</td><td className="small">{l.kitSize}</td><td className="num">{l.qty}</td><td className="num">{money2(l.unitCost)}</td><td className="num">{money2(l.lineCost)}</td></tr>)}</tbody>
      <tfoot><tr><td colSpan={4} className="num">Total</td><td className="num">{money2(lines.reduce((s, l) => s + (l.lineCost || 0), 0))}</td></tr></tfoot>
    </table>
  );
}

function ManualPo({ db, company, ctx, onDone }) {
  const catalog = useMemo(() => fgpCatalog(), []);
  const [q, setQ] = useState("");
  const [cart, setCart] = useState({});
  const [jobId, setJobId] = useState("");
  const [notes, setNotes] = useState("");
  const shown = catalog.filter((c) => !q || `${c.name} ${c.size} ${c.category}`.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  const lines = Object.entries(cart).filter(([, qty]) => qty > 0).map(([sku, qty]) => {
    const item = catalog.find((c) => c.sku === sku);
    const { cost, source } = unitCost(item, ctx);
    return { sku, productKey: item.productKey, product: item.name, kitSize: item.size, qty, unitCost: cost, lineCost: round2(cost * qty), priceSource: source, layer: "Manual" };
  });
  const total = round2(lines.reduce((s, l) => s + l.lineCost, 0));
  return (
    <div className="split">
      <div className="card">
        <div className="card-head"><h3>FGP catalog</h3><input type="text" placeholder="Search products…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} /></div>
        <div className="tbl-wrap" style={{ maxHeight: 520, overflowY: "auto" }}>
          <table className="tbl">
            <thead><tr><th>Product</th><th>Kit</th><th className="num">List</th><th className="num">Your price</th><th className="num" style={{ width: 90 }}>Qty</th></tr></thead>
            <tbody>
              {shown.map((c) => {
                const u = unitCost(c, ctx);
                return (
                  <tr key={c.sku}>
                    <td>{c.name}<div className="tiny muted">{c.category}</div></td>
                    <td className="small">{c.size}</td>
                    <td className="num muted">{money2(c.msrp)}</td>
                    <td className="num strong">{money2(u.cost)}{u.source === "distributor" && <div className="tiny muted">dist. price</div>}</td>
                    <td><NumberInput className="cell num" min={0} value={cart[c.sku] || ""} onChange={(v) => setCart({ ...cart, [c.sku]: Number(v) || 0 })} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 10 }}>PO to {ctx.distributor?.name || "FGP Corporate (routing)"}</h3>
        {lines.length ? <PoLines lines={lines} /> : <Empty>Add quantities from the catalog.</Empty>}
        <div className="form-grid" style={{ marginTop: 12 }}>
          <Field label="Link to job (optional)">
            <select value={jobId} onChange={(e) => setJobId(e.target.value)}>
              <option value="">No job</option>
              {db.jobs.filter((j) => j.companyId === company.id && j.status !== "complete").map((j) => <option key={j.id} value={j.id}>{j.number} — {j.title}</option>)}
            </select>
          </Field>
          <Field label="Notes for distributor"><input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Will-call Thursday AM" /></Field>
        </div>
        <button className="btn block lg" style={{ marginTop: 14 }} type="button" disabled={!lines.length} onClick={() => { submitFgpOrder({ companyId: company.id, jobId: jobId || null, lines, source: "manual", notes }); setCart({}); onDone(); }}>
          Submit PO · {money(total)}
        </button>
      </div>
    </div>
  );
}

function vendorPoPdf(order, vendor, company, job) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.setFillColor(19, 29, 55);
  doc.rect(0, 0, 612, 70, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(company.name, 40, 42);
  doc.setFontSize(12);
  doc.text(`PURCHASE ORDER ${order.number}`, 572, 42, { align: "right" });
  doc.setTextColor(19, 29, 55);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text([`To: ${vendor?.name || ""}`, vendor?.email || "", vendor?.phone || ""], 40, 100);
  doc.text([`Date: ${new Date().toLocaleDateString()}`, job ? `Job: ${job.number} — ${job.title}` : "", company.phone || ""], 340, 100);
  let y = 160;
  doc.setFont("helvetica", "bold");
  doc.text("Item", 40, y);
  doc.text("Qty", 380, y, { align: "right" });
  doc.text("Unit", 470, y, { align: "right" });
  doc.text("Line", 572, y, { align: "right" });
  doc.setFont("helvetica", "normal");
  order.lines.forEach((l) => {
    y += 20;
    doc.text(String(l.product || ""), 40, y);
    doc.text(`${l.qty} ${l.kitSize || ""}`, 380, y, { align: "right" });
    doc.text(money2(l.unitCost), 470, y, { align: "right" });
    doc.text(money2(l.lineCost), 572, y, { align: "right" });
  });
  y += 30;
  doc.setFont("helvetica", "bold");
  doc.text(`Total ${money2(order.total)}`, 572, y, { align: "right" });
  if (order.notes) {
    doc.setFont("helvetica", "normal");
    doc.text(`Notes: ${order.notes}`, 40, y + 30);
  }
  doc.setFontSize(8);
  doc.setTextColor(107, 114, 128);
  doc.text("Powered by ECOS", 572, 770, { align: "right" });
  doc.save(`${order.number}.pdf`);
}

function VendorPos({ db, company, user }) {
  const vendors = db.vendors.filter((v) => v.companyId === company.id);
  const orders = db.orders.filter((o) => o.companyId === company.id && o.kind === "vendor");
  const [draft, setDraft] = useState(null);
  const [vendorEdit, setVendorEdit] = useState(null);
  const blank = () => ({ vendorId: vendors[0]?.id || "", jobId: "", notes: "", lines: [{ product: "", kitSize: "ea", qty: 1, unitCost: 0 }] });
  const lineCost = (l) => round2((Number(l.qty) || 0) * (Number(l.unitCost) || 0));

  const save = (status) => {
    const lines = draft.lines.filter((l) => l.product).map((l) => ({ ...l, sku: null, lineCost: lineCost(l) }));
    const id = saveVendorOrder({ companyId: company.id, vendorId: draft.vendorId, jobId: draft.jobId || null, lines, notes: draft.notes, status });
    return { id, lines };
  };

  return (
    <div className="stack">
      <div className="card">
        <div className="card-head">
          <div><h3>Other-vendor POs</h3><p>Tools, PPE, rentals — anything not from FGP. Email or PDF, optionally linked to a job. Not counted for FGP revenue share.</p></div>
          <div className="row">
            <button className="btn sm ghost" type="button" onClick={() => setVendorEdit({ name: "", email: "", phone: "" })}>Add vendor</button>
            <button className="btn sm" type="button" disabled={!vendors.length} onClick={() => setDraft(blank())}>New vendor PO</button>
          </div>
        </div>
        {orders.length ? (
          <table className="tbl">
            <thead><tr><th>PO</th><th>Vendor</th><th>Job</th><th className="num">Total</th><th>Status</th><th /></tr></thead>
            <tbody>
              {orders.map((o) => {
                const v = byId(db.vendors, o.vendorId);
                const job = byId(db.jobs, o.jobId);
                return (
                  <tr key={o.id}>
                    <td className="strong">{o.number}</td>
                    <td>{v?.name}<div className="tiny muted">{v?.email}</div></td>
                    <td className="small">{job?.number || "—"}</td>
                    <td className="num">{money2(o.total)}</td>
                    <td><Status value={o.status} /></td>
                    <td className="right nowrap">
                      <button className="btn link" type="button" onClick={() => vendorPoPdf(o, v, company, job)}>PDF</button>
                      <a className="btn link" href={`mailto:${v?.email}?subject=${encodeURIComponent(`PO ${o.number} from ${company.name}`)}&body=${encodeURIComponent(o.lines.map((l) => `${l.qty} × ${l.product} @ ${money2(l.unitCost)}`).join("\n") + `\n\nTotal ${money2(o.total)}`)}`} onClick={() => o.status !== "sent" && markVendorOrderSent(o.id)}>Email</a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>No vendor POs yet.</Empty>}
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Vendors</h3>
        {vendors.map((v) => <div key={v.id} className="list-item"><div style={{ flex: 1 }}><strong>{v.name}</strong><div className="small muted">{v.email} · {v.phone}</div></div><button className="btn link" type="button" onClick={() => setVendorEdit(v)}>Edit</button></div>)}
      </div>

      {draft && (
        <Modal title="New vendor PO" wide onClose={() => setDraft(null)} footer={
          <>
            <button className="btn ghost" type="button" onClick={() => { save("draft"); setDraft(null); }}>Save draft</button>
            <button className="btn" type="button" onClick={() => { const { id, lines } = save("sent"); const o = { number: db.orders.find((x) => x.id === id)?.number || "PO", lines, total: lines.reduce((s, l) => s + l.lineCost, 0), notes: draft.notes }; vendorPoPdf(o, byId(db.vendors, draft.vendorId), company, byId(db.jobs, draft.jobId)); setDraft(null); }}>Save + download PDF</button>
          </>
        }>
          <div className="form-grid">
            <Field label="Vendor"><select value={draft.vendorId} onChange={(e) => setDraft({ ...draft, vendorId: e.target.value })}>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <Field label="Job (optional)"><select value={draft.jobId} onChange={(e) => setDraft({ ...draft, jobId: e.target.value })}><option value="">No job</option>{db.jobs.filter((j) => j.companyId === company.id).map((j) => <option key={j.id} value={j.id}>{j.number} — {j.title}</option>)}</select></Field>
            <Field label="Notes"><input type="text" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field>
          </div>
          <table className="tbl" style={{ marginTop: 12 }}>
            <thead><tr><th>Item</th><th style={{ width: 90 }}>Unit</th><th className="num" style={{ width: 80 }}>Qty</th><th className="num" style={{ width: 110 }}>Unit cost</th><th className="num">Line</th><th /></tr></thead>
            <tbody>
              {draft.lines.map((l, i) => {
                const upd = (patch) => setDraft({ ...draft, lines: draft.lines.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
                return (
                  <tr key={i}>
                    <td><input className="cell" type="text" value={l.product} onChange={(e) => upd({ product: e.target.value })} /></td>
                    <td><input className="cell" type="text" value={l.kitSize} onChange={(e) => upd({ kitSize: e.target.value })} /></td>
                    <td><NumberInput className="cell num" value={l.qty} onChange={(v) => upd({ qty: v })} /></td>
                    <td><NumberInput className="cell num" value={l.unitCost} onChange={(v) => upd({ unitCost: v })} /></td>
                    <td className="num">{money2(lineCost(l))}</td>
                    <td><button className="btn link" type="button" onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, k) => k !== i) })}>×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button className="btn sm link" type="button" onClick={() => setDraft({ ...draft, lines: [...draft.lines, { product: "", kitSize: "ea", qty: 1, unitCost: 0 }] })}>+ Line</button>
          <div className="right strong">Total {money2(draft.lines.reduce((s, l) => s + lineCost(l), 0))}</div>
          <div className="tiny muted">Created by {user.name}.</div>
        </Modal>
      )}
      {vendorEdit && (
        <Modal title={vendorEdit.id ? "Edit vendor" : "Add vendor"} onClose={() => setVendorEdit(null)} footer={<button className="btn" type="button" disabled={!vendorEdit.name} onClick={() => { saveVendor(company.id, vendorEdit); setVendorEdit(null); }}>Save</button>}>
          <div className="form-grid">
            {["name", "email", "phone"].map((k) => <Field key={k} label={k}><input type="text" value={vendorEdit[k] || ""} onChange={(e) => setVendorEdit({ ...vendorEdit, [k]: e.target.value })} /></Field>)}
          </div>
        </Modal>
      )}
    </div>
  );
}
