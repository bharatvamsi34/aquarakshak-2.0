// Judge view (English): English large with the Telugu small underneath, plus three things a judge cannot
// otherwise see (the step indicator, the safety rules, and which rule fired on a warning).
// Display only: the voice stays Telugu, demo mode is untouched, and nothing goes to the server.
// Remembered per anonymous visitor, in this browser's local storage.

import { createContext, useContext, useState } from "react";
import { visitorId } from "./visitor.ts";

export const judgeKey = (visitor: string) => `aquarakshak.judge.${visitor}`;

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
const storage = (): Store | null => {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
};

/** Off unless this visitor turned it on. Telugu stays the default page. */
export function loadJudge(store: Store | null = storage(), visitor = visitorId()): boolean {
  try {
    return store?.getItem(judgeKey(visitor)) === "1";
  } catch {
    return false;
  }
}

export function saveJudge(on: boolean, store: Store | null = storage(), visitor = visitorId()): void {
  try {
    store?.setItem(judgeKey(visitor), on ? "1" : "0");
  } catch {
    // storage blocked: the toggle still works for this page
  }
}

export function useJudgeToggle(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => loadJudge());
  return [
    on,
    (v: boolean) => {
      saveJudge(v);
      setOn(v);
    },
  ];
}

export const JudgeContext = createContext(false);
export const useJudge = () => useContext(JudgeContext);

// ---------- the mic's language (Judge view only) ----------

/** Judge view's mic switch: Telugu (the default) or English. Outside Judge view the mic is always Telugu. */
export type MicLang = "te" | "en";
export const micLangKey = (visitor: string) => `aquarakshak.miclang.${visitor}`;

/** Telugu unless this visitor chose English. */
export function loadMicLang(store: Store | null = storage(), visitor = visitorId()): MicLang {
  try {
    return store?.getItem(micLangKey(visitor)) === "en" ? "en" : "te";
  } catch {
    return "te";
  }
}

export function saveMicLang(lang: MicLang, store: Store | null = storage(), visitor = visitorId()): void {
  try {
    store?.setItem(micLangKey(visitor), lang);
  } catch {
    // storage blocked: the switch still works for this page
  }
}

export function useMicLangToggle(): [MicLang, (l: MicLang) => void] {
  const [lang, setLang] = useState<MicLang>(() => loadMicLang());
  return [
    lang,
    (l: MicLang) => {
      saveMicLang(l);
      setLang(l);
    },
  ];
}

/** The language the mic listens in: English only when Judge view is on and English was chosen. */
export const effectiveMicLang = (judge: boolean, lang: MicLang): MicLang => (judge && lang === "en" ? "en" : "te");

export const MicLangContext = createContext<{ lang: MicLang; set: (l: MicLang) => void }>({ lang: "te", set: () => {} });
/** The mic's language now: Telugu outside Judge view, whatever was chosen. */
export const useMicLang = () => {
  const judge = useJudge();
  const c = useContext(MicLangContext);
  return { lang: effectiveMicLang(judge, c.lang), set: c.set };
};
