# Floorguard Contractor Engine (ECOS for Floorguard)

Floorguard-branded field operating system for epoxy contractors, sold through Floorguard distributors. Powered by ECOS.

Live pilot: https://fgp-contractor-engine.vercel.app

```
npm install
npm run dev
npm test
```

- **V1 pilot** (default route): contractor, tech, distributor and FGP Corporate portals on a seeded local store. One-click demo logins on the sign-in screen.
- **Pitch view** (`#/pitch`): the earlier phone/laptop demo with the Stripe sandbox flow.

Developer handoff, build-order status, integrations and open decisions: **[HANDOFF.md](HANDOFF.md)**. Database draft: `supabase/schema.sql`.
