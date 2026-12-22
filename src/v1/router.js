import { useSyncExternalStore } from "react";

function subscribe(cb) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
const snap = () => window.location.hash || "";

/** "#/c/quotes/q-1?x=1" → { parts: ["c","quotes","q-1"], query: URLSearchParams } */
export function parseHash(hash) {
  const raw = hash.replace(/^#\/?/, "");
  const [path, qs = ""] = raw.split("?");
  return { parts: path.split("/").filter(Boolean), query: new URLSearchParams(qs), path: `/${path}` };
}

export function useRoute() {
  return parseHash(useSyncExternalStore(subscribe, snap, snap));
}

export function go(path) {
  const next = path.startsWith("#") ? path : `#${path.startsWith("/") ? path : `/${path}`}`;
  if (window.location.hash !== next) window.location.hash = next;
  window.scrollTo?.(0, 0);
}
