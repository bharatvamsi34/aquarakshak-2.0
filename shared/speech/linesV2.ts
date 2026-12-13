// Brain v2: the new fixed sentences. Every sentence that carries a number, a pond or a date is built here by code
// from checked data; the AI never writes one. None of these says "healthy": the verdict is only ever about the
// oxygen rule (DO below 4 mg/L, MPEDA), and code decides it.

import type { Param, Unit } from "../types.ts";
import type { TimeOfDay } from "../brain/turn.ts";
import { valueUnit, composed, digitParts, intParts, kgPart, line, L, paramPart, paramTe, PARAM_EN, plain, pondPart, quantityParts, relDayEn, relDayParts, relDayTeShow, dateEn, unitParts, unitShow, type Line, type Part, type PondName } from "./lines.ts";

export const TIME_TE: Record<TimeOfDay, string> = { early_morning: "తెల్లవారుజామున", morning: "ఉదయం", afternoon: "మధ్యాహ్నం", evening: "సాయంత్రం", night: "రాత్రి" };
export const TIME_EN: Record<TimeOfDay, string> = { early_morning: "early morning", morning: "morning", afternoon: "afternoon", evening: "evening", night: "night" };

/** "ఉదయం" / "నిన్న సాయంత్రం" / "ఇప్పుడే కొలిచారు", and its English. */
export function whenTe(time: TimeOfDay | null, yesterday: boolean): string {
  if (!time) return "ఇప్పుడే కొలిచారు";
  return yesterday ? `నిన్న ${TIME_TE[time]}` : `ఈ రోజు ${TIME_TE[time]}`;
}
export function whenEn(time: TimeOfDay | null, yesterday: boolean): string {
  if (!time) return "measured now";
  return yesterday ? `yesterday ${TIME_EN[time]}` : time === "night" ? "tonight" : `this ${TIME_EN[time]}`;
}

/** The unit a reading is saved in. Oxygen is always mg/L: the app no longer asks "mg/L or ppm" (item 8). */
export function unitFor(param: Param, said: Unit | null): Unit {
  if (param === "do") return "mg/L";
  if (param === "ph") return "pH";
  if (param === "temp") return "°C";
  if (param === "salinity") return "ppt";
  return said === "ppm" ? "ppm" : "mg/L";
}

export const V = {
  /** The Home big mic, brain v2: it takes anything. */
  // the one fixed answer to a greeting or "what can you do?" at the Home mic (testing, round 4, item 4)
  homeHelp: () => plain("v2_home_help", "నేను చెరువులో సమస్యను నోట్ చేయగలను, ఈ రోజు వివరాలు సేవ్ చేయగలను, లేదా మీ చెరువుల గురించి ప్రశ్నలకు జవాబు చెప్పగలను.", "I can note a problem at a pond, save today's entry, or answer questions about your ponds."),
  homeOpen: () => plain("v2_home_open", "చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.", "Go ahead: a problem at a pond, today's entry, or any question."),
  dailyOpen: () => plain("v2_daily_open", "ఈ రోజు వివరాలు చెప్పండి. ఉదాహరణకు, రెండో చెరువులో మేత ఎంత వేశారు, ఆక్సిజన్ ఎంత.", "Tell me today's entry. For example: the feed you gave in Pond 2, and the oxygen."),
  qFeedLeft: () => plain("v2_q_feed_left", "చెక్ ట్రేలో మేత మిగిలిందా?", "Was any feed left in the check tray?"),
  qFeedToday: () => plain("v2_q_feed_today", "ఈ రోజు ఎంత మేత వేశారు?", "How much feed did you give today?"),
  qReadingToday: () => plain("v2_q_reading_today", "ఈ రోజు ఆక్సిజన్ కొలిచారా? కొలిస్తే విలువ, ఎప్పుడు కొలిచారో చెప్పండి. లేకపోతే లేదు అనండి.", "Did you measure oxygen today? If so, tell me the value and when you measured it. If not, say no."),
  qReadingWhen: () => plain("v2_q_reading", "కొలత, ఎప్పుడు కొలిచారో చెప్పండి. ఉదాహరణకు, ఉదయం ఆక్సిజన్ రెండు పాయింట్ ఎనిమిది.", "Tell me the reading and when you took it, for example 'this morning, oxygen two point eight'."),
  dailyNothing: () => plain("v2_daily_nothing", "ఏ వివరాలూ వినబడలేదు. మేత ఎంత వేశారు, లేదా ఏ కొలత తీసుకున్నారో చెప్పండి.", "I did not get any details. Tell me the feed you gave or a reading you took."),
  dailySaved: () => plain("v2_daily_saved", "సేవ్ అయింది.", "Saved.", "ok"),
  /** Verdict: a problem was reported and oxygen is 4 mg/L or more. */
  watchDo: () => plain("v2_watch_do", "ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం కాదు. కానీ మీరు సమస్య చెప్పారు, కాబట్టి జాగ్రత్తగా గమనించండి.", "Not urgent by the oxygen rule. But you reported a problem, so keep a close watch.", "info"),
  /** Verdict: no oxygen reading. */
  watchNone: () => plain("v2_watch_none", "ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి.", "There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch.", "info"),
  /** After a problem report: the other reading, once one is in (pH after oxygen, oxygen after pH). */
  qPh: () => plain("v2_q_ph", "పీహెచ్ కూడా కొలిచారా? కొలిస్తే విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.", "Did you test pH too? Tell me the value, or say 'later'."),
  qDo: () => plain("v2_q_do", "ఆక్సిజన్ కూడా కొలిచారా? కొలిస్తే విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.", "Did you test oxygen too? Tell me the value, or say 'later'."),
  /** The two readings together, before "shall I save?" (oxygen not low). Never "fine", "healthy" or "safe": a problem was reported. */
  bothInRange: () => plain("v2_both_in_range", "ఆక్సిజన్, పీహెచ్ రెండూ ఎంపెడా సూచించిన పరిధిలో ఉన్నాయి. కానీ మీరు సమస్య చెప్పారు, కాబట్టి గమనిస్తూ ఉండండి, మీ టెక్నీషియన్‌కు చెప్పండి.", "Oxygen and pH are both within MPEDA's ranges. But you reported a problem, so keep watching and tell your technician.", "info"),
  doOkPhOutside: () => plain("v2_do_ok_ph_outside", "ఆక్సిజన్ తక్కువగా లేదు. కానీ పీహెచ్ ఎంపెడా సూచించిన పరిధి, ఏడు పాయింట్ ఐదు నుంచి ఎనిమిది పాయింట్ మూడు, బయట ఉంది. మీ టెక్నీషియన్‌తో నిర్ధారించుకోండి.", "Oxygen is not low. But pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm with your technician.", "info"),
  phNotMeasured: () => plain("v2_ph_not_measured", "ఆక్సిజన్ తక్కువగా లేదు. పీహెచ్ కొలత లేదు. పీహెచ్ కూడా కొలిచి, విలువ నాకు చెప్పండి.", "Oxygen is not low. There is no pH reading: measure pH too and tell me the value.", "info"),
  /** Verdict: today's entry with a confirmed pH outside MPEDA's 7.5 to 8.3 and no low oxygen. pH is never urgent. */
  watchPh: () => plain("v2_watch_ph", "పీహెచ్ వల్ల అత్యవసరం కాదు, కానీ జాగ్రత్తగా గమనించండి.", "pH alone does not make this urgent, but keep a close watch.", "info"),
  /** Verdict: a normal entry and oxygen is 4 mg/L or more. Never "healthy". */
  calm: () => plain("v2_calm", "ఆక్సిజన్ సరిగా ఉంది, ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం ఏమీ లేదు.", "Oxygen is fine, nothing urgent by the oxygen rule.", "ok"),
  qHistory: () => plain("v2_q_history", "అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?", "Shall I read what the technician said then?"),
  toTechnician: () => plain("v2_to_tech", "సరే, టెక్నీషియన్ చెప్పింది మీ మాటల్లోనే సేవ్ చేస్తాను.", "Okay, I will save what the technician said, in your own words."),
  askWhich: () => plain("v2_ask_which", "ఏ చెరువు గురించి? చెరువు పేరు, ఏ కొలత కావాలో చెప్పండి.", "Which pond, and which reading? Please ask again with the pond and the reading."),
  askNone: () => plain("v2_ask_none", "దీనికి రికార్డు లేదు.", "There is no record for that."),
};

/** A reading read back for confirmation, with its time of day and its unit (items 8 and 9). */
export function confirmReadingV2(p: PondName, param: Param, value: number, unit: Unit, time: TimeOfDay | null, yesterday: boolean): Line {
  const when = whenTe(time, yesterday);
  return composed(
    "v2_confirm_reading",
    `${p.nameEn}: ${PARAM_EN[param]} ${valueUnit(value, unit)}, ${whenEn(time, yesterday)}. Correct?`,
    [pondPart(p), paramPart(param), ...digitParts(value), ...unitParts(unit), { te: `${when}.` }, { te: "సరేనా?" }],
    `${p.nameTe}: ${paramTe(param)} ${valueUnit(value, unit)}, ${when}. సరేనా?`,
  );
}

/** One short history line: this also happened before (item 5). The full recall waits for a clear yes. */
export function historyShort(incPond: PondName, samePond: boolean, openedAt: string, today: string): Line {
  const day = relDayParts(openedAt, today);
  // a different pond is said as "your other pond", with its name (testing, item 11)
  const head: Part[] = samePond ? [{ te: "ఇదే చెరువులో" }] : [{ te: "మీ మరో చెరువు," }, pondPart(incPond), { te: "లో" }];
  return composed(
    "v2_history",
    `This also happened ${samePond ? "in this pond" : `in your other pond, ${incPond.nameEn},`} ${relDayEn(openedAt, today)} (${dateEn(openedAt)}).`,
    [...head, ...day, { te: "కూడా ఇలా జరిగింది." }],
    `${samePond ? "ఇదే చెరువులో" : `మీ మరో చెరువు, ${incPond.nameTe}లో`} ${relDayTeShow(openedAt, today)} కూడా ఇలా జరిగింది.`,
  );
}

/** A record already holds today's value, so the app does not ask for it: it says what the record shows. */
export function recordDoToday(value: number, unit: Unit, takenAt: string, today: string): Line {
  return composed(
    "v2_record_do",
    `Today's oxygen is already in the records: ${valueUnit(value, unit)} (${relDayEn(takenAt, today)}).`,
    [{ te: "ఈ రోజు ఆక్సిజన్ రికార్డులో ఉంది:" }, ...digitParts(value), ...unitParts(unit)],
    `ఈ రోజు ఆక్సిజన్ రికార్డులో ఉంది: ${valueUnit(value, unit)}.`,
  );
}
export function recordFeedToday(kg: number): Line {
  return composed("v2_record_feed", `Today's feed is already in the records: ${kg} kg.`, [{ te: "ఈ రోజు మేత రికార్డులో ఉంది:" }, ...quantityParts(kg), kgPart()], `ఈ రోజు మేత రికార్డులో ఉంది: ${kg} కేజీలు.`);
}

export interface DailyReading { param: Param; value: number; unit: Unit; time: TimeOfDay | null; yesterday: boolean }

/** The daily entry read back once, every number in it, then "shall I save?" (item 7). */
export function dailyReadback(p: PondName, feedKg: number | null, readings: DailyReading[]): Line {
  const parts: Part[] = [pondPart(p)];
  const te: string[] = [];
  const en: string[] = [];
  if (feedKg !== null) {
    parts.push({ te: "మేత" }, ...quantityParts(feedKg), kgPart());
    te.push(`మేత ${feedKg} కేజీలు`);
    en.push(`feed ${feedKg} kg`);
  }
  for (const r of readings) {
    parts.push(paramPart(r.param), ...digitParts(r.value), ...unitParts(r.unit), { te: whenTe(r.time, r.yesterday) });
    te.push(`${paramTe(r.param)} ${valueUnit(r.value, r.unit)}, ${whenTe(r.time, r.yesterday)}`);
    en.push(`${PARAM_EN[r.param]} ${valueUnit(r.value, r.unit)}, ${whenEn(r.time, r.yesterday)}`);
  }
  parts.push({ te: "ఇది సేవ్ చేయనా?" });
  return composed("v2_daily_readback", `${p.nameEn}: ${en.join("; ")}. Shall I save this?`, parts, `${p.nameTe}: ${te.join("; ")}. ఇది సేవ్ చేయనా?`);
}

/** A comparison concludes: which pond's latest value is lower (testing, item 5). Only a fact, never a verdict. */
export function compareLower(p: PondName, param: Param, many: boolean): Line {
  return composed(
    "v2_compare_lower",
    `${PARAM_EN[param]} is ${many ? "lowest" : "lower"} in ${p.nameEn}.`,
    [pondPart(p), { te: "లో" }, paramPart(param), { te: many ? "అన్నిటికంటే తక్కువ ఉంది." : "తక్కువ ఉంది." }],
    `${p.nameTe}లో ${paramTe(param)} ${many ? "అన్నిటికంటే తక్కువ ఉంది." : "తక్కువ ఉంది."}`,
  );
}
/** The technician's advice heard as several steps: each is read back and saved on its own (item 10). */
export function techCount(n: number): Line {
  return composed("v2_tech_count", `I heard ${n} steps. I will read each one back and save it.`, [...intParts(n), { te: "సూచనలు విన్నాను. ఒక్కొక్కటి చదివి సేవ్ చేస్తాను." }], `${n} సూచనలు విన్నాను. ఒక్కొక్కటి చదివి సేవ్ చేస్తాను.`);
}

export const compareSame = () => plain("v2_compare_same", "చెరువులన్నింటిలో ఒకటే విలువ ఉంది.", "The value is the same in every pond.");

/** The urgent warning: confirmed oxygen below 4 mg/L. Given at once, before any other question. */
export const urgentLines = (): Line[] => [line(L.doLow), line(L.stepAeration), line(L.stepRemeasureNow), line(L.stepTechNow)];

export { intParts };
