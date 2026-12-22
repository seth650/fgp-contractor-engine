/**
 * Pilot data layer: one JSON document in localStorage, exposed through useSyncExternalStore.
 *
 * HANDOFF: every collection here maps 1:1 to a table in supabase/schema.sql. Replace `mutate` calls in
 * actions.js with API/RPC calls; role + membership checks in the UI are cosmetic until enforced by RLS.
 */
import { useSyncExternalStore } from "react";
import { buildSeed } from "./seed.js";

const KEY = "fgp-v1-db";
export const DB_VERSION = 4;

const listeners = new Set();
let state = load();

function load() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.version === DB_VERSION) return parsed;
    }
  } catch {
    /* fall through to seed */
  }
  return buildSeed(DB_VERSION);
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* quota / private mode — keep in memory */
  }
}

function emit() {
  listeners.forEach((l) => l());
}

export function getState() {
  return state;
}

/** Copy-on-write mutation: fn receives a deep clone it may edit freely. */
export function mutate(fn) {
  const draft = structuredClone(state);
  const out = fn(draft);
  state = out && typeof out === "object" && out.version ? out : draft;
  persist();
  emit();
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDb() {
  return useSyncExternalStore(subscribe, getState, getState);
}

export function resetDemo() {
  const session = state.session;
  state = buildSeed(DB_VERSION);
  state.session = session && state.users.some((u) => u.id === session.userId) ? session : { userId: null };
  persist();
  emit();
}

export function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const next = JSON.parse(e.newValue);
      if (next?.version === DB_VERSION) {
        state = next;
        emit();
      }
    } catch {
      /* ignore */
    }
  });
}
