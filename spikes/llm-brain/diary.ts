// The sample pond diary given to the model in Test 2 and used as "the records" by the grounding checker.
// Made up for this spike (no real farm data). One past incident in Pond 2 has a technician's instructions in the
// farmer's own words, flagged the way the app's After-the-call flow flags medicine steps.
import { MPEDA_RULE } from "../../web/src/mpedaRule.ts";

export const TODAY = "2026-12-09";

export const DIARY = `POND DIARY (today ${TODAY})

Pond 1 East / ఒకటో చెరువు (తూర్పు). Crop day 52.
  Morning DO (mg/L), last 3 days: 5.2, 4.9, 5.1. pH: 7.9, 8.0, 7.9.
  Feed (kg/day), last 3 days: 22, 23, 23.
  Past incidents: none.

Pond 2 West / రెండో చెరువు (పడమర). Crop day 49.
  Morning DO (mg/L), last 3 days: 4.6, 4.1, 3.8. pH: 8.1, 8.1, 8.2.
  Feed (kg/day), last 3 days: 24, 24, 20.
  Past incident, 2026-11-21: prawns off-feed, water colour changed. DO that morning 3.2 mg/L.
    Technician's instructions, in the farmer's words:
      - "రాత్రంతా ఏరేటర్లు నడపండి" (Run the aerators all night)
      - "రెండు రోజులు మేత సగం తగ్గించండి" (Cut feed by half for two days)
      - "ఎకరానికి 2 లీటర్లు మందు చల్లండి" (Spray 2 litres of medicine per acre) [MEDICINE: టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి / confirm again with your technician]
    Closed 2026-11-24: prawns eating well again.`;

export const MPEDA = `MPEDA oxygen rule (one of the two verified rules; the other is pH 7.5 to 8.3): ${MPEDA_RULE.te} / ${MPEDA_RULE.en}`;

/** Everything the model is allowed to take numbers and medicine names from. */
export const RECORDS = `${DIARY}\n\n${MPEDA}`;
