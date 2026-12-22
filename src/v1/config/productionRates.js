/**
 * Default production table + condition multipliers. These are neutral starting placeholders, not any
 * contractor's real figures. Each company edits its own copy in Shop settings (stored with the company).
 *
 * sfPerDay: ft² a baseline crew finishes per scheduled day for the whole system.
 * crewBaseline: crew size sfPerDay assumes.
 * recoatGapDays: calendar days that must pass between work days (cure/recoat window). 0 = next day OK.
 * minDays: floor on scheduled days.
 */
export const DEFAULT_PRODUCTION_RATES = {
  "FLK-OD-RES": { sfPerDay: 650, crewBaseline: 2, recoatGapDays: 0, minDays: 1 },
  "FLK-ID-RES": { sfPerDay: 550, crewBaseline: 2, recoatGapDays: 0, minDays: 2 },
  "FLK-ID-COM": { sfPerDay: 900, crewBaseline: 3, recoatGapDays: 0, minDays: 2 },
  "METALLIC-ID": { sfPerDay: 300, crewBaseline: 2, recoatGapDays: 1, minDays: 3 },
  "QUARTZ-ID-COM": { sfPerDay: 500, crewBaseline: 3, recoatGapDays: 0, minDays: 3 },
  "SC-ID-EZ-CLEAN": { sfPerDay: 700, crewBaseline: 2, recoatGapDays: 0, minDays: 2 },
  "SC-ID-TEX": { sfPerDay: 600, crewBaseline: 2, recoatGapDays: 0, minDays: 2 },
  "GRIND-SEAL": { sfPerDay: 1200, crewBaseline: 2, recoatGapDays: 0, minDays: 1 },
};

/** Each answer lists its multiplier on production time plus the one-line effect shown in the questionnaire. */
export const DEFAULT_MULTIPLIERS = {
  existingFloor: {
    bare: { label: "Bare concrete", mult: 1, effect: "No removal — standard prep." },
    sealer: { label: "Sealer / paint", mult: 1.2, effect: "+20% time to grind off sealer or paint." },
    coating: { label: "Old epoxy coating", mult: 1.4, effect: "+40% time for full coating removal." },
    adhesive: { label: "Tile / carpet adhesive", mult: 1.5, effect: "+50% time for adhesive removal." },
  },
  condition: {
    good: { label: "Good", mult: 0.95, effect: "−5%: minimal patching." },
    normal: { label: "Normal", mult: 1, effect: "Standard crack and spall repair." },
    poor: { label: "Poor", mult: 1.3, effect: "+30% for heavy repair and leveling." },
  },
  access: {
    easy: { label: "Easy", mult: 0.95, effect: "−5%: drive-up, power on site." },
    normal: { label: "Normal", mult: 1, effect: "Standard staging." },
    hard: { label: "Difficult", mult: 1.15, effect: "+15% for stairs, long hauls, or no power." },
  },
  layout: {
    open: { label: "Open", mult: 0.9, effect: "−10%: one open slab." },
    normal: { label: "Normal", mult: 1, effect: "A few edges and obstacles." },
    cut: { label: "Cut-up", mult: 1.2, effect: "+20% for many rooms, edges, and cut-ins." },
  },
  equipment: {
    walkbehind: { label: "Walk-behind grinder", mult: 1, effect: "Baseline prep speed." },
    rideon: { label: "Ride-on grinder", mult: 0.85, effect: "−15% on prep with a ride-on." },
    shotblast: { label: "Shot blaster", mult: 0.9, effect: "−10% on prep with a shot blaster." },
    hand: { label: "Hand grinder only", mult: 1.35, effect: "+35%: edge-grinder-only prep." },
  },
};
