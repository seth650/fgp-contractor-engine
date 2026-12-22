import { useState } from "react";
import { hasFeature } from "../../config/access.js";
import { saveCustomSystem } from "../../store/actions.js";
import { go } from "../../router.js";
import { Field, Locked, Modal, PageHead, Status } from "../../ui/kit.jsx";

export default function SystemsPage({ db, user, company }) {
  const published = db.systemsLibrary.filter((s) => s.scope === "fgp" && s.status === "published");
  const custom = db.systemsLibrary.filter((s) => s.scope === "company" && s.companyId === company.id);
  const canCustom = hasFeature(company.membership, "customSystems");
  const [draft, setDraft] = useState(null);
  return (
    <div className="v1-page">
      <PageHead title="Systems library" sub="Floorguard-published systems (MVB always listed as primer) plus your own custom systems.">
        {canCustom && <button className="btn" type="button" onClick={() => setDraft({ label: "", code: "", primer: "HyperPrime MVB", layers: [{ layer: "Primer", product: "HyperPrime MVB", notes: "" }] })}>New custom system</button>}
      </PageHead>
      <div className="grid g2">
        {published.map((s) => (
          <div key={s.id} className="card">
            <div className="row between"><h3>{s.label}</h3><span className="pill">{s.code}</span></div>
            <div className="small muted" style={{ margin: "4px 0 10px" }}>Primer: <strong>{s.primer}</strong> · {s.priceRange}</div>
            <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>{s.layers.map((l, i) => <li key={i}>{l.layer} — {l.product}</li>)}</ol>
          </div>
        ))}
      </div>
      <h2 style={{ margin: "24px 0 12px" }}>Your custom systems</h2>
      {canCustom ? (
        <div className="grid g2">
          {custom.map((s) => (
            <div key={s.id} className="card">
              <div className="row between"><h3>{s.label}</h3><Status value={s.status} /></div>
              <ol className="small" style={{ paddingLeft: 18 }}>{s.layers.map((l, i) => <li key={i}>{l.layer} — {l.product}{l.notes ? ` (${l.notes})` : ""}</li>)}</ol>
            </div>
          ))}
          {!custom.length && <div className="muted">None yet.</div>}
        </div>
      ) : (
        <Locked tier="silver" feature="Custom systems" onUpgrade={() => go("/c/settings/membership")} />
      )}
      {draft && (
        <Modal title="New custom system" onClose={() => setDraft(null)} footer={<button className="btn" type="button" disabled={!draft.label} onClick={() => { saveCustomSystem(company.id, draft, user.id); setDraft(null); }}>Save</button>}>
          <div className="form-grid">
            <Field label="Name"><input type="text" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></Field>
            <Field label="Code"><input type="text" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} /></Field>
          </div>
          <div className="small strong" style={{ margin: "12px 0 6px" }}>Layers</div>
          {draft.layers.map((l, i) => (
            <div key={i} className="row" style={{ marginBottom: 6, flexWrap: "nowrap" }}>
              {["layer", "product", "notes"].map((k) => (
                <input key={k} className="cell" type="text" placeholder={k} value={l[k]} onChange={(e) => setDraft({ ...draft, layers: draft.layers.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} />
              ))}
            </div>
          ))}
          <button className="btn sm link" type="button" onClick={() => setDraft({ ...draft, layers: [...draft.layers, { layer: "", product: "", notes: "" }] })}>+ Layer</button>
          <div className="tiny muted">Custom systems stay private to your shop. MVB primer stays first by FGP policy.</div>
        </Modal>
      )}
    </div>
  );
}
