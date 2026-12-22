import { useEffect } from "react";
import { MEMBERSHIPS } from "../config/access.js";
import { goNoGo } from "../lib/quoteEngine.js";

export const money = (n, digits = 0) =>
  (Number(n) || 0).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
export const money2 = (n) => money(n, 2);
export const pct = (n, digits = 1) => `${(Number(n) || 0).toFixed(digits)}%`;
export const num = (n, digits = 0) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: digits });
export const fmtDate = (iso, opts = { month: "short", day: "numeric" }) => (iso ? new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-US", opts) : "—");
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
export const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

export function Avatar({ user, size = 30 }) {
  return (
    <span className="v1-avatar" style={{ background: user?.color || "#25396e", width: size, height: size, fontSize: size * 0.4 }}>
      {initials(user?.name)}
    </span>
  );
}

export function Field({ label, hint, children, style }) {
  return (
    <label className="field" style={style}>
      {label && <span>{label}</span>}
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function NumberInput({ value, onChange, step = "any", min, className = "", ...rest }) {
  return (
    <input
      type="number"
      className={className}
      value={value ?? ""}
      step={step}
      min={min}
      onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
      {...rest}
    />
  );
}

export function Kpi({ label, value, sub, tone = "" }) {
  return (
    <div className={`kpi ${tone}`}>
      <div className="lbl">{label}</div>
      <div className="val">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Bar({ pct: p, tone = "" }) {
  return (
    <div className={`bar ${tone}`}>
      <span style={{ width: `${Math.max(0, Math.min(100, p || 0))}%` }} />
    </div>
  );
}

const STATUS_TONE = {
  draft: "gray", pending_approval: "mid", approved: "ok", sent: "", accepted: "ok", declined: "bad",
  unscheduled: "mid", scheduled: "", en_route: "gold", in_progress: "bad", complete: "ok", cancelled: "gray",
  submitted: "mid", routing_review: "bad", staged: "", filled: "ok",
  new: "mid", contacted: "", quoted: "", won: "ok", lost: "gray",
  published: "ok", review: "mid", custom: "", rejected: "gray",
  active: "ok", pending: "mid", assigned: "ok",
};
const STATUS_LABEL = { pending_approval: "Needs owner OK", routing_review: "FGP routing", in_progress: "In progress", en_route: "En route" };

export function Status({ value }) {
  return <span className={`pill ${STATUS_TONE[value] ?? "gray"}`}>{STATUS_LABEL[value] || String(value || "—").replace(/_/g, " ")}</span>;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.id} className={value === t.id ? "on" : ""} onClick={() => onChange(t.id)} type="button">
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="v1-modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`v1-modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="v1-modal-head">
          <h2>{title}</h2>
          <button className="btn link" onClick={onClose} type="button">Close</button>
        </div>
        <div className="v1-modal-body">{children}</div>
        {footer && <div className="v1-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="v1-page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Locked({ tier, feature, onUpgrade }) {
  const m = MEMBERSHIPS[tier];
  return (
    <div className="locked-panel">
      <div className="tier">{m.label} feature</div>
      <h2>{feature}</h2>
      <p className="muted" style={{ maxWidth: 460, margin: "8px auto 16px" }}>{m.blurb}</p>
      {onUpgrade && (
        <button className="btn" onClick={onUpgrade} type="button">
          See {m.label} membership
        </button>
      )}
    </div>
  );
}

const SIGNAL_COPY = {
  green: { label: "Go", sub: "At or above target profit" },
  yellow: { label: "Caution", sub: "Above the floor, below target" },
  red: { label: "No-go", sub: "Below the profit floor — owner approval required to send" },
};

/** Salesperson-safe signal: no dollar cost or margin figures unless showNumbers. */
export function GoNoGo({ profitPct, settings, showNumbers = false }) {
  const g = goNoGo(profitPct, settings);
  const c = SIGNAL_COPY[g.signal];
  return (
    <div className={`gonogo ${g.signal}`}>
      <div className="row between">
        <div className="sig">{c.label}</div>
        {showNumbers && <div className="strong">{pct(profitPct)} profit after overhead</div>}
      </div>
      <div className="gauge" style={{ "--floor": `${g.floorPos * 100}%`, "--target": `${g.targetPos * 100}%` }}>
        <i style={{ left: `${g.position * 100}%` }} />
      </div>
      <div className="row between tiny muted">
        <span>{c.sub}</span>
        {showNumbers && <span>floor {settings.minProfitPct}% · target {settings.targetProfitPct}%</span>}
      </div>
    </div>
  );
}

export function PoweredByEcos({ dark = true, height = 16 }) {
  return (
    <span className="v1-powered">
      <span>Powered by</span>
      <img src={dark ? "/brand/ecos/ecos-wordmark-dark.svg" : "/brand/ecos/ecos-wordmark-light.svg"} alt="ECOS" style={{ height }} />
    </span>
  );
}
