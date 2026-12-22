import { useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { hasFeature, seesMargin } from "../../config/access.js";
import { goNoGo } from "../../lib/quoteEngine.js";
import { customerName, settingsOf, userName } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Empty, PageHead, Status, Tabs, fmtDate, money, pct } from "../../ui/kit.jsx";

const SIG_DOT = { green: "#1f9d55", yellow: "#f7c957", red: "#e13232" };

export function QuotesList({ db, user, company }) {
  const [tab, setTab] = useState("open");
  const settings = settingsOf(company);
  const owner = seesMargin(user.role);
  const mine = db.quotes.filter((q) => q.companyId === company.id && (owner || q.salespersonId === user.id));
  const filtered = mine.filter((q) =>
    tab === "open" ? ["draft", "pending_approval", "approved", "sent"].includes(q.status) : tab === "approval" ? q.status === "pending_approval" : tab === "won" ? q.status === "accepted" : tab === "lost" ? q.status === "declined" : true
  );
  const canManual = hasFeature(company.membership, "manualQuote");

  return (
    <div className="v1-page">
      <PageHead title="Quotes" sub={owner ? "Every quote in the shop, with profit after overhead." : "Your quotes. Green = go, yellow = caution, red needs the owner."}>
        {canManual && <button className="btn ghost" type="button" onClick={() => go("/c/quotes/new?path=manual")}>Manual quote</button>}
        <button className="btn" type="button" onClick={() => go("/c/quotes/new")}>New questionnaire quote</button>
      </PageHead>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "open", label: `Open (${mine.filter((q) => ["draft", "pending_approval", "approved", "sent"].includes(q.status)).length})` },
          { id: "approval", label: `Needs owner OK (${mine.filter((q) => q.status === "pending_approval").length})` },
          { id: "won", label: "Accepted" },
          { id: "lost", label: "Declined" },
          { id: "all", label: "All" },
        ]}
      />
      <div className="card">
        {filtered.length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Quote</th>
                  <th>Customer</th>
                  <th>System</th>
                  <th className="num">ft²</th>
                  <th className="num">Price</th>
                  <th>Signal</th>
                  {owner && <th className="num">Profit %</th>}
                  <th>Sales</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((q) => {
                  const t = q.totalsSnapshot || {};
                  const sig = goNoGo(t.profitPct || 0, settings).signal;
                  return (
                    <tr key={q.id} className="click" onClick={() => go(`/c/quotes/${q.id}`)}>
                      <td className="strong">{q.number}<div className="tiny muted">{q.path === "manual" ? "Manual" : "Questionnaire"}</div></td>
                      <td>{customerName(db, q.customerId)}<div className="tiny muted">{q.title}</div></td>
                      <td className="small">{SYSTEMS[q.systemKey]?.label || "—"}</td>
                      <td className="num">{Number(q.sf || 0).toLocaleString()}</td>
                      <td className="num strong">{money(t.total)}</td>
                      <td><span className="dot" style={{ background: SIG_DOT[sig] }} /> <span className="small">{sig === "green" ? "Go" : sig === "yellow" ? "Caution" : "No-go"}</span></td>
                      {owner && <td className="num">{pct(t.profitPct)}</td>}
                      <td className="small">{userName(db, q.salespersonId)}</td>
                      <td><Status value={q.status} /></td>
                      <td className="small muted">{fmtDate(q.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No quotes here yet.</Empty>
        )}
      </div>
    </div>
  );
}
