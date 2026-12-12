// The two verified water-quality rules the app knows. Everything else is "reference not yet configured".
// Source for both: MPEDA Better Management Practices (Docs/RULES.md lists the page's other values, not in the app).
//  1. Dissolved oxygen 4–6 ppm recommended, aeration advised below 4 ppm at night and early morning.
//     ppm and mg/L are treated as the same. Below 4 is urgent.
//  2. pH: optimum 7.5 to 8.3. Outside it is "watch", never urgent; the app names no treatment, medicine or dose.

import type { Param, Unit } from "./types.ts";

export const MPEDA_SOURCE = {
  label: "Source: MPEDA Better Management Practices",
  url: "https://mpeda.gov.in/?page_id=728",
} as const;

/** MPEDA's recommended dissolved oxygen, 4 to 6 ppm (= mg/L). Below the minimum is urgent. */
export const DO_RANGE = { min: 4, max: 6 } as const;
export const DO_LOW_THRESHOLD = DO_RANGE.min; // mg/L (= ppm)

export const DEMONSTRATIVE_NOTICE = "Guidance is demonstrative until reviewed by a qualified expert.";

export type DoStatus = "low" | "ok";

/** Only for a confirmed DO in mg/L or ppm. */
export function doStatus(value: number, unit: Unit): DoStatus {
  if (unit !== "mg/L" && unit !== "ppm") throw new Error("DO must be in mg/L or ppm");
  return value < DO_LOW_THRESHOLD ? "low" : "ok";
}

/** MPEDA's optimum pH range (Better Management Practices). */
export const PH_RANGE = { min: 7.5, max: 8.3 } as const;

export type PhStatus = "ph_outside" | "ph_inside";

/** Only for a confirmed pH. Outside the range means "watch": pH never makes a case urgent. */
export function phStatus(value: number): PhStatus {
  return value < PH_RANGE.min || value > PH_RANGE.max ? "ph_outside" : "ph_inside";
}

/**
 * MPEDA values that are planned but NOT rules: no code compares a reading with them. Shown only in the About sheet
 * (and listed in Docs/RULES.md), so the app and the file name the same numbers.
 */
export const PLANNED_RANGES = {
  salinity: { min: 10, max: 25, unit: "ppt" },
  alkalinity: { min: 100, max: 200, unit: "ppm" },
} as const;

/** Physically possible ranges. Values outside are rejected and the farmer is asked again. Not thresholds. */
const POSSIBLE: Record<Param, { min: number; max: number }> = {
  do: { min: 0, max: 20 },
  ph: { min: 0, max: 14 },
  temp: { min: 0, max: 45 },
  salinity: { min: 0, max: 60 },
  ammonia: { min: 0, max: 10 },
};

export function isPossible(param: Param, value: number): boolean {
  const r = POSSIBLE[param];
  return Number.isFinite(value) && value >= r.min && value <= r.max;
}

export const UNITS_FOR: Record<Param, Unit[]> = {
  do: ["mg/L", "ppm"],
  ph: ["pH"],
  temp: ["°C"],
  salinity: ["ppt"],
  ammonia: ["mg/L", "ppm"],
};

/** Parameters with a configured reference: DO and pH. */
export function hasReference(param: Param): boolean {
  return param === "do" || param === "ph";
}

/**
 * Disease names and treatment words that must never appear in the app's own guidance or summaries.
 * (The refusal line may say "medicines or doses" to explain what the app cannot do; guidance may not.)
 */
export const FORBIDDEN_GUIDANCE_WORDS = [
  "antibiotic", "dosage", "WSSV", "white spot", "vibrio", "EHP", "EMS", "AHPND", "white gut",
  "running mortality", "infection", "probiotic", "తెల్ల మచ్చ", "వైరస్", "బాక్టీరియా", "యాంటీబయాటిక్",
  // pH: the app never suggests a treatment (lime, molasses, dolomite) for it
  "lime", "molasses", "dolomite", "సున్నం", "మొలాసిస్", "డోలమైట్",
];
