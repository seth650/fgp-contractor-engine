/**
 * Zip-to-distributor routing.
 *
 * Spec: each territory is a 2-hour drive-time radius around the distributor; overlaps split at the
 * drive-time midpoint; anything outside every territory (or unclear) goes to FGP Corporate.
 *
 * Pilot approximation: straight-line miles from zip centroids. TERRITORY_RADIUS_MILES ≈ 2 h of driving
 * after road circuity. The midpoint split is equivalent to "nearest distributor wins". Swap milesBetween
 * for a drive-time matrix (Mapbox / OSRM / Google) before launch.
 */

export const TERRITORY_RADIUS_MILES = 110;
/** Two candidates whose distances differ by less than this share are treated as "unclear". */
export const SPLIT_AMBIGUITY = 0.06;

export function milesBetween(a, b) {
  const R = 3958.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * @param {{lat:number,lng:number}|null} point
 * @param {Array<{id:string,lat:number,lng:number,name?:string}>} sites
 * @returns {{ status: "assigned"|"review", siteId: string|null, miles: number|null, candidates: Array<{id:string,miles:number}>, reason: string }}
 */
export function routePoint(point, sites, { radiusMiles = TERRITORY_RADIUS_MILES } = {}) {
  if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) {
    return { status: "review", siteId: null, miles: null, candidates: [], reason: "Zip could not be located." };
  }
  const candidates = sites
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
    .map((s) => ({ id: s.id, miles: Math.round(milesBetween(point, s) * 10) / 10 }))
    .sort((a, b) => a.miles - b.miles);
  const inside = candidates.filter((c) => c.miles <= radiusMiles);
  if (!inside.length) {
    return {
      status: "review",
      siteId: null,
      miles: candidates[0]?.miles ?? null,
      candidates: candidates.slice(0, 3),
      reason: "Outside every territory.",
    };
  }
  const [first, second] = inside;
  if (second && (second.miles - first.miles) / Math.max(second.miles, 1) < SPLIT_AMBIGUITY) {
    return {
      status: "review",
      siteId: first.id,
      miles: first.miles,
      candidates: inside.slice(0, 3),
      reason: "Near the midpoint between two territories.",
    };
  }
  return { status: "assigned", siteId: first.id, miles: first.miles, candidates: inside.slice(0, 3), reason: "Inside territory." };
}

const GEO_CACHE_KEY = "fgp-v1-zip-cache";

/** Seeded centroids so the demo works offline. */
export const SEED_ZIPS = {
  "40502": { lat: 38.0174, lng: -84.4854, place: "Lexington, KY" },
  "40207": { lat: 38.2628, lng: -85.6663, place: "Louisville, KY" },
  "40601": { lat: 38.2281, lng: -84.8697, place: "Frankfort, KY" },
  "60540": { lat: 41.7662, lng: -88.141, place: "Naperville, IL" },
  "46220": { lat: 39.8647, lng: -86.1182, place: "Indianapolis, IN" },
  "45202": { lat: 39.1072, lng: -84.502, place: "Cincinnati, OH" },
  "37203": { lat: 36.1504, lng: -86.7916, place: "Nashville, TN" },
  "59801": { lat: 46.8563, lng: -114.0252, place: "Missoula, MT" },
};

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

export async function geocodeZip(zip) {
  const z = String(zip || "").trim().slice(0, 5);
  if (!/^\d{5}$/.test(z)) return null;
  if (SEED_ZIPS[z]) return SEED_ZIPS[z];
  const cache = readCache();
  if (cache[z]) return cache[z];
  try {
    const res = await fetch(`https://api.zippopotam.us/us/${z}`);
    if (!res.ok) return null;
    const data = await res.json();
    const p = data?.places?.[0];
    if (!p) return null;
    const hit = { lat: Number(p.latitude), lng: Number(p.longitude), place: `${p["place name"]}, ${p["state abbreviation"]}` };
    cache[z] = hit;
    try {
      localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache));
    } catch {
      /* ignore */
    }
    return hit;
  } catch {
    return null;
  }
}
