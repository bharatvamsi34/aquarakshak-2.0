// Everything the app says. Each Line has:
//   te    – Telugu shown on screen (may include exact dates and times)
//   en    – the English gloss shown under it
//   parts – what is spoken, as short pieces. A piece with a clip id can be played from a pre-recorded file,
//           so fixed lines, numbers, units and pond names speak even where the browser has no Telugu voice.

import type { Param, Unit } from "../types.ts";

export interface Part {
  te: string;
  clip?: string;
}

export interface Line {
  id: string;
  te: string;
  en: string;
  parts: Part[];
  tone?: "urgent" | "ok" | "info";
  /** Set only on a line the AI brain reworded (stage three): the fixed line it replaced. */
  reworded?: { fromId: string; fromTe: string; fromEn: string };
  /**
   * The hand-written English meaning of a demo-data technician step (never the AI's, never a step saved live):
   * shown in Judge view under the Telugu words; spoken by the English voice only when `speak` (not a medicine step).
   */
  meaning?: { en: string; speak: boolean };
}

/** Every recordable clip: id → Telugu text. Filled as the module loads. */
export const CLIPS = new Map<string, string>();

function clip(id: string, te: string): Part {
  const existing = CLIPS.get(id);
  if (existing !== undefined && existing !== te) throw new Error(`clip ${id} defined twice with different text`);
  CLIPS.set(id, te);
  return { te, clip: id };
}

const fixedDefs = new Map<string, { te: string; en: string; tone?: Line["tone"] }>();
function fixed(id: string, te: string, en: string, tone?: Line["tone"]) {
  fixedDefs.set(id, { te, en, tone });
  clip(id, te);
  return id;
}

/** A fixed line with no recorded clip (yet): spoken by the Telugu voice, never by an old recording. */
function unrecorded(id: string, te: string, en: string, tone?: Line["tone"]) {
  fixedDefs.set(id, { te, en, tone });
  return id;
}

/** A fixed line by id. */
export function line(id: string): Line {
  const d = fixedDefs.get(id);
  if (!d) throw new Error(`unknown line ${id}`);
  return { id, te: d.te, en: d.en, parts: [CLIPS.has(id) ? { te: d.te, clip: id } : { te: d.te }], tone: d.tone };
}

const join = (parts: Part[]) => parts.map((p) => p.te).join(" ").replace(/\s+([?.,!])/g, "$1");

export function composed(id: string, en: string, parts: Part[], te?: string, tone?: Line["tone"]): Line {
  return { id, te: te ?? join(parts), en, parts, tone };
}

// ---------- Numbers ----------

const ONES = ["సున్నా", "ఒకటి", "రెండు", "మూడు", "నాలుగు", "ఐదు", "ఆరు", "ఏడు", "ఎనిమిది", "తొమ్మిది", "పది", "పదకొండు", "పన్నెండు", "పదమూడు", "పద్నాలుగు", "పదిహేను", "పదహారు", "పదిహేడు", "పద్దెనిమిది", "పంతొమ్మిది"];
const TENS: Record<number, string> = { 20: "ఇరవై", 30: "ముప్పై", 40: "నలభై", 50: "యాభై", 60: "అరవై", 70: "డెబ్బై", 80: "ఎనభై", 90: "తొంభై" };
ONES.forEach((w, n) => clip(`n${n}`, w));
Object.entries(TENS).forEach(([n, w]) => clip(`n${n}`, w));
const POINT = clip("point", "పాయింట్");

/** 2.8 → రెండు పాయింట్ ఎనిమిది; 12.5 → ఒకటి రెండు పాయింట్ ఐదు. Digit by digit, as the brief asks for readings. */
export function digitParts(value: number): Part[] {
  return String(value).split("").map((ch) => (ch === "." ? POINT : clip(`n${ch}`, ONES[Number(ch)])));
}

/** Natural integer words for 0–99; larger numbers fall back to digits. */
export function intParts(n: number): Part[] {
  if (!Number.isInteger(n) || n < 0 || n > 99) return digitParts(n);
  if (n < 20) return [clip(`n${n}`, ONES[n])];
  const tens = n - (n % 10);
  const out = [clip(`n${tens}`, TENS[tens])];
  if (n % 10) out.push(clip(`n${n % 10}`, ONES[n % 10]));
  return out;
}

/** 20.5 → ఇరవై పాయింట్ ఐదు (used for feed in kg). */
export function quantityParts(v: number): Part[] {
  const [i, f] = String(v).split(".");
  const out = intParts(Number(i));
  if (f) out.push(POINT, ...f.split("").map((d) => clip(`n${d}`, ONES[Number(d)])));
  return out;
}

// ---------- Names ----------

const PARAM_TE: Record<Param, string> = { do: "ఆక్సిజన్", ph: "పీహెచ్", temp: "నీటి వేడి", salinity: "సెలినిటీ", ammonia: "అమ్మోనియా" };
export const PARAM_EN: Record<Param, string> = { do: "Oxygen (DO)", ph: "pH", temp: "Water temperature", salinity: "Salinity", ammonia: "Ammonia" };
export const paramPart = (p: Param) => clip(`param_${p}`, PARAM_TE[p]);
export const paramTe = (p: Param) => PARAM_TE[p];

const UNIT_TE: Record<Unit, string> = { "mg/L": "ఎం జి పర్ లీటర్", ppm: "పి పి ఎం", pH: "", "°C": "డిగ్రీలు", ppt: "పి పి టి" };
const UNIT_CLIP: Record<Unit, string> = { "mg/L": "unit_mgl", ppm: "unit_ppm", pH: "", "°C": "unit_c", ppt: "unit_ppt" };
export function unitParts(u: Unit): Part[] {
  return u === "pH" ? [] : [clip(UNIT_CLIP[u], UNIT_TE[u])];
}
export const unitShow = (u: Unit) => (u === "pH" ? "" : u);
/** A value and its unit, as shown: "2.8 mg/L", and for pH only the number ("pH 9", never "pH 9 ,"). */
export const valueUnit = (v: number, u: Unit) => (u === "pH" ? String(v) : `${v} ${u}`);
/** Old oxygen readings saved as ppm are shown and said as mg/L: for oxygen the number is the same (testing, item 13). */
export const shownUnit = (param: Param | string, u: Unit): Unit => (param === "do" && u === "ppm" ? "mg/L" : u);
const KG = clip("unit_kg", "కేజీలు");
/** The recorded "కేజీలు", for sentences built elsewhere. */
export const kgPart = (): Part => KG;

const POND_TE: Record<number, string> = { 1: "ఒకటో చెరువు", 2: "రెండో చెరువు", 3: "మూడో చెరువు", 4: "నాలుగో చెరువు" };
export interface PondName { number: number; nameTe: string; nameEn: string }
export const pondPart = (p: PondName): Part => (POND_TE[p.number] ? clip(`pond_${p.number}`, POND_TE[p.number]) : { te: p.nameTe });

// Register every name clip up front so the recorder lists the complete set.
Object.entries(POND_TE).forEach(([n, te]) => clip(`pond_${n}`, te));
(Object.keys(PARAM_TE) as Param[]).forEach((p) => paramPart(p));
(Object.keys(UNIT_TE) as Unit[]).forEach((u) => unitParts(u));

// ---------- Dates and times ----------

const TZ = "Asia/Kolkata";
const ymd = (iso: string) => (iso.length === 10 ? iso : new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }));
const dayDiff = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
export const dateTe = (iso: string) => new Date(ymd(iso) + "T06:30:00Z").toLocaleDateString("te-IN", { day: "numeric", month: "long", timeZone: TZ });
export const dateEn = (iso: string) => new Date(ymd(iso) + "T06:30:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: TZ });
export const timeEn = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });

const TODAY = clip("rel_today", "ఈ రోజు");
const YESTERDAY = clip("rel_yesterday", "నిన్న");
const DAY_BEFORE = clip("rel_day_before", "మొన్న");
const DAYS_AGO = clip("rel_days_ago", "రోజుల క్రితం");

/** Spoken relative day ("నిన్న"); the screen shows the exact date next to it. */
export function relDayParts(iso: string, today: string): Part[] {
  const d = dayDiff(ymd(iso), today);
  if (d <= 0) return [TODAY];
  if (d === 1) return [YESTERDAY];
  if (d === 2) return [DAY_BEFORE];
  return [...intParts(d), DAYS_AGO];
}
export const relDayEn = (iso: string, today: string) => {
  const d = dayDiff(ymd(iso), today);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
export const relDayTeShow = (iso: string, today: string) => `${join(relDayParts(iso, today))} (${dateTe(iso)})`;

// ---------- Fixed lines ----------

export const L = {
  askReport: fixed("ask_report", "ఏం జరిగిందో చెప్పండి.", "Tell me what is happening at the pond."),
  heardOk: fixed("ok", "సరే.", "Okay."),
  qSince: fixed("q_since", "ఎప్పటి నుంచి?", "Since when?"),
  qFeed: fixed("q_feed", "చివరిసారి ఎంత మేత వేశారు?", "How much feed did you give last time?"),
  qTested: fixed("q_tested", "ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?", "Did you test oxygen or pH?"),
  measureNow: fixed("measure_now", "దయచేసి ఇప్పుడే ఆక్సిజన్ కొలవండి. కొలిచాక విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.", "Please measure oxygen now and tell me the value, or say 'later'."),
  qReading: fixed("q_reading", "కొలత చెప్పండి. ఉదాహరణకు, ఆక్సిజన్ రెండు పాయింట్ ఎనిమిది.", "Tell me the reading, for example 'oxygen two point eight'."),
  qValueFor: fixed("q_value", "విలువ ఎంత?", "What is the value?"),
  qUnit: fixed("q_unit", "మీటర్‌లో యూనిట్ ఏమిటి? ఎం జి పర్ లీటర్ లేదా పి పి ఎం?", "Which unit does the meter show: mg/L or ppm?"),
  qParam: fixed("q_param", "ఇది ఏ కొలత? ఆక్సిజనా, పీహెచా?", "Which reading is this: oxygen or pH?"),
  needClearYes: fixed("need_clear_yes", "దయచేసి అవును లేదా కాదు అని స్పష్టంగా చెప్పండి, లేదా బటన్ నొక్కండి.", "Please say 'yes' (అవును) or 'no' (కాదు) clearly, or tap a button."),
  noted: fixed("noted", "సరే, నమోదు చేశాను.", "Okay, noted."),
  qMore: fixed("q_more", "ఇంకా ఏమైనా కొలత ఉందా?", "Any other reading?"),
  impossible: fixed("impossible", "ఈ విలువ సాధ్యం కాదు. మీటర్ చూసి మళ్ళీ చెప్పండి.", "That value is not possible. Please check the meter and say it again."),
  ambiguous: fixed("ambiguous", "సంఖ్య స్పష్టంగా లేదు. రెండు పాయింట్ ఎనిమిది లాగా, పాయింట్‌తో చెప్పండి.", "The number was not clear. Please say it with 'point', like 'two point eight'."),
  noNumber: fixed("no_number", "సంఖ్య వినబడలేదు. మళ్ళీ చెప్పండి.", "I didn't hear a number. Please say it again."),
  notHeard: fixed("not_heard", "సరిగ్గా వినబడలేదు. దయచేసి మళ్ళీ చెప్పండి.", "I couldn't hear that clearly. Please say it again."),
  notUnderstood: fixed("not_understood", "మీ మాట వినబడింది, కానీ నాకు అర్థం కాలేదు.", "I heard you, but I didn't understand."),
  exReport: fixed("ex_report", "ఉదాహరణకు, రెండో చెరువులో రొయ్యలు మేత తినడం లేదు అని చెప్పండి.", "For example, say: 'Prawns in Pond 2 are off-feed.'"),
  exPond: fixed("ex_pond", "ఉదాహరణకు, రెండో చెరువు అని చెప్పండి.", "For example, say: 'Pond 2.'"),
  exYesNo: fixed("ex_yes_no", "అవును లేదా కాదు అని చెప్పండి.", "Say 'yes' (అవును) or 'no' (కాదు)."),
  exFeeding: fixed("ex_feeding", "ఉదాహరణకు, బాగా తింటున్నాయి, లేదా ఇంకా తినడం లేదు అని చెప్పండి.", "For example, say 'eating well' (బాగా తింటున్నాయి) or 'still not eating' (ఇంకా తినడం లేదు)."),
  exReading: fixed("ex_reading", "ఉదాహరణకు, ఆక్సిజన్ రెండు పాయింట్ ఎనిమిది అని చెప్పండి.", "For example, say 'oxygen two point eight'."),
  exParam: fixed("ex_param", "ఆక్సిజన్ లేదా పీహెచ్ అని చెప్పండి.", "Say 'oxygen' or 'pH'."),
  exUnit: fixed("ex_unit", "ఎం జి పర్ లీటర్ లేదా పి పి ఎం అని చెప్పండి.", "Say 'mg per litre' or 'ppm'."),
  buttonsOffer: fixed("buttons_offer", "కింద ఉన్న బటన్ కూడా నొక్కవచ్చు.", "You can also tap a button below."),
  // the fixed refusal for any medicine, dose, treatment or disease question, decided by code before the AI is called.
  // Not recorded: the device's Telugu voice or Sarvam speaks it (no clip says this sentence yet).
  medical: unrecorded(
    "medical_refusal",
    "నేను మందులు లేదా డోసులు సూచించలేను. దయచేసి మీ టెక్నీషియన్‌ను అడగండి. నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే సహాయం చేయగలను.",
    "I can't suggest medicines or doses. Please ask your technician. I can only help with your ponds' records.",
  ),
  qSave: fixed("q_save", "ఈ వివరాలు చెరువు డైరీలో సేవ్ చేయనా?", "Shall I save these details to the pond diary?"),
  saving: fixed("saving", "సేవ్ చేస్తున్నాను.", "Saving."),
  saved: fixed("saved", "సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.", "Saved. I will check on this concern with you tomorrow.", "ok"),
  notSaved: fixed("not_saved", "సరే, సేవ్ చేయలేదు.", "Okay, not saved."),
  saveFailed: fixed("save_failed", "సేవ్ కాలేదు. మీ వివరాలు ఇక్కడే ఉన్నాయి. మళ్ళీ ప్రయత్నించనా?", "Saving failed. Your details are still here. Shall I try again?", "urgent"),
  summaryReady: fixed("summary_ready", "టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.", "A summary for your technician is ready below."),
  cancelled: fixed("cancelled", "సరే, ఆపేశాను. ఏమీ సేవ్ చేయలేదు.", "Okay, stopped. Nothing was saved."),
  recordNone: fixed("record_none", "రికార్డు లేదు", "no record"),
  reportedHead: fixed("reported_head", "మీరు చెప్పింది:", "What you reported:"),
  measuredHead: fixed("measured_head", "కొలతలు:", "What was measured:"),
  nothingMeasured: fixed("nothing_measured", "ఇంకా ఏ కొలతా లేదు.", "Nothing measured yet."),
  nextHead: fixed("next_head", "ఇప్పుడు చేయాల్సినవి:", "What to check or do next:"),
  doLow: fixed("do_low", "హెచ్చరిక: ఆక్సిజన్ నాలుగు కంటే తక్కువ ఉంది. ఇది రొయ్యలకు ప్రమాదం.", "Warning: oxygen is below 4 mg/L. This is dangerous for prawns.", "urgent"),
  doNotLow: fixed("do_not_low", "ఆక్సిజన్ నాలుగు కంటే తక్కువ లేదు.", "Oxygen is not below 4 mg/L.", "ok"),
  noReference: fixed("no_reference", "దీనికి సూచన విలువ ఇంకా సెట్ చేయలేదు.", "Reference not yet configured.", "info"),
  stepAeration: fixed("step_aeration", "ఏరేటర్లు సరిగ్గా నడుస్తున్నాయో వెంటనే చూడండి.", "Check right now that the aerators are running properly.", "urgent"),
  stepRemeasureNow: fixed("step_remeasure_now", "కొద్దిసేపట్లో ఆక్సిజన్ మళ్ళీ కొలవండి.", "Measure oxygen again shortly.", "urgent"),
  stepTechNow: fixed("step_tech_now", "వెంటనే అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌కు ఫోన్ చేయండి.", "Call a qualified aquaculture technician now.", "urgent"),
  stepRemeasure: fixed("step_remeasure", "ఈ రాత్రి, తెల్లవారుజామున ఆక్సిజన్ మళ్ళీ కొలవండి.", "Measure oxygen again tonight and early in the morning."),
  stepMeasureDo: fixed("step_measure_do", "ఆక్సిజన్ ఇంకా కొలవలేదు. వీలైనంత త్వరగా కొలవండి.", "Oxygen has not been measured yet. Measure it as soon as you can."),
  stepCheckTray: fixed("step_check_tray", "తర్వాతి మేతకు ముందు చెక్ ట్రే చూడండి.", "Look at the check tray before the next feed."),
  stepObserve: fixed("step_observe", "రొయ్యలను, నీటి రంగును గమనించి నోట్ చేయండి.", "Watch the prawns and the water colour, and note what you see."),
  stepTech: fixed("step_tech", "అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌ను సంప్రదించండి.", "Contact a qualified aquaculture technician."),
  qFuFeeding: fixed("q_fu_feeding", "ఇప్పుడు రొయ్యలు మేత బాగా తింటున్నాయా?", "Are the prawns eating well now?"),
  qFuMeasured: fixed("q_fu_measured", "కొత్తగా ఆక్సిజన్ లేదా పీహెచ్ కొలిచారా?", "Have you measured oxygen or pH again?"),
  qFuSave: fixed("q_fu_save", "ఈ ఫాలో-అప్ డైరీలో సేవ్ చేయనా?", "Shall I save this follow-up to the diary?"),
  fuClosed: fixed("fu_closed", "సేవ్ అయింది. ఈ సమస్యను ముగించాను.", "Saved. This concern is now closed.", "ok"),
  fuOpen: fixed("fu_open", "సేవ్ అయింది. సమస్య ఇంకా తెరిచే ఉంది. రేపు మళ్ళీ అడుగుతాను.", "Saved. The concern stays open; I will ask again tomorrow.", "ok"),
  fuImproved: fixed("fu_improved", "మేత మెరుగైంది.", "Feeding has improved."),
  fuNotImproved: fixed("fu_not_improved", "మేత ఇంకా మెరుగుపడలేదు.", "Feeding has not improved yet."),
  acFirst: fixed("ac_first", "టెక్నీషియన్ చెప్పిన సూచనలు ఒక్కొక్కటిగా చెప్పండి. మొదటిది ఏమిటి?", "Tell me what the technician said, one step at a time. What was the first step?"),
  acNext: fixed("ac_next", "తర్వాతి సూచన చెప్పండి.", "Tell me the next step."),
  acMedicine: fixed("ac_medicine", "ఇది మందు, మోతాదు లేదా పరిమాణం గురించి. మీ మాటల్లోనే సేవ్ చేస్తాను. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి. ఇది చెక్‌లిస్ట్‌లో రాదు.", "This is about a medicine, quantity or dose. I will save it in your exact words only. Confirm it again with your technician. It will not go on the checklist.", "info"),
  acSaved: fixed("ac_saved", "సరే, సేవ్ చేశాను.", "Okay, saved.", "ok"),
  acMore: fixed("ac_more", "టెక్నీషియన్ ఇంకా ఏమైనా చెప్పారా?", "Did the technician say anything else?"),
  acDone: fixed("ac_done", "అన్నీ సేవ్ అయ్యాయి. పనుల చెక్‌లిస్ట్ కింద ఉంది.", "All saved. The task checklist is below.", "ok"),
  acRepeat: fixed("ac_repeat", "సరే, ఆ సూచన మళ్ళీ చెప్పండి.", "Okay, please say that step again."),
  clIntro: fixed("cl_intro", "చెక్‌లిస్ట్ చూద్దాం.", "Let's go through the checklist."),
  clMarked: fixed("cl_marked", "పూర్తయినట్టు గుర్తించాను.", "Marked as done.", "ok"),
  clKept: fixed("cl_kept", "సరే, చేయాల్సిన జాబితాలో ఉంచాను.", "Okay, kept on the to-do list."),
  clEmpty: fixed("cl_empty", "చెక్‌లిస్ట్‌లో చేయాల్సిన పనులు ఏవీ లేవు.", "There are no open tasks on the checklist."),
  clDone: fixed("cl_done", "చెక్‌లిస్ట్ అయిపోయింది.", "That's the whole checklist.", "ok"),
} as const;

const DONE_Q = clip("cl_done_q", "చేశారా?");

/** Read back a technician step in the farmer's own words. */
export function techReadback(text: string): Line {
  return composed("ac_readback", `You said (your exact words, above): “${text}”. Correct?`, [YOU_SAID_ME, { te: `“${text}”` }, CORRECT_Q], `మీరు చెప్పింది: “${text}”. సరేనా?`);
}

/** Ask whether one checklist task was done. */
export function checklistAsk(text: string): Line {
  // a task saved in English is shown as itself (finale, item 6)
  const en = !/[\u0C00-\u0C7F]/.test(text) && /[A-Za-z]/.test(text) ? `“${text}”: done?` : `Done? (the task above, in the farmer's own words)`;
  return composed("cl_ask", en, [{ te: `“${text}”` }, DONE_Q], `“${text}”: చేశారా?`);
}

const ABOUT = clip("q_about", "గురించేనా?");
const WHICH_POND = clip("q_which_pond", "ఏ చెరువు?");
const OR = clip("or", "లేదా");
const HEARD = clip("i_heard", "అని విన్నాను.");
const MEASURED_NOW = clip("measured_now", "ఇప్పుడే కొలిచారు.");
const CORRECT_Q = clip("correct_q", "సరేనా?");
const RECORD = clip("record_of", "రికార్డు:");
const LAST_FEED = clip("last_feed", "చివరి మేత");
const LAST_DO = clip("last_do", "చివరి ఆక్సిజన్");
const LAST_CONCERN = clip("last_concern", "చివరి సమస్య");
const YOU_SAID = clip("you_said", "మీరు చెప్పారు:");
const YOU_SAID_ME = clip("you_said_to_me", "మీరు చెప్పింది:");

// ---------- Whole-sentence clips ----------
// The words around a number are recorded as one clip, so a sentence plays as at most three pieces
// (words, number, words) instead of one clip per word. Numbers and dates stay separate pieces.

const PONDS_WITH_CLIPS = Object.keys(POND_TE).map(Number);
const confirmPondClip = (n: number) => clip(`confirm_pond_${n}`, `${POND_TE[n]} గురించేనా?`);
const recallHeadClip = (n: number) => clip(`recall_head_${n}`, `${POND_TE[n]} రికార్డు:`);
const whichPondClip = (count: number) =>
  clip(`which_pond_${count}`, `ఏ చెరువు? ${PONDS_WITH_CLIPS.slice(0, count).map((n) => POND_TE[n]).join(" లేదా ")}?`);
const readingHeadClip = (n: number, p: Param) => clip(`cr_head_${n}_${p}`, `${POND_TE[n]} ${PARAM_TE[p]}`);
const readingTailClip = (u: Unit) =>
  u === "pH" ? clip("cr_tail_none", "ఇప్పుడే కొలిచారు. సరేనా?") : clip(`cr_tail_${UNIT_CLIP[u].replace("unit_", "")}`, `${UNIT_TE[u]}. ఇప్పుడే కొలిచారు. సరేనా?`);
const KG_CORRECT = clip("kg_correct", "కేజీలు. సరేనా?");

// Register every sentence clip up front so the recorder and the clip generator list the complete set.
for (const n of PONDS_WITH_CLIPS) {
  confirmPondClip(n);
  recallHeadClip(n);
  (Object.keys(PARAM_TE) as Param[]).forEach((p) => readingHeadClip(n, p));
}
for (let c = 2; c <= PONDS_WITH_CLIPS.length; c++) whichPondClip(c);
(Object.keys(UNIT_TE) as Unit[]).forEach((u) => readingTailClip(u));

const hasPondClip = (p: PondName) => !!POND_TE[p.number];

// ---------- Composed lines ----------

export function confirmPond(p: PondName): Line {
  const parts = hasPondClip(p) ? [confirmPondClip(p.number)] : [pondPart(p), ABOUT];
  return composed("confirm_pond", `Do you mean ${p.nameEn}?`, parts, `${join([pondPart(p)])} గురించేనా?`);
}

export function whichPond(ponds: PondName[]): Line {
  const en = `Which pond? ${ponds.map((p) => p.nameEn).join(" or ")}?`;
  // the usual farm: ponds 1..N, all with a name clip → one clip for the whole question
  const standard = ponds.length >= 2 && ponds.length <= PONDS_WITH_CLIPS.length && ponds.every((p, i) => p.number === i + 1);
  if (standard) return composed("which_pond", en, [whichPondClip(ponds.length)]);
  const parts: Part[] = [WHICH_POND];
  ponds.forEach((p, i) => {
    if (i > 0) parts.push(OR);
    parts.push(pondPart(p));
  });
  parts.push({ te: "?" });
  return composed("which_pond", en, parts);
}

export interface RecallData {
  pond: PondName;
  lastFeed: { date: string; qtyKg: number } | null;
  lastDo: { takenAt: string; value: number; unit: Unit } | null;
  lastConcern: { openedAt: string; summaryTe: string; summaryEn: string; status: string } | null;
}

/** Reads back only what is recorded. Missing items are said to be missing, never filled in. */
export function recall(d: RecallData, today: string): Line[] {
  const head = composed("recall_head", `${d.pond.nameEn} record:`, hasPondClip(d.pond) ? [recallHeadClip(d.pond.number)] : [pondPart(d.pond), RECORD], `${join([pondPart(d.pond)])} రికార్డు:`);
  const feed = d.lastFeed
    ? composed(
        "recall_feed",
        `Last feed: ${d.lastFeed.qtyKg} kg, ${relDayEn(d.lastFeed.date, today)} (${dateEn(d.lastFeed.date)}).`,
        [LAST_FEED, ...relDayParts(d.lastFeed.date, today), ...quantityParts(d.lastFeed.qtyKg), KG],
        `చివరి మేత: ${relDayTeShow(d.lastFeed.date, today)}, ${d.lastFeed.qtyKg} కేజీలు.`,
      )
    : composed("recall_feed", "Last feed: no record.", [LAST_FEED, line("record_none").parts[0]], "చివరి మేత: రికార్డు లేదు.");
  const dox = d.lastDo
    ? composed(
        "recall_do",
        `Last DO: ${d.lastDo.value} ${unitShow(shownUnit("do", d.lastDo.unit))}, ${relDayEn(d.lastDo.takenAt, today)} (${dateEn(d.lastDo.takenAt)}).`,
        [LAST_DO, ...relDayParts(d.lastDo.takenAt, today), ...digitParts(d.lastDo.value), ...unitParts(shownUnit("do", d.lastDo.unit))],
        `చివరి ఆక్సిజన్ (DO): ${relDayTeShow(d.lastDo.takenAt, today)}, ${d.lastDo.value} ${unitShow(shownUnit("do", d.lastDo.unit))}.`,
      )
    : composed("recall_do", "Last DO: no record.", [LAST_DO, line("record_none").parts[0]], "చివరి ఆక్సిజన్: రికార్డు లేదు.");
  const concern = d.lastConcern
    ? composed(
        "recall_concern",
        `Last concern, ${relDayEn(d.lastConcern.openedAt, today)} (${dateEn(d.lastConcern.openedAt)}): ${d.lastConcern.summaryEn}`,
        [LAST_CONCERN, ...relDayParts(d.lastConcern.openedAt, today), { te: d.lastConcern.summaryTe }],
        `చివరి సమస్య: ${relDayTeShow(d.lastConcern.openedAt, today)}: ${d.lastConcern.summaryTe}`,
      )
    : composed("recall_concern", "Last concern: no record.", [LAST_CONCERN, line("record_none").parts[0]], "చివరి సమస్య: రికార్డు లేదు.");
  return [head, feed, dox, concern];
}

/** "Pond 2 record:" from the recorded clip, for sentences built elsewhere. */
export function recordHead(p: PondName): Line {
  return composed("recall_head", `${p.nameEn} record:`, hasPondClip(p) ? [recallHeadClip(p.number)] : [pondPart(p), RECORD], `${join([pondPart(p)])} రికార్డు:`);
}

export function confirmFeed(kg: number): Line {
  return composed("confirm_feed", `${kg} kg. Correct?`, [...quantityParts(kg), KG_CORRECT]);
}

export function heardReading(param: Param | null, value: number): Line {
  const parts = [...(param ? [paramPart(param)] : []), ...digitParts(value), HEARD];
  return composed("heard_reading", `I heard ${param ? PARAM_EN[param] + " " : ""}${value}.`, parts);
}

export function confirmReading(p: PondName, param: Param, value: number, unit: Unit, takenAt: string): Line {
  const parts = hasPondClip(p)
    ? [readingHeadClip(p.number, param), ...digitParts(value), readingTailClip(unit)]
    : [pondPart(p), paramPart(param), ...digitParts(value), ...unitParts(unit), MEASURED_NOW, CORRECT_Q];
  return composed(
    "confirm_reading",
    `${p.nameEn}: ${PARAM_EN[param]} ${valueUnit(value, unit)}, measured now (${timeEn(takenAt)}). Correct?`,
    parts,
    `${join([pondPart(p), paramPart(param)])} ${valueUnit(value, unit)}, ఇప్పుడే కొలిచారు (${timeEn(takenAt)}). సరేనా?`,
  );
}

export function readingShow(param: Param, value: number, unit: Unit): Line {
  return composed("reading", `${PARAM_EN[param]}: ${valueUnit(value, unit)}`, [paramPart(param), ...digitParts(value), ...unitParts(unit)], `${PARAM_TE[param]}: ${valueUnit(value, unit)}`);
}

export function followupIntro(p: PondName, openedAt: string, summaryTe: string, summaryEn: string, today: string): Line {
  return composed(
    "fu_intro",
    `${p.nameEn}: ${relDayEn(openedAt, today)} (${dateEn(openedAt)}) you reported: ${summaryEn}`,
    [pondPart(p), ...relDayParts(openedAt, today), YOU_SAID, { te: summaryTe }],
    `${join([pondPart(p)])}: ${relDayTeShow(openedAt, today)} మీరు చెప్పారు: ${summaryTe}`,
  );
}

/** Said when the browser has no working speech recognition (Brave, Firefox): answer by buttons, or use Chrome. */
export function cannotListen(): Line {
  return plain(
    "cannot_listen",
    "ఈ బ్రౌజర్ మీ మాట వినలేదు. జవాబు కోసం కింద ఉన్న బటన్లు నొక్కండి. మాట్లాడి చెప్పడానికి ఈ పేజీని Chrome లో తెరవండి.",
    "This browser cannot listen to your voice. Tap the buttons below to answer, or open this page in Chrome to speak.",
    "info",
  );
}

/** A Telugu+English pair that is not spoken from a clip (farmer's own words, sample text). */
/**
 * Follow-up saved when feeding improved but oxygen was not measured: the concern stays open and is asked again
 * tomorrow. A new line with no recorded clip (a laptop with no Telugu voice shows it on screen).
 */
export function fuOpenNoDo(): Line {
  return plain(
    "fu_open_no_do",
    "సేవ్ అయింది. ఆక్సిజన్ కొలవలేదు, కాబట్టి సమస్య ఇంకా తెరిచే ఉంది. రేపు మళ్ళీ అడుగుతాను.",
    "Saved. Oxygen was not measured, so the concern stays open. I will check again tomorrow.",
    "ok",
  );
}

export function plain(id: string, te: string, en: string, tone?: Line["tone"]): Line {
  return { id, te, en, parts: [{ te }], tone };
}

/**
 * pH, the second verified rule (MPEDA BMP, optimum 7.5 to 8.3; finale, item 8): "watch" outside it, never urgent,
 * never a treatment. Fixed sentences written by code, every number in words, so code speaks every number. Like the
 * brain v2 lines they have no recorded clip yet: the device's Telugu voice or Sarvam speaks them, else they are shown.
 */
export const PH = {
  outside: () => plain("ph_outside", "పీహెచ్ ఎంపెడా సూచించిన పరిధి, ఏడు పాయింట్ ఐదు నుంచి ఎనిమిది పాయింట్ మూడు, బయట ఉంది. మీ టెక్నీషియన్‌తో నిర్ధారించుకోండి.", "pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm with your technician.", "info"),
  inside: () => plain("ph_inside", "పీహెచ్ ఎంపెడా సూచించిన పరిధి, ఏడు పాయింట్ ఐదు నుంచి ఎనిమిది పాయింట్ మూడు, లోపల ఉంది.", "pH is within MPEDA's range, 7.5 to 8.3.", "ok"),
};
