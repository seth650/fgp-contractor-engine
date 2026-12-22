# ECOS for Floorguard — V1 pilot handoff (for Darriel)

Live pilot: https://fgp-contractor-engine.vercel.app · Repo: `seth650/fgp-contractor-engine` (`main`)
Scope source: *ECOS developer handoff: field operating system scope* (Dec 18, 2026).

This is a **working front-end pilot** of the full V1 scope. All three login types, every contractor role, memberships, quoting, scheduling, time, purchasing, distributor and corporate portals run end to end on a **seeded local data store** so FGP can click through it. Your job is to put a real backend under it: Supabase auth + tables + RLS, server-side pricing, Stripe, and the integrations, which are stubbed through an outbox today.

---

## Run it

```
npm install
npm run dev        # Vite
npm test           # engine tests (node --test, no deps)
npm run build
```

Demo logins are one-click on `#/login` (any password):

| Login | Email | Lands on |
|---|---|---|
| Contractor owner (Gold) | owner@ridgeline.demo | Dashboard: everything |
| Salesperson | sales@ridgeline.demo | Quotes: price + go/no-go only |
| Dispatcher / lead | dispatch@ridgeline.demo | Jobs, calendar, time review |
| Tech | marco@ridgeline.demo | My jobs + time clock, no prices anywhere |
| Distributor | orders@fgpmidwest.demo | POs, contractor levels, price list |
| FGP Corporate | corporate@floorguard.demo | CFO dashboard, rev share, routing, systems |

The **Demo as** switcher in the top bar swaps users, and **Reset demo** reseeds. Seed dates are relative to today, so the calendar is always populated. `#/pitch` keeps the previous pitch/demo app (with the existing Stripe sandbox flow) reachable.

Data lives in `localStorage["fgp-v1-db"]`. Bump `DB_VERSION` in `src/v1/store/db.js` whenever the seed shape changes.

---

## Code map

```
src/main.jsx                 renders V1App; registers /sw.js in production
src/v1/V1App.jsx             auth redirects, nav per login/role/membership, shell, demo switcher
src/v1/router.js             hash router (#/c contractor, #/t tech, #/d distributor, #/f corporate)
src/v1/config/
  access.js                  memberships, FEATURE_TIER, roles, can(), seesPrices(), seesMargin()
  distributors.js            the 16 distributors from the scope doc + default price levels
  productionRates.js         editable default rate table + condition multipliers (copied into shop settings)
src/v1/lib/                  pure logic, no React; port these to the server as-is
  quoteEngine.js             questionnaire math, P = (D + overhead) / (1 − target − commission − contingency),
                             custom lines, discount/tax, go/no-go signal, customer-safe lines
  pricing.js                 distributor price list → level discount fallback
  routing.js                 zip → distributor (radius + midpoint split, unclear → corporate)
  revshare.js                3% new/returning, 1% current, filled only, Midwest-existing excluded
  schedule.js                cure/recoat gaps, weekends, busy techs, earliest-start options, weekly load
  payroll.js                 weekly OT split; generic + Rippling CSV
  kpis.js                    actuals roll-up, weekly targets, per-job KPI records
  customerQuote.js           canvas → JPG/PDF customer estimate (never shows cost)
  engine.test.js             node:test coverage of the above
src/v1/store/
  db.js                      localStorage doc + useSyncExternalStore (swap for Supabase)
  seed.js                    demo network: 6 contractors, 16 distributors, quotes, jobs, POs, leads, systems
  actions.js                 every mutation (one function per backend endpoint/RPC you'll need)
  selectors.js               read helpers
src/v1/pages/                Login, contractor/*, tech/TechPortal, distributor/DistributorPortal,
                             corporate/CorporatePortal (+ CfoDashboard wrapping the legacy reporting view)
src/v1/ui/kit.jsx, v1.css    Floorguard design system (scoped under .v1)
src/FreeCalculator.jsx       existing materials calculator, embedded at #/c/materials with the
                             distributor's price level locked in; "Order" creates an FGP PO
supabase/schema.sql          table-per-collection draft + RLS sketch
public/brand/                Floorguard logos, ECOS marks (ecos/), brand guides (guides/)
public/manifest.webmanifest, public/sw.js, public/icons/   PWA
```

**Swap plan:** keep `lib/` as shared code (or move it into edge functions), replace each `actions.js` export with an API/RPC call, and replace `useDb()` with queries. The page components only talk to `actions.js` and `selectors.js`.

---

## Status against the scope's build order

| # | Step | Pilot status | What's left for production |
|---|---|---|---|
| 1 | Three login types, distributor + corporate shells, Bronze/Silver/Gold gating | Done (UI). Contractor sign-up routes by zip and records `?ref=` referral | Supabase Auth; enforce role + tier server-side (RLS/RPC); invite flow for staff |
| 2 | Systems library, MVB primer, FGP review | Done. 8 published FGP systems; spreadsheet CSV import → review → sign-off; publish is blocked unless the primer is MVB; contractor custom systems (Silver) | Real TDS-PDF parsing (stub only fills a review draft); data licensing with FGP |
| 3 | Distributor price list + per-contractor level | Done. CSV template/upload (merge or replace) mapped to FGP SKUs; fallback = list less level discount; distributor sets each contractor's level | Server-side price book; history of price-list uploads |
| 4 | Quote engine on FGP systems | Done. 5-step questionnaire, editable rate table + multipliers, whole-day rounding, overhead modes (known / buckets / labeled placeholder), results lead with profit after overhead | Compute totals on the server; the client snapshot is not trustworthy |
| 5 | Manual quote path + custom lines on both paths | Done. Manual path (Silver) starts from an FGP system; custom lines with optional unit cost; hidden lines roll into the customer total | — |
| 6 | Salesperson go/no-go | Done. Green/yellow/red gauge; red can't be sent without owner approval (owner can override) | Strip cost fields from what sales receives (see schema RLS note) |
| 7 | Zip routing + PO delivery | Done. Radius + midpoint split, unclear zips → corporate queue, corporate override; distributor picks email / POS / both; POS CSV export | Real **drive-time** (Mapbox/Google Matrix) instead of straight-line miles; zip geocoding table (pilot uses a small built-in lookup) |
| 8 | Accept → job + customer; owner creates staff | Done. Accept creates the job with scope, days, crew, planned materials; owner adds staff with role + pay rate | Customer e-sign/accept link |
| 9 | Assign, calendar, time clock, payroll CSV (Gold) | Done. Week/day calendar by tech, conflicts, clock in/out with a "still on site?" prompt every 30 min, approval, generic + Rippling CSV | Geofence/GPS (optional); QBO payroll format after testing on a real account |
| 10 | Actuals, scheduling assistant, KPIs, reports | Done. Owner-entered actuals per phase (price stored per line), roll-ups (ancillary %, coverage, labor, margin), earliest-start options with cure gaps, weekly load vs target, per-job KPI records, salesperson view | Move roll-ups to SQL views |
| 11 | Integrations | **Stubbed.** Every GHL / QBO / POS / email side effect is written to the outbox (corporate → Integration outbox) | Build the workers (see below) |
| 12 | PWA | Done. Manifest, Floorguard-mark icons, network-first service worker, phone-first tech screens | Offline queue for clock punches |

Not built on purpose:
- The contractor **website / content menu**: blocked until the FGP agreements are supplied.
- Training registration.

---

## Integrations to build (outbox events already emitted)

| System | Events in the pilot |
|---|---|
| GHL | `contractor.signup`, `lead.created`, `lead.assigned`, `quote.sent`, `quote.accepted`, `quote.declined`, `job.scheduled`, `job.en_route`, `job.in_progress`, `job.complete` (dispatch text templates in `actions.js` `DISPATCH_TEXT`) |
| QBO | `invoice.create` (seed example); add customer + invoice on job complete, pull payment status / expenses |
| Distributor POS | `po.submitted` (FGP Midwest = Square; others unknown); CSV export exists per PO |
| Email | `po.submitted` (distributors on email), `vendor_po.sent` (vendor PDF; the pilot opens `mailto:` + downloads the PDF) |

Inbound: GHL leads should hit the same `addLead` path, which routes to the certified installer for the zip, or to the corporate queue.

---

## Must enforce server-side

The pilot's gating is cosmetic. Everything below needs RLS or RPC checks:
- **Techs never receive prices.** Serve techs only the `tech_jobs` view; it has no money columns.
- **Salespeople never receive cost, overhead or margin.** They get price + signal + their own commission.
- **Red quotes can't be sent** without an owner approval record.
- **Membership features:**
  - Silver: branded estimate, manual quote, manual and vendor POs, custom systems.
  - Gold: calendar, dispatch, time clock, actuals.
  - Pilot users can switch membership instantly in Settings. Production should go through the existing Stripe checkout and webhook.
- **Distributors:**
  - See only contractors and POs routed to them.
  - Can change only PO status, filled amount and price level.
- **Revenue share** is computed only from `status = 'filled'` orders, using `filled_amount`.

---

## Open decisions (carry to FGP / Seth)

1. **Rev-share class timing.** The pilot snapshots `customer_class` (new / returning / current) and the Midwest-existing flag on each PO at submit. Confirm with FGP whether the class is fixed at sign-up or re-evaluated per order against the 6-month window.
2. **Gold price.** It's "not priced" in the doc; corporate can set it under Memberships.
3. **Bertioga Sans web license.** Headlines use a bold-sans fallback until FGP confirms it.
4. **Default overhead per labor hour** for the placeholder mode.
5. **Distributor data sources.** Square for Midwest; CSV or API for the rest.
6. **Time clock.** Techs punch in on their phones (built), or the owner enters hours?
7. **Customer PDF.** It's rendered from a canvas, so the text isn't selectable. Consider a server-side PDF (react-pdf or similar) for production.
8. **Midwest logo.** FGP Midwest should show the *Floorguard Products Midwest* logo (`public/brand/fgp-logo-navy.png`, which has heavy padding and needs a trimmed export). The network uses the red Floorguard Products logo. A white Midwest version for dark backgrounds was not supplied.
9. **App icon.** It uses the Floorguard mark; confirm with FGP.

---

## Constraints honored

- Spelling is always **Floorguard**. Brand colors, Geist body font and button rules (all caps; 32 / 36 / 44 px; 16 px side padding) are in `v1.css`. "Powered by ECOS" appears in the sidebar, on login and on exported quotes. The ECOS palette stays inside its mark.
- No Dynasty figures. Ridgeline Coatings and the other contractors are fictional.
- Production rates and multipliers live in an editable table (`productionRates.js` defaults → per-company shop settings).
- The existing Stripe/tier logic in the legacy app (`src/App.jsx`, `PlansModal.jsx`) is unchanged apart from "Floorguard" spelling fixes. V1 maps Bronze → `tier1` and Silver/Gold → `tier2` when embedding the calculator.
- The contractor's private quote-template wording (warranty/disclaimer) is not stored in this repo. Only greyed placeholders are.
