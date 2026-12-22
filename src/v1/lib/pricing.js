/**
 * Contractor material cost. Order of precedence for each SKU:
 *   1. the assigned distributor's uploaded price list
 *   2. FGP list price (MSRP) less the contractor's price-level discount
 * SKU = `${productKey}:${kitSize}` (FGP product key + kit size).
 */
import { PRODUCTS } from "../../products.js";
import { parseCsvObjects } from "./csv.js";

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function skuOf(productKey, kitSize) {
  return `${productKey}:${kitSize}`;
}

/** Every orderable FGP kit, for price-list templates and manual POs. */
export function fgpCatalog() {
  const seen = new Set();
  const rows = [];
  Object.entries(PRODUCTS).forEach(([productKey, product]) => {
    (product?.kits || []).forEach((kit) => {
      const sku = skuOf(productKey, kit.size);
      if (seen.has(sku)) return;
      seen.add(sku);
      rows.push({
        sku,
        productKey,
        name: product.name,
        category: product.materialCategory || "",
        size: kit.size,
        msrp: kit.msrp || 0,
        gals: kit.gals || null,
        lbs: kit.lbs || null,
      });
    });
  });
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.size.localeCompare(b.size));
}

export function findCatalogItem(sku) {
  const [productKey, ...rest] = String(sku).split(":");
  const size = rest.join(":");
  const product = PRODUCTS[productKey];
  const kit = product?.kits?.find((k) => k.size === size);
  if (!product || !kit) return null;
  return { sku, productKey, name: product.name, size, msrp: kit.msrp || 0, gals: kit.gals || null, lbs: kit.lbs || null };
}

/** @returns {{ cost: number, source: "distributor" | "list-less-level" }} */
export function unitCost({ sku, msrp }, { priceList, level } = {}) {
  const override = priceList?.[sku];
  if (typeof override === "number" && Number.isFinite(override)) return { cost: round2(override), source: "distributor" };
  const pct = Number(level?.discountPct) || 0;
  return { cost: round2((Number(msrp) || 0) * (1 - pct / 100)), source: "list-less-level" };
}

/** Adds unitCost / lineCost / priceSource to order lines produced by systems.buildOrderList. */
export function repriceLines(lines, ctx) {
  return (lines || []).map((line) => {
    const { cost, source } = unitCost({ sku: line.sku, msrp: line.msrpEa }, ctx);
    return { ...line, unitCost: cost, lineCost: round2(cost * (line.qty || 0)), priceSource: source };
  });
}

/**
 * Distributor price-list CSV. Accepted columns (case-insensitive):
 *   fgp_sku, price                       — preferred
 *   sku, price                           — alias
 *   product_key, kit_size, price         — alternate
 *   distributor_sku                      — optional, kept for the distributor's POS mapping
 */
export function parsePriceListCsv(text) {
  const rows = parseCsvObjects(text);
  const prices = {};
  const posSkus = {};
  const unmatched = [];
  rows.forEach((row, i) => {
    const sku = row.fgp_sku || row.sku || (row.product_key && row.kit_size ? skuOf(row.product_key, row.kit_size) : "");
    const price = Number(String(row.price || row.cost || "").replace(/[$,]/g, ""));
    if (!sku || !Number.isFinite(price) || price <= 0) {
      unmatched.push({ line: i + 2, reason: "Missing SKU or price", row });
      return;
    }
    if (!findCatalogItem(sku)) {
      unmatched.push({ line: i + 2, reason: `Unknown FGP SKU "${sku}"`, row });
      return;
    }
    prices[sku] = round2(price);
    if (row.distributor_sku) posSkus[sku] = row.distributor_sku;
  });
  return { prices, posSkus, matched: Object.keys(prices).length, unmatched };
}
