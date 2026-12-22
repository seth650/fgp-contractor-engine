import { useMemo, useState } from "react";
import { SYSTEMS } from "../../../systems.js";
import { hasFeature, seesMargin } from "../../config/access.js";
import {
  SYSTEM_KEYS,
  computeQuestionnaire,
  customerLines,
  goNoGo,
  laborPriceToHitTarget,
  manualOverheadEstimate,
  newLine,
  quoteTotals,
  systemMaterials,
} from "../../lib/quoteEngine.js";
import { round2 } from "../../lib/pricing.js";
import { acceptQuote, decideApproval, declineQuote, requestApproval, saveCustomer, saveQuote, sendQuote } from "../../store/actions.js";
import { byId, crewCandidates, priceCtxFor, settingsOf } from "../../store/selectors.js";
import { go } from "../../router.js";
import { Field, GoNoGo, Modal, NumberInput, Status, money, money2, pct, fmtDate } from "../../ui/kit.jsx";
import { downloadQuoteJpg, downloadQuotePdf, quotePdfUrl } from "../../lib/customerQuote.js";

const OUTDOOR = new Set(["FLK-OD-RES"]);
const STEP_LABELS = ["Job", "Crew", "Conditions", "Travel & extras", "Target"];
const GROUPS = [
  ["existingFloor", "Existing floor"],
  ["condition", "Condition"],
  ["access", "Access"],
  ["layout", "Layout"],
];

function blankQuote(company, user, query, db) {
  const s = settingsOf(company);
  const lead = query.get("lead") ? byId(db.leads, query.get("lead")) : null;
  const crew = crewCandidates(db, company.id).filter((u) => u.role === "tech").slice(0, 2).map((u) => u.id);
  return {
    id: null,
    companyId: company.id,
    path: query.get("path") === "manual" ? "manual" : "questionnaire",
    status: "draft",
    customerId: query.get("customer") || null,
    salespersonId: user.id,
    title: lead?.project?.split(",")[0] || "",
    systemKey: "FLK-OD-RES",
    sf: lead?.sf || 500,
    input: {
      location: "exterior",
      crewIds: crew,
      answers: { existingFloor: "bare", condition: "normal", access: "normal", layout: "normal", equipment: "walkbehind" },
      miles: 15,
      extras: 0,
      commissionPct: user.role === "sales" ? user.commissionPct ?? s.defaultCommissionPct : s.defaultCommissionPct,
      contingencyPct: s.defaultContingencyPct,
      targetPct: s.targetProfitPct,
      includeMvbPrimer: true,
    },
    calc: null,
    lines: [],
    discount: { type: "pct", value: 0 },
    taxRatePct: s.taxRatePct,
    scope: "",
    notes: "",
    manual: { includeOverhead: true, overheadEstimate: 0 },
    commissionPct: s.defaultCommissionPct,
    contingencyPct: s.defaultContingencyPct,
    leadId: lead?.id || null,
    basePriceOverride: null,
    _newCustomer: lead ? { name: lead.name, phone: lead.phone, email: lead.email, address: lead.place || "", zip: lead.zip } : null,
  };
}

export default function QuoteEditor({ db, user, company, id, query }) {
  const settings = settingsOf(company);
  const priceCtx = priceCtxFor(db, company);
  const existing = id && id !== "new" ? byId(db.quotes, id) : null;
  const [q, setQ] = useState(() => (existing ? structuredClone(existing) : blankQuote(company, user, query, db)));
  const [step, setStep] = useState(0);
  const [preview, setPreview] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const [savedFlash, setSavedFlash] = useState("");
  const owner = seesMargin(user.role);
  const canManual = hasFeature(company.membership, "manualQuote");
  const locked = existing && ["sent", "accepted", "declined"].includes(existing.status);
  const crewPool = crewCandidates(db, company.id);

  const set = (patch) => setQ((prev) => ({ ...prev, ...patch }));
  const setInput = (patch) => setQ((prev) => ({ ...prev, input: { ...prev.input, ...patch } }));
  const setAnswer = (k, v) => setQ((prev) => ({ ...prev, input: { ...prev.input, answers: { ...prev.input.answers, [k]: v } } }));

  const calc = useMemo(() => {
    if (q.path !== "questionnaire" || !q.input) return null;
    const crew = (q.input.crewIds || []).map((cid) => byId(db.users, cid)).filter(Boolean).map((u) => ({ userId: u.id, name: u.name, rate: u.payRate || 0 }));
    return computeQuestionnaire({ ...q.input, systemKey: q.systemKey, sf: q.sf, crew }, settings, priceCtx);
  }, [q.path, q.input, q.systemKey, q.sf, db.users, settings, priceCtx]);

  const quoteForTotals = useMemo(() => {
    const manualOh = q.path === "manual" ? manualOverheadEstimate({ systemKey: q.systemKey, sf: q.sf, crewSize: 2, settings }) : null;
    return { ...q, calc, manual: { ...q.manual, overheadEstimate: manualOh?.amount ?? 0 } };
  }, [q, calc, settings]);
  const totals = quoteTotals(quoteForTotals, settings);
  const signal = goNoGo(totals.profitPct, settings).signal;
  const approved = q.approval?.decision === "approved";
  const needsApproval = signal === "red" && !approved;

  const persist = (extra = {}) => {
    let customerId = q.customerId;
    if (!customerId && q._newCustomer?.name) customerId = saveCustomer(company.id, { ...q._newCustomer, source: q.leadId ? "lead" : "manual" });
    const { _newCustomer, ...rest } = { ...quoteForTotals, customerId, ...extra };
    void _newCustomer;
    const savedId = saveQuote(rest, settings);
    setQ((prev) => ({ ...prev, id: savedId, customerId, _newCustomer: null, ...extra }));
    if (!q.id) go(`/c/quotes/${savedId}`);
    setSavedFlash("Saved");
    setTimeout(() => setSavedFlash(""), 1500);
    return savedId;
  };

  const ready = (q.customerId || q._newCustomer?.name) && totals.revenue > 0;

  const doSend = () => {
    if (needsApproval && !owner) return;
    if (needsApproval && owner && !window.confirm("This quote is below your profit floor. Send anyway as owner?")) return;
    const qid = persist(needsApproval && owner ? { approval: { decision: "approved", decidedBy: user.id, decidedAt: new Date().toISOString(), reason: "Owner override at send" } } : {});
    sendQuote(qid);
    setQ((prev) => ({ ...prev, status: "sent" }));
  };

  const doAccept = () => {
    const qid = q.id || persist();
    const jobId = acceptQuote(qid);
    if (["owner", "dispatcher"].includes(user.role)) go(`/c/jobs/${jobId}`);
    else setQ((prev) => ({ ...prev, status: "accepted", jobId }));
  };

  const loadManualFromSystem = () => {
    const m = systemMaterials({ systemKey: q.systemKey, sf: q.sf, priceCtx });
    const p = manualOverheadEstimate({ systemKey: q.systemKey, sf: q.sf, crewSize: 2, settings });
    const crewDay = round2(crewPool.filter((u) => u.role === "tech").slice(0, 2).reduce((s, u) => s + (u.payRate || 0), 0) * settings.hoursPerDay * (1 + settings.payrollBurdenPct / 100));
    const materials = m.lines.map((l) => newLine({ kind: "material", sku: l.sku, description: `${l.layer} — ${l.product}`, qty: l.qty, unit: l.kitSize, unitPrice: round2((l.msrpEa || l.unitCost) * 1.15), unitCost: l.unitCost, customerHidden: true }));
    const custom = q.lines.filter((l) => l.kind === "custom");
    const sum = (arr, f) => arr.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(f(l)) || 0), 0);
    const laborDay = laborPriceToHitTarget({
      linesPrice: sum(materials, (l) => l.unitPrice) + sum(custom, (l) => l.unitPrice),
      linesCost: sum(materials, (l) => l.unitCost) + sum(custom, (l) => l.unitCost ?? 0) + crewDay * p.days + sum(materials, (l) => l.unitCost) * (settings.ancillaryPct / 100),
      overhead: q.manual?.includeOverhead !== false ? p.amount : 0,
      days: p.days,
      settings,
      commissionPct: q.commissionPct,
      contingencyPct: q.contingencyPct,
    });
    set({
      lines: [
        ...materials,
        newLine({ kind: "labor", description: `${SYSTEMS[q.systemKey]?.label || "Install"} — ${p.days} crew day${p.days === 1 ? "" : "s"}`, qty: p.days, unit: "day", unitPrice: laborDay, unitCost: 0 }),
        newLine({ kind: "labor-cost", description: "Crew wages + burden (internal)", qty: p.days, unit: "day", unitPrice: 0, unitCost: crewDay, customerHidden: true }),
        newLine({ kind: "ancillary", description: `Ancillaries (${settings.ancillaryPct}% of materials, internal)`, qty: 1, unit: "lot", unitPrice: 0, unitCost: round2(sum(materials, (l) => l.unitCost) * (settings.ancillaryPct / 100)), customerHidden: true }),
        ...custom,
      ],
    });
  };

  const sys = SYSTEMS[q.systemKey];
  const customer = q.customerId ? byId(db.customers, q.customerId) : null;
  const custLines = customerLines({ ...q }, totals);

  const exportData = () => ({
    company: { name: company.name, phone: company.phone, email: company.email, logo: hasFeature(company.membership, "brandedEstimate") ? company.brand?.logo : null },
    customer: customer || q._newCustomer || {},
    number: q.number || "DRAFT",
    date: fmtDate(new Date().toISOString(), { month: "short", day: "numeric", year: "numeric" }),
    validDays: 30,
    title: q.title,
    systemLabel: sys?.label,
    sf: q.sf,
    days: q.path === "questionnaire" ? calc?.production.scheduledDays : manualOverheadEstimate({ systemKey: q.systemKey, sf: q.sf, settings }).days,
    scope: q.scope || defaultScope(q, sys),
    lines: custLines,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    certified: Boolean(company.certified),
  });

  return (
    <div className="v1-page">
      <div className="v1-page-head">
        <div>
          <div className="row">
            <a className="btn link" href="#/c/quotes" style={{ paddingLeft: 0 }}>← Quotes</a>
            {q.number && <span className="muted small">{q.number}</span>}
            <Status value={q.status} />
            {savedFlash && <span className="pill ok">{savedFlash}</span>}
          </div>
          <h1 style={{ marginTop: 6 }}>{q.title || (q.path === "manual" ? "Manual quote" : "Questionnaire quote")}</h1>
        </div>
        <div className="row">
          <div className="steps" style={{ margin: 0 }}>
            <button type="button" className={q.path === "questionnaire" ? "on" : ""} disabled={locked} onClick={() => set({ path: "questionnaire" })}>Questionnaire</button>
            <button type="button" className={q.path === "manual" ? "on" : ""} disabled={locked || !canManual} title={canManual ? "" : "Silver feature"} onClick={() => set({ path: "manual" })}>
              Manual {canManual ? "" : "· Silver"}
            </button>
          </div>
        </div>
      </div>

      {q.status === "pending_approval" && (
        <div className={`notice ${owner ? "warn" : ""}`} style={{ marginBottom: 16 }}>
          <div className="row between">
            <div>
              <strong>Owner approval requested</strong> by {byId(db.users, q.approval?.requestedBy)?.name || "salesperson"} — "{q.approval?.reason || "No note"}"
            </div>
            {owner && (
              <div className="row">
                <button className="btn sm ok" type="button" onClick={() => { decideApproval(q.id, user.id, true); setQ((p) => ({ ...p, status: "approved", approval: { ...p.approval, decision: "approved" } })); }}>Approve</button>
                <button className="btn sm ghost" type="button" onClick={() => { decideApproval(q.id, user.id, false); setQ((p) => ({ ...p, status: "draft", approval: { ...p.approval, decision: "rejected" } })); }}>Send back</button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="split">
        <div className="stack">
          <CustomerCard db={db} company={company} q={q} set={set} locked={locked} />

          {q.path === "questionnaire" ? (
            <div className="card">
              <div className="steps">
                {STEP_LABELS.map((l, i) => (
                  <button key={l} type="button" className={i === step ? "on" : i < step ? "done" : ""} onClick={() => setStep(i)}>
                    {i + 1}. {l}
                  </button>
                ))}
              </div>
              <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
                {step === 0 && (
                  <div className="stack">
                    <div className="choices" style={{ gridTemplateColumns: "repeat(2, minmax(0,1fr))" }}>
                      {[["exterior", "Outdoor", "Garage · patio · drive"], ["interior", "Indoor", "Basement · shop · commercial"]].map(([v, t, s]) => (
                        <button key={v} type="button" className={`choice ${q.input.location === v ? "on" : ""}`} onClick={() => { setInput({ location: v }); set({ systemKey: v === "exterior" ? "FLK-OD-RES" : q.systemKey === "FLK-OD-RES" ? "FLK-ID-RES" : q.systemKey }); }}>
                          <div className="t">{t}</div>
                          <div className="s">{s}</div>
                        </button>
                      ))}
                    </div>
                    <div className="form-grid">
                      <Field label="Area (ft²)"><NumberInput value={q.sf} min={0} onChange={(v) => set({ sf: v })} /></Field>
                      <Field label="Job name"><input type="text" value={q.title} onChange={(e) => set({ title: e.target.value })} placeholder="2-car garage" /></Field>
                    </div>
                    <div>
                      <div className="small strong" style={{ marginBottom: 6 }}>System</div>
                      <div className="choices">
                        {SYSTEM_KEYS.map((k) => {
                          const off = q.input.location === "exterior" ? !OUTDOOR.has(k) : OUTDOOR.has(k);
                          return (
                            <button key={k} type="button" className={`choice ${q.systemKey === k ? "on" : ""} ${off ? "locked" : ""}`} disabled={off} onClick={() => set({ systemKey: k })}>
                              <div className="t">{SYSTEMS[k]?.label}</div>
                              <div className="s">{SYSTEMS[k]?.priceRange}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <ChoiceGroup label="Prep equipment" group="equipment" value={q.input.answers.equipment} settings={settings} onPick={(v) => setAnswer("equipment", v)} />
                  </div>
                )}
                {step === 1 && (
                  <div className="stack">
                    <div className="small muted">Who's on this job? Wages come from each person's pay rate{owner ? "" : " (hidden from salespeople)"}.</div>
                    <div className="choices">
                      {crewPool.map((u) => {
                        const on = q.input.crewIds.includes(u.id);
                        return (
                          <button key={u.id} type="button" className={`choice ${on ? "on" : ""}`} onClick={() => setInput({ crewIds: on ? q.input.crewIds.filter((x) => x !== u.id) : [...q.input.crewIds, u.id] })}>
                            <div className="t">{u.name}</div>
                            <div className="s">{u.role === "tech" ? "Tech" : "Lead"}{owner ? ` · $${u.payRate}/hr` : ""}</div>
                          </button>
                        );
                      })}
                    </div>
                    {calc && <div className="effect">Crew of {calc.costs.crewSize} → {calc.production.scheduledDays} scheduled day{calc.production.scheduledDays === 1 ? "" : "s"} ({calc.production.laborDays} labor days, rounded up).</div>}
                  </div>
                )}
                {step === 2 && (
                  <div className="stack">
                    {GROUPS.map(([g, label]) => (
                      <ChoiceGroup key={g} label={label} group={g} value={q.input.answers[g]} settings={settings} onPick={(v) => setAnswer(g, v)} />
                    ))}
                    {calc && <div className="effect">Combined production multiplier ×{calc.production.multiplier} → {calc.production.scheduledDays} day{calc.production.scheduledDays === 1 ? "" : "s"}.</div>}
                  </div>
                )}
                {step === 3 && (
                  <div className="form-grid">
                    <Field label="One-way miles" hint={`Round trip × days × $${settings.travelRatePerMile}/mi`}><NumberInput value={q.input.miles} min={0} onChange={(v) => setInput({ miles: v })} /></Field>
                    <Field label="Extras ($ cost)" hint="Dumpster, rental, permits…"><NumberInput value={q.input.extras} min={0} onChange={(v) => setInput({ extras: v })} /></Field>
                    <Field label="Commission %"><NumberInput value={q.input.commissionPct} min={0} onChange={(v) => setInput({ commissionPct: v })} /></Field>
                    <Field label="Contingency %"><NumberInput value={q.input.contingencyPct} min={0} onChange={(v) => setInput({ contingencyPct: v })} /></Field>
                    <label className="check" style={{ gridColumn: "1 / -1" }}>
                      <input type="checkbox" checked={q.input.includeMvbPrimer !== false} onChange={(e) => setInput({ includeMvbPrimer: e.target.checked })} />
                      List MVB as the primer (FGP policy — keep on unless FGP says otherwise)
                    </label>
                  </div>
                )}
                {step === 4 && (
                  <div className="stack">
                    <Field label={`Target profit after overhead — ${q.input.targetPct}%`} hint={`Shop floor ${settings.minProfitPct}% · default target ${settings.targetProfitPct}%`}>
                      <input type="range" min={0} max={45} step={1} value={q.input.targetPct} onChange={(e) => setInput({ targetPct: Number(e.target.value) })} />
                    </Field>
                    <div className="effect">Price = (direct cost + overhead) ÷ (1 − {q.input.targetPct}% target − {q.input.commissionPct || 0}% commission − {q.input.contingencyPct || 0}% contingency)</div>
                  </div>
                )}
              </fieldset>
              <div className="row between" style={{ marginTop: 16 }}>
                <button className="btn ghost sm" type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
                {step < 4 ? <button className="btn blue sm" type="button" onClick={() => setStep(step + 1)}>Next</button> : <span className="tiny muted">About 2 minutes, start to finish</span>}
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-head">
                <div>
                  <h3>Start from an FGP system</h3>
                  <p>Loads the system's materials at your price level, then adjust any quantity or price.</p>
                </div>
              </div>
              <div className="form-grid">
                <Field label="System">
                  <select value={q.systemKey} disabled={locked} onChange={(e) => set({ systemKey: e.target.value })}>
                    {SYSTEM_KEYS.map((k) => <option key={k} value={k}>{SYSTEMS[k]?.label}</option>)}
                  </select>
                </Field>
                <Field label="Area (ft²)"><NumberInput value={q.sf} disabled={locked} onChange={(v) => set({ sf: v })} /></Field>
                <Field label="Job name"><input type="text" value={q.title} disabled={locked} onChange={(e) => set({ title: e.target.value })} /></Field>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <button className="btn blue sm" type="button" disabled={locked} onClick={loadManualFromSystem}>{q.lines.some((l) => l.kind === "material") ? "Reload system lines" : "Load system lines"}</button>
                {owner && (
                  <label className="check small">
                    <input type="checkbox" checked={q.manual?.includeOverhead !== false} onChange={(e) => set({ manual: { ...q.manual, includeOverhead: e.target.checked } })} />
                    Include overhead estimate ({money(totals.overhead)})
                  </label>
                )}
              </div>
            </div>
          )}

          <LinesCard q={q} set={set} owner={owner} locked={locked} />

          <div className="card">
            <div className="form-grid">
              <Field label="Discount">
                <div className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
                  <select value={q.discount.type} disabled={locked} style={{ width: 80 }} onChange={(e) => set({ discount: { ...q.discount, type: e.target.value } })}>
                    <option value="pct">%</option>
                    <option value="amt">$</option>
                  </select>
                  <NumberInput value={q.discount.value} min={0} disabled={locked} onChange={(v) => set({ discount: { ...q.discount, value: v } })} />
                </div>
              </Field>
              <Field label="Tax %"><NumberInput value={q.taxRatePct} min={0} disabled={locked} onChange={(v) => set({ taxRatePct: v })} /></Field>
              {q.path === "questionnaire" && calc?.pricing.valid && (
                <Field label="Adjust price" hint={`Calculated ${money(calc.pricing.price)}`}>
                  <input type="range" disabled={locked} min={Math.round(calc.pricing.price * 0.6)} max={Math.round(calc.pricing.price * 1.4)} step={10} value={q.basePriceOverride ?? calc.pricing.price} onChange={(e) => set({ basePriceOverride: Number(e.target.value) })} />
                </Field>
              )}
            </div>
            <Field label="Scope shown to customer" style={{ marginTop: 12 }}>
              <textarea value={q.scope} disabled={locked} onChange={(e) => set({ scope: e.target.value })} placeholder={defaultScope(q, sys)} />
            </Field>
          </div>
        </div>

        <div className="stack" style={{ position: "sticky", top: 80 }}>
          <ResultsCard q={q} calc={calc} totals={totals} settings={settings} owner={owner} priceCtx={priceCtx} />
          <div className="card">
            {needsApproval && !owner && q.status !== "pending_approval" && (
              <div className="stack" style={{ marginBottom: 12 }}>
                <div className="notice bad">Red quotes can't be sent without owner approval.</div>
                <Field label="Note to owner"><input type="text" value={approvalNote} onChange={(e) => setApprovalNote(e.target.value)} placeholder="Why this price?" /></Field>
                <button className="btn block" type="button" disabled={!ready} onClick={() => { const qid = persist(); requestApproval(qid, user.id, approvalNote); setQ((p) => ({ ...p, status: "pending_approval", approval: { requestedBy: user.id, reason: approvalNote } })); }}>Request owner approval</button>
              </div>
            )}
            <div className="grid g2" style={{ gap: 8 }}>
              <button className="btn ghost" type="button" disabled={locked} onClick={() => persist()}>Save draft</button>
              <button className="btn ghost" type="button" disabled={!ready} onClick={() => setPreview(true)}>Customer view</button>
              <button className="btn" type="button" disabled={!ready || locked || (needsApproval && !owner)} onClick={doSend}>Send quote</button>
              <button className="btn ok" type="button" disabled={!ready || q.status === "accepted" || q.status === "declined" || (needsApproval && !owner)} onClick={doAccept}>Mark accepted</button>
            </div>
            {q.status === "sent" && (
              <button className="btn link block" type="button" style={{ marginTop: 8 }} onClick={() => { declineQuote(q.id); setQ((p) => ({ ...p, status: "declined" })); }}>Customer declined</button>
            )}
            {q.jobId && (
              <a className="btn link block" href={`#/c/jobs/${q.jobId}`} style={{ marginTop: 8 }}>Open job →</a>
            )}
            <div className="tiny muted" style={{ marginTop: 10 }}>Send queues a GHL text + email (stub). Accepting creates the job and the customer record.</div>
          </div>
        </div>
      </div>

      {preview && <CustomerPreview data={exportData()} canExport={hasFeature(company.membership, "brandedEstimate")} onClose={() => setPreview(false)} />}
    </div>
  );
}

function defaultScope(q, sys) {
  if (!sys) return "";
  return `Prepare and install the Floorguard ${sys.label} system over approximately ${Number(q.sf || 0).toLocaleString()} ft². Includes surface prep, MVB primer, all coats per Floorguard spec, and final walkthrough.`;
}

function ChoiceGroup({ label, group, value, settings, onPick }) {
  const opts = settings.multipliers[group] || {};
  const pick = opts[value];
  return (
    <div>
      <div className="small strong" style={{ marginBottom: 6 }}>{label}</div>
      <div className="choices">
        {Object.entries(opts).map(([k, o]) => (
          <button key={k} type="button" className={`choice ${value === k ? "on" : ""}`} onClick={() => onPick(k)}>
            <div className="t">{o.label}</div>
            <div className="s">×{o.mult}</div>
          </button>
        ))}
      </div>
      {pick && <div className={`effect ${pick.mult > 1 ? "warn" : ""}`}>{pick.effect}</div>}
    </div>
  );
}

function CustomerCard({ db, company, q, set, locked }) {
  const customers = db.customers.filter((c) => c.companyId === company.id);
  const nc = q._newCustomer;
  return (
    <div className="card">
      <div className="card-head">
        <h3>Customer</h3>
        {!locked && !nc && <button className="btn link" type="button" onClick={() => set({ customerId: null, _newCustomer: { name: "", phone: "", email: "", address: "" } })}>+ New customer</button>}
      </div>
      {nc ? (
        <div className="form-grid">
          <Field label="Name"><input type="text" value={nc.name} onChange={(e) => set({ _newCustomer: { ...nc, name: e.target.value } })} /></Field>
          <Field label="Phone"><input type="tel" value={nc.phone} onChange={(e) => set({ _newCustomer: { ...nc, phone: e.target.value } })} /></Field>
          <Field label="Email"><input type="email" value={nc.email} onChange={(e) => set({ _newCustomer: { ...nc, email: e.target.value } })} /></Field>
          <Field label="Address"><input type="text" value={nc.address} onChange={(e) => set({ _newCustomer: { ...nc, address: e.target.value } })} /></Field>
        </div>
      ) : (
        <select value={q.customerId || ""} disabled={locked} onChange={(e) => set({ customerId: e.target.value || null })}>
          <option value="">Choose a customer…</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.address}</option>)}
        </select>
      )}
    </div>
  );
}

function LinesCard({ q, set, owner, locked }) {
  const lines = q.lines;
  const update = (id, patch) => set({ lines: lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const remove = (id) => set({ lines: lines.filter((l) => l.id !== id) });
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>{q.path === "manual" ? "Line items" : "Custom line items"}</h3>
          <p>Subs, stairs, cove base, add-ons. Unit cost is optional — leave blank if unknown.</p>
        </div>
        {!locked && <button className="btn sm blue" type="button" onClick={() => set({ lines: [...lines, newLine()] })}>Add line</button>}
      </div>
      {lines.length ? (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Description</th>
                <th className="num" style={{ width: 80 }}>Qty</th>
                <th style={{ width: 80 }}>Unit</th>
                <th className="num" style={{ width: 100 }}>Price</th>
                {owner && <th className="num" style={{ width: 100 }}>Unit cost</th>}
                <th style={{ width: 70 }} title="Hidden on the customer quote">Hide</th>
                <th style={{ width: 30 }} />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td><input className="cell" type="text" disabled={locked} value={l.description} onChange={(e) => update(l.id, { description: e.target.value })} /></td>
                  <td><NumberInput className="cell num" disabled={locked} value={l.qty} onChange={(v) => update(l.id, { qty: v })} /></td>
                  <td><input className="cell" type="text" disabled={locked} value={l.unit} onChange={(e) => update(l.id, { unit: e.target.value })} /></td>
                  <td><NumberInput className="cell num" disabled={locked} value={l.unitPrice} onChange={(v) => update(l.id, { unitPrice: v })} /></td>
                  {owner && <td><input className="cell num" type="number" disabled={locked} value={l.unitCost ?? ""} placeholder="—" onChange={(e) => update(l.id, { unitCost: e.target.value === "" ? null : Number(e.target.value) })} /></td>}
                  <td style={{ textAlign: "center" }}><input type="checkbox" disabled={locked} checked={Boolean(l.customerHidden)} onChange={(e) => update(l.id, { customerHidden: e.target.checked })} /></td>
                  <td>{!locked && <button className="btn link" type="button" onClick={() => remove(l.id)}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty" style={{ padding: 12 }}>No custom lines.</div>
      )}
      {q.path === "manual" && <div className="tiny muted" style={{ marginTop: 8 }}>Hidden lines still count toward price — use them to roll materials into the install price on the customer view.</div>}
    </div>
  );
}

function ResultsCard({ q, calc, totals, settings, owner, priceCtx }) {
  const c = calc?.costs;
  return (
    <div className="card">
      {owner ? (
        <>
          <div className="small muted">Profit after overhead</div>
          <div className="money-lead" style={{ color: totals.profitAfterOverhead >= 0 ? "var(--fg-blue-darkest)" : "var(--bad)" }}>
            {money(totals.profitAfterOverhead)} <span style={{ fontSize: 18 }}>· {pct(totals.profitPct)}</span>
          </div>
          <div className="small" style={{ marginTop: 4 }}>
            Gross margin before overhead <strong>{pct(totals.grossMarginPct)}</strong>
          </div>
          {c?.overheadIsPlaceholder && <div className="notice warn small" style={{ marginTop: 10 }}>Overhead is a placeholder ({money2(c.overheadPerHour)}/labor hr). Set real overhead in Settings.</div>}
          <div style={{ marginTop: 12 }}><GoNoGo profitPct={totals.profitPct} settings={settings} showNumbers /></div>
          <div className="hr" />
          <div className="kv">
            <span className="strong">Customer price</span><span className="strong">{money(totals.total)}</span>
            {totals.discount > 0 && (<><span className="muted">Discount</span><span className="muted">−{money(totals.discount)}</span></>)}
            {q.path === "questionnaire" && c && (
              <>
                <span>Scheduled days</span><span>{calc.production.scheduledDays}</span>
                <span>Materials ({priceCtx.level.label})</span><span>{money(c.materials)}</span>
                <span>Ancillaries ({settings.ancillaryPct}%)</span><span>{money(c.ancillaries)}</span>
                <span>Wages ({c.laborHours} hrs)</span><span>{money(c.wages)}</span>
                <span>Payroll burden ({settings.payrollBurdenPct}%)</span><span>{money(c.burden)}</span>
                <span>Travel</span><span>{money(c.travel)}</span>
                <span>Extras</span><span>{money(c.extras)}</span>
              </>
            )}
            {totals.lines.some((l) => l.hasCost) && (<><span>Line-item costs</span><span>{money(totals.lines.reduce((s, l) => s + l.cost, 0))}</span></>)}
            <span>Overhead</span><span>{money(totals.overhead)}</span>
            <span>Commission + contingency</span><span>{money(totals.commission + totals.contingency)}</span>
            <span className="tot">Profit after overhead</span><span className="tot">{money(totals.profitAfterOverhead)}</span>
          </div>
          {q.path === "questionnaire" && calc?.materials.mvbAdded && <div className="tiny muted" style={{ marginTop: 8 }}>HyperPrime MVB primer added per FGP policy.</div>}
        </>
      ) : (
        <>
          <div className="small muted">Customer price</div>
          <div className="money-lead">{money(totals.total)}</div>
          {q.path === "questionnaire" && calc && <div className="small" style={{ marginTop: 4 }}>{calc.production.scheduledDays} scheduled day{calc.production.scheduledDays === 1 ? "" : "s"} · {Number(q.sf).toLocaleString()} ft²</div>}
          <div style={{ marginTop: 12 }}><GoNoGo profitPct={totals.profitPct} settings={settings} /></div>
          <div className="kv" style={{ marginTop: 12 }}>
            <span>Your commission ({totals.commissionPct}%)</span><span>{money(totals.commission)}</span>
          </div>
          <div className="tiny muted" style={{ marginTop: 8 }}>Costs, overhead, and margin are visible to the owner only.</div>
        </>
      )}
    </div>
  );
}

function CustomerPreview({ data, canExport, onClose }) {
  const [busy, setBusy] = useState("");
  const [pdfUrl, setPdfUrl] = useState(null);
  const run = async (kind) => {
    setBusy(kind);
    try {
      if (kind === "pdf") await downloadQuotePdf(data);
      if (kind === "jpg") await downloadQuoteJpg(data);
      if (kind === "view") setPdfUrl(await quotePdfUrl(data));
    } finally {
      setBusy("");
    }
  };
  return (
    <Modal
      title="Customer view"
      wide
      onClose={onClose}
      footer={
        <>
          <span className="small muted spacer">{canExport ? "Branded with your logo (Silver)." : "Bronze exports use the Floorguard layout without your logo."}</span>
          <button className="btn ghost" type="button" disabled={!!busy} onClick={() => run("view")}>{busy === "view" ? "Rendering…" : "Preview PDF"}</button>
          <button className="btn ghost" type="button" disabled={!!busy} onClick={() => run("jpg")}>Download JPG</button>
          <button className="btn" type="button" disabled={!!busy} onClick={() => run("pdf")}>Download PDF</button>
        </>
      }
    >
      {pdfUrl ? (
        <iframe title="Quote PDF" src={pdfUrl} style={{ width: "100%", height: "70vh", border: "1px solid var(--line)", borderRadius: 8 }} />
      ) : (
        <div className="cust-quote">
          <div className="cust-quote-head">
            <div>
              <div className="strong" style={{ fontSize: 18 }}>{data.company.name}</div>
              <div className="tiny" style={{ opacity: 0.7 }}>{data.company.phone} · {data.company.email}</div>
            </div>
            <div className="right">
              <div className="strong">ESTIMATE {data.number}</div>
              <div className="tiny" style={{ opacity: 0.7 }}>{data.date} · valid {data.validDays} days</div>
            </div>
          </div>
          <div className="cust-quote-body">
            <div className="grid g3" style={{ marginBottom: 16 }}>
              <div className="kpi"><div className="lbl">System</div><div className="strong">{data.systemLabel}</div></div>
              <div className="kpi"><div className="lbl">Area</div><div className="strong">{Number(data.sf).toLocaleString()} ft²</div></div>
              <div className="kpi"><div className="lbl">Scheduled</div><div className="strong">{data.days} day{data.days === 1 ? "" : "s"}</div></div>
            </div>
            <div className="small" style={{ marginBottom: 12 }}><strong>For {data.customer.name}</strong> · {data.customer.address}</div>
            <p className="small">{data.scope}</p>
            <table className="tbl">
              <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Amount</th></tr></thead>
              <tbody>{data.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="num">{l.qty} {l.unit}</td><td className="num">{money(l.amount)}</td></tr>)}</tbody>
              <tfoot>
                {data.discount > 0 && <tr><td colSpan={2} className="num">Discount</td><td className="num">−{money(data.discount)}</td></tr>}
                {data.tax > 0 && <tr><td colSpan={2} className="num">Tax</td><td className="num">{money(data.tax)}</td></tr>}
                <tr><td colSpan={2} className="num">Total</td><td className="num">{money(data.total)}</td></tr>
              </tfoot>
            </table>
          </div>
          <div className="cust-quote-foot">
            <img src="/brand/fgp-logo-red.png" alt="Floorguard" style={{ height: 22 }} />
            {data.certified && <img src="/brand/fgp-certified-badge.png" alt="Floorguard Certified Installer" style={{ height: 52 }} />}
            <span className="row" style={{ gap: 6 }}>POWERED BY <img src="/brand/ecos/ecos-wordmark-light.svg" alt="ECOS" style={{ height: 14 }} /></span>
          </div>
        </div>
      )}
      <div className="tiny muted" style={{ marginTop: 10 }}>The customer never sees cost, overhead, or margin. Hidden lines roll into the totals.</div>
    </Modal>
  );
}
