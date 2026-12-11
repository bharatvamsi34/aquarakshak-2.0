// Demo mode: large sample phrases to tap when speech recognition is unavailable.
// They drive the same state machine and are always labelled as tapped, never as heard.

import type { Step } from "../../../shared/engine/conversation.ts";

export interface DemoPhrase {
  te: string;
  en: string;
}

const YES_NO: DemoPhrase[] = [
  { te: "అవును", en: "Yes" },
  { te: "కాదు", en: "No" },
];

export const DEMO_PHRASES: Partial<Record<Step, DemoPhrase[]>> = {
  report: [
    { te: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది.", en: "Prawns in Pond 2 are off-feed; water colour changed." },
    { te: "ఒకటో చెరువులో చెక్ ట్రేలో మేత మిగిలింది.", en: "Feed left in the check tray in Pond 1." },
    { te: "రొయ్యలు మేత తినడం లేదు.", en: "Prawns are off-feed (no pond named)." },
    // like the sample past incident on Pond 2: with the AI brain on, it is recalled after the pond is confirmed
    { te: "రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, తెల్లవారుజామున గట్టు దగ్గరకు వస్తున్నాయి.", en: "Pond 2: off-feed, at the edge at dawn (like a past incident)." },
  ],
  confirm_pond: YES_NO,
  ask_pond: [
    { te: "రెండో చెరువు", en: "Pond 2" },
    { te: "ఒకటో చెరువు", en: "Pond 1" },
  ],
  ask_since: [
    { te: "రెండు రోజుల నుంచి", en: "Since two days" },
    { te: "నిన్నటి నుంచి", en: "Since yesterday" },
  ],
  ask_feed: [
    { te: "నిన్న 24 కేజీలు వేశాను", en: "Gave 24 kg yesterday" },
    { te: "తెలియదు", en: "Don't know" },
  ],
  confirm_feed: YES_NO,
  ask_tested: YES_NO,
  ask_reading: [
    { te: "ఆక్సిజన్ 2.8", en: "Oxygen 2.8" },
    { te: "ఆక్సిజన్ 5.0", en: "Oxygen 5.0" },
    { te: "పీహెచ్ 8.1", en: "pH 8.1" },
    { te: "ఆక్సిజన్ రెండు ఎనిమిది", en: "“Oxygen two eight” (unclear on purpose)" },
    { te: "తర్వాత", en: "Later / skip" },
  ],
  ask_param: [
    { te: "ఆక్సిజన్", en: "Oxygen" },
    { te: "పీహెచ్", en: "pH" },
  ],
  ask_unit: [
    { te: "mg per litre", en: "mg/L" },
    { te: "పి పి ఎం", en: "ppm" },
  ],
  confirm_reading: [...YES_NO, { te: "కాదు, 2.6", en: "No, 2.6 (correction)" }],
  ask_more: YES_NO,
  ask_save: YES_NO,
  save_retry: YES_NO,
  fu_feeding: [
    { te: "బాగా తింటున్నాయి", en: "Eating well" },
    { te: "ఇంకా తినడం లేదు", en: "Still not eating" },
  ],
  fu_measured: YES_NO,
  fu_helped: YES_NO,
  ask_q: [
    { te: "రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?", en: "What was the last oxygen in Pond 2?" },
    { te: "రెండో చెరువులో నిన్న ఎంత మేత వేశాను?", en: "How much feed did I give Pond 2 yesterday?" },
    { te: "మందు ఎంత వేయాలి?", en: "How much medicine? (answered only from that pond's saved records)" },
    { te: "రేపు వర్షం పడుతుందా?", en: "Will it rain tomorrow? (not about the ponds)" },
    { te: "అంతే", en: "That's all" },
  ],
  ac_step: [
    { te: "ఈ సాయంత్రం మళ్ళీ నీళ్లు టెస్ట్ చేయండి", en: "Test the water again this evening" },
    { te: "రాత్రంతా ఏరేటర్లు నడపండి", en: "Run the aerators all night" },
    { te: "ఎకరానికి 2 లీటర్లు మందు చల్లండి", en: "Spray 2 litres of medicine per acre (stored verbatim, flagged)" },
    { te: "అంతే", en: "That's all" },
  ],
  ac_confirm: YES_NO,
  ac_more: YES_NO,
  cl_item: YES_NO,
  // brain v2 only: the Home open mic, the tray, the short history and the daily read-back
  home: [
    { te: "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8", en: "Pond 2: prawns dying, oxygen 2.8 (urgent)" },
    { te: "రెండో చెరువులో నిన్నటి నుంచి రొయ్యలు మేత తినడం లేదు", en: "Pond 2: off-feed since yesterday" },
    { te: "రెండో చెరువులో ఈ రోజు ముప్పై కేజీల మేత వేశాను, ఉదయం ఆక్సిజన్ 5.2", en: "Daily entry: Pond 2, 30 kg feed, oxygen 5.2 this morning" },
    { te: "రెండో చెరువులో ఈ వారం ఆక్సిజన్ ఎలా ఉంది?", en: "How has oxygen been in Pond 2 this week? (a question)" },
  ],
  ask_feed_left: [
    { te: "అవును, మేత మిగిలింది", en: "Yes, feed was left" },
    { te: "లేదు, ట్రే ఖాళీగా ఉంది", en: "No, the tray was empty" },
  ],
  v2_history: YES_NO,
  daily_confirm: YES_NO,
};
