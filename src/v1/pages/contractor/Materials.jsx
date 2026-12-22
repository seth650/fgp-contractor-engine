import { useState } from "react";
import "../../../App.css";
import FreeCalculator from "../../../FreeCalculator.jsx";
import { repriceLines } from "../../lib/pricing.js";
import { submitFgpOrder } from "../../store/actions.js";
import { priceCtxFor } from "../../store/selectors.js";

/** Bronze has no $49 tier: every membership gets all 8 systems in the calculator. */
const CALC_TIER = { bronze: "tier1", silver: "tier2", gold: "tier2" };

export default function MaterialsPage({ db, company }) {
  const ctx = priceCtxFor(db, company);
  const [sent, setSent] = useState(null);
  return (
    <div className="v1-page" style={{ maxWidth: 1400 }}>
      {sent && (
        <div className="notice ok" style={{ marginBottom: 12 }}>
          PO submitted to {ctx.distributor?.name || "FGP Corporate (routing)"} — repriced at your {ctx.level.label} level. <a href="#/c/purchasing">View in Purchasing</a>
        </div>
      )}
      <div className="legacy-calc">
        <FreeCalculator
          membershipTier={CALC_TIER[company.membership] || "tier1"}
          distributorName={ctx.distributor?.name || "FGP Corporate (routing)"}
          buyingTierLock={{ key: ctx.level.sheetKey || "msrp", label: ctx.level.label }}
          hidePlans
          onOpenStore={(payload) => {
            if (payload.focusPick) return;
            const lines = repriceLines(payload.results.orderLines, ctx);
            setSent(submitFgpOrder({ companyId: company.id, lines, source: "calculator", notes: payload.jobName ? `${payload.jobName} · ${payload.customerName || ""}` : "" }));
            window.scrollTo(0, 0);
          }}
        />
      </div>
    </div>
  );
}
