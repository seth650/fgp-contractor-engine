import { useState } from "react";
import { saveCustomer, setLeadStatus } from "../../store/actions.js";
import { go } from "../../router.js";
import { Empty, Field, Modal, PageHead, Status, Tabs, fmtDate, money } from "../../ui/kit.jsx";
import { seesPrices } from "../../config/access.js";

export function CustomersPage({ db, user, company }) {
  const [edit, setEdit] = useState(null);
  const [q, setQ] = useState("");
  const list = db.customers.filter((c) => c.companyId === company.id && (!q || `${c.name} ${c.address} ${c.email}`.toLowerCase().includes(q.toLowerCase())));
  const showMoney = seesPrices(user.role);
  return (
    <div className="v1-page">
      <PageHead title="Customers" sub="Created when you quote; a job is created when the quote is accepted.">
        <input type="text" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        <button className="btn" type="button" onClick={() => setEdit({ name: "", phone: "", email: "", address: "", zip: "" })}>Add customer</button>
      </PageHead>
      <div className="card">
        {list.length ? (
          <table className="tbl">
            <thead><tr><th>Name</th><th>Contact</th><th>Address</th><th className="num">Quotes</th><th className="num">Jobs</th>{showMoney && <th className="num">Won revenue</th>}<th>Source</th><th /></tr></thead>
            <tbody>
              {list.map((c) => {
                const quotes = db.quotes.filter((x) => x.customerId === c.id);
                const jobs = db.jobs.filter((x) => x.customerId === c.id);
                return (
                  <tr key={c.id}>
                    <td className="strong">{c.name}</td>
                    <td className="small">{c.phone}<div className="muted">{c.email}</div></td>
                    <td className="small">{c.address}</td>
                    <td className="num">{quotes.length}</td>
                    <td className="num">{jobs.length}</td>
                    {showMoney && <td className="num">{money(jobs.reduce((s, j) => s + (j.revenue || 0), 0))}</td>}
                    <td><span className="pill gray">{c.source}</span></td>
                    <td className="right nowrap">
                      {["owner", "sales"].includes(user.role) && <button className="btn link" type="button" onClick={() => go(`/c/quotes/new?customer=${c.id}`)}>Quote</button>}
                      <button className="btn link" type="button" onClick={() => setEdit(c)}>Edit</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty>No customers yet.</Empty>
        )}
      </div>
      {edit && (
        <Modal
          title={edit.id ? "Edit customer" : "New customer"}
          onClose={() => setEdit(null)}
          footer={<button className="btn" type="button" disabled={!edit.name} onClick={() => { saveCustomer(company.id, edit); setEdit(null); }}>Save</button>}
        >
          <div className="form-grid">
            {["name", "phone", "email", "address", "zip"].map((k) => (
              <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
                <input type="text" value={edit[k] || ""} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
              </Field>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

const LEAD_FLOW = ["new", "contacted", "quoted", "won", "lost"];

export function LeadsPage({ db, user, company }) {
  const [tab, setTab] = useState("open");
  const all = db.leads.filter((l) => l.assignedCompanyId === company.id);
  const list = all.filter((l) => (tab === "open" ? ["new", "contacted", "quoted"].includes(l.status) : true));
  return (
    <div className="v1-page">
      <PageHead title="Leads" sub="Routed to you by Floorguard for your territory. FGP Corporate sees the status you set here." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "open", label: `Open (${all.filter((l) => ["new", "contacted", "quoted"].includes(l.status)).length})` }, { id: "all", label: "All" }]} />
      <div className="card">
        {list.length ? (
          <table className="tbl">
            <thead><tr><th>Lead</th><th>Project</th><th>Zip</th><th>Source</th><th>Received</th><th>Status</th><th /></tr></thead>
            <tbody>
              {list.map((l) => (
                <tr key={l.id}>
                  <td className="strong">{l.name}<div className="tiny muted">{l.phone} · {l.email}</div></td>
                  <td className="small">{l.project}{l.sf ? <div className="muted">{l.sf} ft²</div> : null}</td>
                  <td className="small">{l.zip}<div className="muted">{l.place}</div></td>
                  <td><span className="pill gray">{l.source === "ghl" ? "GHL" : "Floorguard.com"}</span></td>
                  <td className="small muted">{fmtDate(l.createdAt)}</td>
                  <td>
                    <select value={l.status} style={{ height: 30, width: 120 }} onChange={(e) => setLeadStatus(l.id, e.target.value, user.id)}>
                      {LEAD_FLOW.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="right nowrap">
                    {l.quoteId ? <a className="btn link" href={`#/c/quotes/${l.quoteId}`}>Open quote</a> : <button className="btn sm" type="button" onClick={() => go(`/c/quotes/new?lead=${l.id}`)}>Quote it</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No leads in this view.</Empty>
        )}
      </div>
      <div className="tiny muted" style={{ marginTop: 10 }}><Status value="new" /> leads arrive from the Floorguard.com form or GHL (stub). Routing uses the same zip territories as POs.</div>
    </div>
  );
}
