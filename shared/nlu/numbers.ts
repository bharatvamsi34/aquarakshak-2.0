// Number spotting in recognised speech. Deterministic: the same text always gives the same numbers.
// Rules learned in M0: Chrome usually returns digits ("2.8"); spoken words ("two point eight",
// "రెండు పాయింట్ ఎనిమిది") are handled too. Anything that could be read two ways is reported as ambiguous,
// so the conversation asks again instead of guessing.

import { normalize } from "./text.ts";

/** Telugu "thousand": ఐదు వేల (5000), వెయ్యి (1000). */
const TE_THOUSAND = ["వేల", "వేలు", "వెయ్యి", "వేయి"];

const WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  "సున్నా": 0, "సున్న": 0, "ఒకటి": 1, "రెండు": 2, "మూడు": 3, "నాలుగు": 4, "ఐదు": 5, "అయిదు": 5, "ఆరు": 6, "ఏడు": 7,
  "ఎనిమిది": 8, "తొమ్మిది": 9, "పది": 10, "పదకొండు": 11, "పన్నెండు": 12, "పదమూడు": 13, "పద్నాలుగు": 14,
  "పదిహేను": 15, "పదహారు": 16, "పదిహేడు": 17, "పద్దెనిమిది": 18, "పంతొమ్మిది": 19, "ఇరవై": 20, "ముప్పై": 30,
  "నలభై": 40, "యాభై": 50, "అరవై": 60, "డెబ్బై": 70, "ఎనభై": 80, "తొంభై": 90,
  "జీరో": 0, "వన్": 1, "టూ": 2, "టు": 2, "త్రీ": 3, "ఫోర్": 4, "ఫైవ్": 5, "సిక్స్": 6, "సెవెన్": 7, "ఎయిట్": 8, "నైన్": 9, "టెన్": 10,
  okati: 1, rendu: 2, moodu: 3, mudu: 3, nalugu: 4, aidu: 5, aaru: 6, edu: 7, enimidi: 8, tommidi: 9, padi: 10,
};
const POINT = new Set(["point", "పాయింట్", "పాయింటు", "దశాంశం", "dot", "poyint"]);
const HALVES: Record<string, number> = {
  "అర": 0.5, "ఒకటిన్నర": 1.5, "రెండున్నర": 2.5, "మూడున్నర": 3.5, "నాలుగున్నర": 4.5, "ఐదున్నర": 5.5, "ఆరున్నర": 6.5,
  "ఏడున్నర": 7.5, "ఎనిమిదిన్నర": 8.5, "తొమ్మిదిన్నర": 9.5, "పదిన్నర": 10.5,
};

export interface NumberToken {
  value: number;
  /** Token index of the first and last word of this number. */
  first: number;
  last: number;
  /** Has an explicit decimal point ("2.8" or "two point eight"). */
  decimal: boolean;
  kind: "digits" | "words" | "half";
}

export interface ScanResult {
  numbers: NumberToken[];
  /** Clock-like text such as "2:30". Never used as a reading. */
  clock: boolean;
  tokens: string[];
}

const has = (o: object, k: string) => Object.hasOwn(o, k);

export function scanNumbers(text: string): ScanResult {
  const toks = normalize(text).split(" ").filter(Boolean);
  const numbers: NumberToken[] = [];
  let clock = false;
  let cur: { value: number; first: number; last: number; dec: string | null } | null = null;

  const flush = () => {
    if (!cur) return;
    const decimal = cur.dec !== null && cur.dec.length > 0;
    numbers.push({ value: decimal ? Number(`${cur.value}.${cur.dec}`) : cur.value, first: cur.first, last: cur.last, decimal, kind: "words" });
    cur = null;
  };

  toks.forEach((t, i) => {
    if (/^\d+:\d+$/.test(t)) { flush(); clock = true; return; }
    if (/^\d+(\.\d+)?$/.test(t)) {
      // "2 point 8" with a digit after a spoken point
      if (cur && cur.dec !== null && /^\d$/.test(t)) { cur.dec += t; cur.last = i; return; }
      flush();
      numbers.push({ value: Number(t), first: i, last: i, decimal: t.includes("."), kind: "digits" });
      return;
    }
    if (has(HALVES, t)) { flush(); numbers.push({ value: HALVES[t], first: i, last: i, decimal: true, kind: "half" }); return; }
    if (POINT.has(t)) {
      const prev = numbers[numbers.length - 1];
      if (!cur && prev && prev.last === i - 1 && !prev.decimal && prev.kind === "digits") {
        // "2 point 8": reopen the digit number for decimals
        numbers.pop();
        cur = { value: prev.value, first: prev.first, last: i, dec: "" };
        return;
      }
      if (cur && cur.dec === null) { cur.dec = ""; cur.last = i; return; }
      flush();
      return;
    }
    // English: "two and a half" is 2.5; "a quarter" is never guessed (it adds a second number, so it is asked again)
    if (t === "half") {
      flush();
      const prev = numbers[numbers.length - 1];
      if (prev && prev.last === i - 3 && toks[i - 2] === "and" && toks[i - 1] === "a" && !prev.decimal) {
        numbers[numbers.length - 1] = { ...prev, value: prev.value + 0.5, last: i, decimal: true, kind: "half" };
      } else numbers.push({ value: 0.5, first: i, last: i, decimal: true, kind: "half" });
      return;
    }
    if (t === "quarter" || t === "quarters") { flush(); numbers.push({ value: 0.25, first: i, last: i, decimal: true, kind: "half" }); return; }
    // English: "one hundred and twenty" is 120
    if (t === "hundred" && cur && cur.dec === null && cur.value < 10) { cur.value *= 100; cur.last = i; return; }
    // "thousand" closes its number: "two thousand five hundred" becomes two numbers, so it is asked again, never guessed
    if ((t === "thousand" || TE_THOUSAND.includes(t)) && cur && cur.dec === null && cur.value < 1000) { cur.value *= 1000; cur.last = i; flush(); return; }
    // Telugu "వెయ్యి" alone is 1000 ("ఐదు వేల" is 5000, above)
    if (TE_THOUSAND.includes(t) && !cur) { numbers.push({ value: 1000, first: i, last: i, decimal: false, kind: "words" }); return; }
    if (t === "and" && cur && cur.dec === null && cur.value >= 100 && cur.value % 100 === 0) return;
    if (!has(WORDS, t)) { flush(); return; }
    const v = WORDS[t];
    if (cur && cur.dec !== null) {
      if (v < 10) { cur.dec += String(v); cur.last = i; return; }
      flush();
      cur = { value: v, first: i, last: i, dec: null };
      return;
    }
    if (cur && cur.value >= 100 && cur.value % 100 === 0 && v < 100 && cur.last >= i - 2) {
      cur.value += v;
      cur.last = i;
      return;
    }
    if (cur && cur.value >= 20 && cur.value % 10 === 0 && v < 10 && cur.last === i - 1) {
      cur.value += v;
      cur.last = i;
      return;
    }
    flush();
    cur = { value: v, first: i, last: i, dec: null };
  });
  flush();
  // A dangling "point" with no digits after it counts as no decimal.
  return { numbers, clock, tokens: toks };
}

export type ValueRead =
  | { kind: "none" }
  | { kind: "one"; value: number; decimal: boolean }
  | { kind: "ambiguous"; reason: "split_digits" | "many" | "clock"; values: number[] };

/** Interpret the numbers in a short answer that should hold exactly one value. */
export function readSingleValue(numbers: NumberToken[], clock = false): ValueRead {
  if (numbers.length === 0) return clock ? { kind: "ambiguous", reason: "clock", values: [] } : { kind: "none" };
  if (numbers.length === 1) {
    if (clock) return { kind: "ambiguous", reason: "clock", values: [numbers[0].value] };
    return { kind: "one", value: numbers[0].value, decimal: numbers[0].decimal };
  }
  const values = numbers.map((n) => n.value);
  // "రెండు ఎనిమిది" / "2 8": two single digits next to each other could mean 2.8 or 28.
  const adjacent = numbers.some((n, i) => i > 0 && n.first === numbers[i - 1].last + 1 && !n.decimal && !numbers[i - 1].decimal && n.value < 10 && numbers[i - 1].value < 10);
  return { kind: "ambiguous", reason: adjacent ? "split_digits" : "many", values };
}

export function readValue(text: string): ValueRead {
  const s = scanNumbers(text);
  return readSingleValue(s.numbers, s.clock);
}
