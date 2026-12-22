/**
 * Revenue share owed by FGP on filled ECOS orders (Dec 21 working agreement):
 *   3% — orders from new or returning customers (nothing bought from FGP or a distributor in the prior 6 months)
 *   1% — orders from current customers
 *   0% — FGP Midwest's existing customers (flag on the contractor), and anything not filled by FGP/a distributor
 *
 * Classification is taken when the contractor joins ECOS and snapshotted onto each order (open decision in
 * HANDOFF.md: confirm with FGP whether it should instead be re-evaluated per order).
 */
import { toCsv } from "./csv.js";

export const REV_SHARE_RATES = { new: 0.03, returning: 0.03, current: 0.01 };
export const SIX_MONTHS_DAYS = 183;

export function classifyCustomer(lastOutsidePurchaseAt, asOf = new Date()) {
  if (!lastOutsidePurchaseAt) return "new";
  const days = (new Date(asOf) - new Date(lastOutsidePurchaseAt)) / 86_400_000;
  return days > SIX_MONTHS_DAYS ? "returning" : "current";
}

export function orderShare(order, contractor) {
  if (order.status !== "filled") return { rate: 0, amount: 0, counts: false, reason: "Not filled" };
  if (contractor?.fgpMidwestExisting) return { rate: 0, amount: 0, counts: false, reason: "FGP Midwest existing customer" };
  const cls = order.customerClass || contractor?.customerClass || "new";
  const rate = REV_SHARE_RATES[cls] ?? 0;
  const amount = Math.round((Number(order.filledAmount) || 0) * rate * 100) / 100;
  return { rate, amount, counts: true, reason: cls };
}

export function monthKey(iso) {
  return String(iso || "").slice(0, 7);
}

/** One row per filled order in the month (by filledAt), plus totals by distributor. */
export function monthlyReport({ orders, contractors, distributors, month }) {
  const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
  const cById = byId(contractors);
  const dById = byId(distributors);
  const rows = orders
    .filter((o) => o.kind === "fgp" && o.status === "filled" && monthKey(o.filledAt) === month)
    .map((o) => {
      const contractor = cById[o.companyId];
      const share = orderShare(o, contractor);
      return {
        orderId: o.number || o.id,
        filledAt: o.filledAt,
        contractor: contractor?.name || o.companyId,
        distributor: dById[o.distributorId]?.name || o.distributorId,
        distributorId: o.distributorId,
        customerClass: o.customerClass || contractor?.customerClass || "new",
        fgpMidwestExisting: Boolean(contractor?.fgpMidwestExisting),
        filledAmount: Number(o.filledAmount) || 0,
        rate: share.rate,
        share: share.amount,
        note: share.counts ? "" : share.reason,
      };
    })
    .sort((a, b) => String(a.filledAt).localeCompare(String(b.filledAt)));

  const totalsByDistributor = {};
  rows.forEach((r) => {
    const t = (totalsByDistributor[r.distributorId] ||= { distributor: r.distributor, filled: 0, share: 0, orders: 0 });
    t.filled += r.filledAmount;
    t.share += r.share;
    t.orders += 1;
  });
  const totals = rows.reduce(
    (acc, r) => ({ filled: acc.filled + r.filledAmount, share: acc.share + r.share, orders: acc.orders + 1 }),
    { filled: 0, share: 0, orders: 0 }
  );
  return { month, rows, totals, totalsByDistributor: Object.values(totalsByDistributor) };
}

export function monthlyReportCsv(report) {
  return toCsv(
    ["order", "filled_at", "contractor", "distributor", "customer_class", "fgp_midwest_existing", "filled_amount", "rate", "share_owed", "note"],
    report.rows.map((r) => [
      r.orderId,
      String(r.filledAt).slice(0, 10),
      r.contractor,
      r.distributor,
      r.customerClass,
      r.fgpMidwestExisting ? "yes" : "no",
      r.filledAmount.toFixed(2),
      `${(r.rate * 100).toFixed(0)}%`,
      r.share.toFixed(2),
      r.note,
    ])
  );
}
