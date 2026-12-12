// The two verified rules, in the exact words the app's card uses, with their source (MPEDA Better Management
// Practices). Shared by the card (GuidancePanel) and anything else that names a rule, so they can never word it
// differently. docs/RULES.md lists the page's other values, which are not in the app.
import { MPEDA_SOURCE } from "../../shared/safety.ts";

export const MPEDA_RULE = {
  te: "కరిగిన ఆక్సిజన్ 4 నుంచి 6 ppm ఉండాలి. 4 కంటే తక్కువైతే, ముఖ్యంగా రాత్రి, తెల్లవారుజామున, ఏరేషన్ ఇవ్వాలి.",
  en: "Dissolved oxygen 4–6 ppm (mg/L) recommended; aeration advised below 4 ppm at night and early morning.",
  source: MPEDA_SOURCE,
} as const;

/** The second verified rule (finale, item 8): pH outside it is "watch", never urgent, and never a treatment. */
export const MPEDA_PH_RULE = {
  te: "పీహెచ్ 7.5 నుంచి 8.3 మధ్య ఉండాలి.",
  en: "Optimum pH 7.5 to 8.3.",
  source: MPEDA_SOURCE,
} as const;
