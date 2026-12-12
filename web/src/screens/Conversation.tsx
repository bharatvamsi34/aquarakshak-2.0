import { useEffect, useRef, useState, type ReactNode } from "react";
import { MEANING_LABEL } from "../../../shared/engine/aftercall.ts";
import type { ChecklistItem, Mode, Reply, Step } from "../../../shared/engine/conversation.ts";
import { TURN_RULE_EN, type CheckedTurn, type TurnRule } from "../../../shared/brain/turn.ts";
import type { Concern, PondOverview } from "../../../shared/types.ts";
import type { Ctx } from "../../../shared/engine/conversation.ts";
import { isRetry, judgeSamples } from "../conversation/judgeSamples.ts";
import { cannotListen, type Line } from "../../../shared/speech/lines.ts";
import { useConversation, type Snapshot, type Source, type Turn } from "../conversation/useConversation.ts";
import { GuidancePanel } from "../components/GuidancePanel.tsx";
import { BrainPanel, NaturalVoicePanel, REWORD_OUTCOME_EN, RETRY_HINT } from "../components/Judge.tsx";
import { ChatIcon, CloseIcon, KeyboardIcon, LogoIcon, MicIcon, PauseIcon, PencilIcon, PlayIcon, StopIcon, TapIcon } from "../components/Icons.tsx";
import { explainBrain } from "../../../shared/brain/explain.ts";
import { useJudge, useMicLang } from "../judge.ts";
import { TechChecklist } from "../components/TechChecklist.tsx";
import type { ListenFailure, Recognizer, Speaker, VoiceMode } from "../speech/types.ts";

/** Each flow's own title and colour tag at the top of the conversation (item 13). */
export const MODE_TITLE: Record<Mode, { te: string; en: string }> = {
  emergency: { te: "సమస్య చెప్పండి", en: "Report a problem" },
  ask: { te: "చెరువుల గురించి అడగండి", en: "Ask about my ponds" },
  followup: { te: "ఫాలో-అప్", en: "Follow-up check-in" },
  aftercall: { te: "టెక్నీషియన్ ఏం చెప్పారు?", en: "What the technician said" },
  checklist: { te: "చెక్‌లిస్ట్", en: "Checklist" },
  daily: { te: "ఈ రోజు వివరాలు", en: "Today's entry" },
  home: { te: "మాట్లాడండి", en: "Speak" },
};

const FAILURE_TEXT: Record<ListenFailure, { te: string; en: string }> = {
  not_allowed: {
    te: "మైక్‌కు అనుమతి లేదు. బ్రౌజర్‌లో చిరునామా పక్కన ఉన్న గుర్తు నొక్కి మైక్‌ను అనుమతించండి. అప్పటివరకు కింద టైప్ చేయవచ్చు.",
    en: "The microphone is blocked. Tap the icon next to the web address and allow the microphone. Until then, tap the sample phrases below (demo mode).",
  },
  offline: {
    te: "ఇంటర్నెట్ లేదు. మాటలు గుర్తించడానికి ఇంటర్నెట్ కావాలి. మీ డేటా సురక్షితంగా ఉంది. కింద టైప్ చేయవచ్చు.",
    en: "No internet: speech recognition needs a connection. Your saved data is safe. Demo mode is on until the connection returns.",
  },
  network: { te: "మాటల సేవ అందుబాటులో లేదు. మీ డేటా సురక్షితంగా ఉంది.", en: "The speech service could not be reached. Your saved data is safe. Demo mode is on." },
  unavailable: { te: cannotListen().te, en: cannotListen().en },
  error: { te: "మైక్ ప్రారంభం కాలేదు.", en: "The microphone could not start. Demo mode is on." },
  no_speech: { te: "వినబడలేదు.", en: "Nothing heard." },
  aborted: { te: "ఆపేశారు.", en: "Stopped." },
  busy: { te: "మైక్ సిద్ధమవుతోంది.", en: "Microphone is getting ready." },
};

const SOURCE_LABEL: Record<Source, { icon: ReactNode; te: string; en: string }> = {
  mic: { icon: <MicIcon size={14} />, te: "విన్నది", en: "heard by microphone" },
  demo: { icon: <TapIcon size={14} />, te: "నమూనా వాక్యం", en: "tapped sample phrase (demo mode), not spoken" },
  typed: { icon: <KeyboardIcon size={14} />, te: "టైప్ చేసింది", en: "typed" },
  edited: { icon: <PencilIcon size={14} />, te: "సరిచేసింది", en: "corrected by hand" },
  button: { icon: <TapIcon size={14} />, te: "బటన్", en: "tapped button" },
};

const VOICE_LABEL: Record<VoiceMode, string> = {
  clips: "Voice: recorded Telugu",
  device: "Voice: this device's Telugu voice",
  "partial-clips": "Voice: recorded Telugu for numbers and key words; read the screen for the rest",
  server: "Voice: Sarvam",
  none: "No Telugu voice on this device: please read the screen",
};

/** Judge view, mic set to English: the voice speaks each line's English. */
const VOICE_LABEL_EN: Record<VoiceMode, string> = {
  device: "Voice: English (this device's English voice)",
  server: "Voice: English (Sarvam)",
  clips: "Voice: recorded Telugu (no English voice on this device)",
  "partial-clips": "Voice: recorded Telugu for numbers and key words (no English voice on this device)",
  none: "No voice on this device: please read the screen",
};

export interface ConversationProps {
  ponds: PondOverview[];
  ctx: () => Ctx;
  recognizer: Recognizer;
  speaker: Speaker;
  mode: Mode;
  pondId: string | null;
  concern?: Concern;
  checklist?: ChecklistItem[];
  /** Ignored: every flow speaks first, then listens. */
  listenFirst?: boolean;
  /** A conversation brought back after a reload, and where to keep an unfinished one. */
  restore?: Snapshot;
  onSnapshot?: (s: Snapshot) => void;
  onSaved: () => void;
  onHome: () => void;
  onSummary: (pondId: string, diaryId: number | null) => void;
  /** Told when the conversation finishes (or is rewound before the end), so a tab change can let a finished one go. */
  onDone?: (done: boolean) => void;
  /** The AI brain is on (the server has a key), and its model. */
  brain?: boolean;
  brainModel?: string | null;
  /** Natural voice (stage three) is on on the server. */
  naturalVoice?: boolean;
  /** Brain v2 is on: the AI reads every answer, and code asks only for what is missing. */
  v2?: boolean;
}

/** Judge view, brain v2: the facts the AI found in the last answer, after code's checks, and what code set aside. */
function TurnFacts({ trace, ponds }: { trace: Reply["turnTrace"] | null; ponds: PondOverview[] }) {
  if (!trace) return null;
  const f = trace.facts as CheckedTurn | null;
  const name = (id: string | null) => ponds.find((x) => x.id === id)?.nameEn ?? null;
  const items: string[] = [];
  if (f) {
    items.push(`Kind: ${f.kind}`);
    if (f.pond) items.push(`Pond: ${name(f.pond)}`);
    if (f.symptoms.length) items.push(`Signs: ${f.symptoms.join(", ")}`);
    if (f.sinceDays !== null) items.push(`Since: ${f.sinceDays} day(s)`);
    if (f.feedKg !== null) items.push(`Feed: ${f.feedKg} kg (read back before saving)`);
    if (f.feedLeft !== null) items.push(`Feed left in tray: ${f.feedLeft ? "yes" : "no"}`);
    if (f.tested !== null) items.push(`Water tested: ${f.tested ? "yes" : "no"}`);
    for (const r of f.readings) items.push(`Reading: ${r.param ?? "?"} ${r.value}${r.time ? `, ${r.yesterday ? "yesterday " : ""}${r.time.replace("_", " ")}` : ", measured now"} (read back)`);
    if (f.yesNo) items.push(`Yes/no: ${f.yesNo}`);
    if (f.question) items.push(`Question: ${f.question.kind}${f.question.param ? `, ${f.question.param}` : ""}${f.question.ponds.length ? `, ${f.question.ponds.map(name).join(" and ")}` : ""}`);
    if (f.link) items.push(`Linking sentence: “${f.link.en}”`);
  }
  return (
    <div className="turn-facts" aria-label="What the AI found">
      <div className="turn-facts-head">{trace.by === "model" ? "What the AI found (after code's checks)" : "Read by the keyword parser"}</div>
      {items.length > 0 && (
        <ul>
          {items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {trace.rules.map((r) => (
        <div className="turn-rule" key={r}>
          {TURN_RULE_EN[r as TurnRule] ?? r}
        </div>
      ))}
    </div>
  );
}

/** Judge view: a small mark on a line the AI brain reworded, with the fixed line it replaced. */
function RewordMark({ l, judge }: { l: Line; judge: boolean }) {
  if (!judge || !l.reworded) return null;
  return (
    <span className="en reworded-mark">
      <PencilIcon size={12} className="icon inline" /> AI reworded. Fixed line: “{l.reworded.fromEn}”
    </span>
  );
}

export function Conversation(p: ConversationProps) {
  const c = useConversation(p);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // the farmer has not scrolled up to read: new messages keep the chat at its newest line
  const stick = useRef(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [typing, setTyping] = useState("");
  const [showType, setShowType] = useState(false);
  // Judge view: the sample responses open in a sheet, so the chat stays visible (item 15)
  const [samplesOpen, setSamplesOpen] = useState(false);
  const judge = useJudge();
  // Judge view's mic switch: "en" listens in English; outside Judge view always "te"
  const micLang = useMicLang().lang;
  // How the mic looks: listening (pulse), thinking (the recording is being turned into text, or saving),
  // speaking (sound waves). Display only.
  const micState = c.status === "listening" ? (c.interim === "…" ? "thinking" : "listening") : c.status === "speaking" ? "speaking" : c.status === "saving" || c.status === "understanding" ? "thinking" : "";
  // The device's voices can arrive after this screen opens (Android, right after a page load):
  // show the voice actually in use, not the one guessed before they arrived.
  const [, setVoicesTick] = useState(0);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const on = () => setVoicesTick((n) => n + 1);
    speechSynthesis.addEventListener("voiceschanged", on);
    return () => speechSynthesis.removeEventListener("voiceschanged", on);
  }, []);

  // The chat is the only part that scrolls: the pond and progress stay at the top, the answer panel at the bottom,
  // so the newest message is never under the panel. When the panel or the chat changes size, the newest line stays in view.
  const toEnd = (smooth: boolean) => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => toEnd(false));
    ro.observe(el);
    const inner = el.firstElementChild;
    if (inner) ro.observe(inner);
    if (dockRef.current) ro.observe(dockRef.current);
    return () => ro.disconnect();
  }, []);

  const s = c.reply?.session;
  const pond = p.ponds.find((x) => x.id === (s?.pondId ?? s?.candidatePondId));
  // the mode shown is the conversation's own: the Home mic (brain v2) becomes a report, a daily entry, a question
  const mode: Mode = s?.mode ?? p.mode;
  const lastFarmerId = [...c.turns].reverse().find((t) => t.who === "farmer")?.id;
  const done = s?.step === "done";
  const onDone = p.onDone;
  useEffect(() => onDone?.(done), [done, onDone]);
  // the question being asked now = the last line the app said; when a report came with a medicine request, the
  // refusal is said after the report's own question, which stays the one answered
  const lastApp = [...c.turns].reverse().find((t) => t.who === "app");
  const currentQ = lastApp && lastApp.who === "app" ? currentQuestion(lastApp.lines) : null;
  const speaking = c.status === "speaking";
  // The question is shown once: in the chat while it is being spoken (the panel shows only "speaking"), then in the
  // panel, where it is answered.
  const showCard = !!currentQ && !done && !speaking;
  // The guidance card: once it shows, its "what to do next" steps are shown there only, not again as chat lines
  // (they are still spoken) (testing, round 3, item 10).
  const guidanceShown = !!s?.guidance && (s.step === "ask_save" || s.step === "saving" || s.step === "save_retry" || done);
  const inCard = cardLineIds(guidanceShown ? s?.guidance?.next ?? [] : null);
  // Judge view: the voice stays Telugu, so the sample responses for this step are always offered (under the question),
  // tapped answers are labelled as tapped exactly as in demo mode, and the mic stays on. Telugu mode: no samples.
  const judgePhrases = judgeSamples(s?.step, judge, done, c.used, c.reply?.buttons ?? []);
  // Judge view: after "I didn't understand" / "I couldn't hear", point to the sample responses.
  const retried = judge && !done && !!lastApp && lastApp.who === "app" && lastApp === c.turns[c.turns.length - 1] && isRetry(lastApp.lines);
  // English mic: after "I couldn't hear" (English speech-to-text failed or timed out), the typing box opens
  useEffect(() => {
    if (retried && micLang === "en") setShowType(true);
  }, [retried, micLang]);
  // the hook stops any listening and speaking first, and ignores the cancelled listening session
  const sampleSay = (te: string, en: string) => c.demoSay(te, en);
  // a new message, new answers, or the question moving into the panel: the newest line lands just above the panel
  useEffect(() => {
    toEnd(true);
  }, [c.turns.length, c.reply?.buttons.length, c.interim, speaking, done]);

  const thinking = c.status === "understanding" || (micState === "thinking" && c.status === "listening");
  const statusTe = c.paused ? "ఆపాను. కొనసాగించడానికి ప్లే నొక్కండి." : thinking ? "అర్థం చేసుకుంటున్నాను…" : c.status === "listening" ? "వింటున్నాను… మాట్లాడండి" : speaking ? "చెబుతున్నాను…" : c.status === "saving" ? "సేవ్ చేస్తున్నాను…" : "మైక్ నొక్కి మాట్లాడండి";
  const statusEn = c.paused ? "Paused. Tap play to go on." : thinking ? "Understanding what you said…" : c.status === "listening" ? "Listening… tap stop when done" : speaking ? "Speaking…" : c.status === "saving" ? "Saving…" : `Tap the mic and speak ${micLang === "en" ? "English" : "Telugu"}`;

  return (
    <main className="screen convo">
      {/* fixed at the top of the chat: the flow and the pond (no step counter or progress bar: testing, item 14) */}
      <div className="convo-head">
        <div className="convo-tags">
          <span className={`mode-tag ${mode}`}>
            <span lang="te">{MODE_TITLE[mode].te}</span>
            <span className="en">{MODE_TITLE[mode].en}</span>
          </span>
        </div>
        <div className="convo-pond">
          <span className="convo-pond-name">
            {pond ? (
              <>
                <span lang="te">{pond.nameTe}</span> <span className="en">{pond.nameEn} · crop day {pond.cropDay}</span>
              </>
            ) : (
              <>
                <span lang="te">చెరువు ఇంకా ఎంచుకోలేదు</span> <span className="en">Pond not chosen yet</span>
              </>
            )}
          </span>
        </div>
      </div>

      <div className="convo-scroll" ref={scrollRef} onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
      }}>
        <div className="convo-inner">
          {judge && (
            <div className="convo-info">
              <BrainPanel info={c.brainUse ? explainBrain(c.brainUse, p.ponds, p.brainModel ?? null) : null} />
              {c.v2 && <TurnFacts trace={c.turnTrace} ponds={p.ponds} />}
              {p.brain && !c.v2 && (
                <NaturalVoicePanel
                  on={!!p.naturalVoice}
                  voice={p.speaker.speaksFreeText?.() ?? false}
                  used={c.rewords.filter((e) => e.outcome === "used").length}
                  fixed={c.rewords.filter((e) => e.outcome !== "used").length}
                  last={c.rewords.length ? REWORD_OUTCOME_EN[c.rewords[c.rewords.length - 1].outcome] : null}
                />
              )}
              <div className="voice-note en">
                {(micLang === "en" ? VOICE_LABEL_EN : VOICE_LABEL)[p.speaker.mode()]}
                {p.speaker.note?.() ? ` · last sentence: recorded Telugu (device voice error: ${p.speaker.note?.()})` : ""}
              </div>
            </div>
          )}
          {p.speaker.mode() === "none" && (
            <div className="voice-note-te" lang="te">ఈ ఫోన్‌లో తెలుగు వాయిస్ లేదు. దయచేసి స్క్రీన్ చదవండి.</div>
          )}

          {c.failure && (
            <div className="error-banner" role="alert">
              <span lang="te">{FAILURE_TEXT[c.failure].te}</span>
              <span className="en">{FAILURE_TEXT[c.failure].en}</span>
            </div>
          )}

          <div className="transcript" aria-live="polite">
            {c.turns.map((t, i) => (
              <TurnView
                key={t.id}
                turn={t}
                judge={judge}
                wordsKept={wordsKept(t, c.turns[i + 1])}
                used={usedAnswer(t, c.turns[i + 1])}
                hideIds={inCard}
                hideLine={showCard && t.id === lastApp?.id ? currentQ : null}
                editable={t.id === lastFarmerId && !done && c.status !== "saving"}
                editing={editing}
                onEdit={(text) => setEditing(text)}
                onCancelEdit={() => setEditing(null)}
                onSubmitEdit={(text) => {
                  setEditing(null);
                  c.editLast(text);
                }}
              />
            ))}
            {retried && (
              <div className="judge-retry" role="note">
                <span className="en">{RETRY_HINT}</span>
              </div>
            )}
            {c.interim && <div className="bubble farmer interim">{c.interim}…</div>}
            {guidanceShown && s?.guidance && (
              <GuidancePanel g={s.guidance} showReported={mode === "emergency"} />
            )}
            {done && pond && (mode === "aftercall" || mode === "checklist") && <TechChecklist pondId={pond.id} refreshKey={c.turns.length} />}
          </div>
          <div ref={endRef} className="convo-end" />
        </div>
      </div>

      {/* the answer panel, in this order: the question, its answers, the mic with its status, one small Type button */}
      <div className={`dock ${done ? "done" : ""} ${speaking ? "is-speaking" : ""}`} ref={dockRef}>
        {showCard && currentQ && (
          <div className={`current-q ${currentQ.tone ?? ""}`} aria-live="polite">
            <span lang="te">{currentQ.te}</span>
            <span className="en">{currentQ.en}</span>
            <RewordMark l={currentQ} judge={judge} />
          </div>
        )}
        {c.reply && c.reply.buttons.length > 0 && !done && (
          <div className={`big-buttons n${c.reply.buttons.length}`}>
            {c.reply.buttons.map((b) => (
              <button key={b.value} type="button" className={`big-btn ${b.kind ?? ""}`} onClick={() => c.tap(b.value, b.te, b.en)} disabled={c.status === "saving"}>
                <span lang="te">{b.te}</span>
                <span className="en">{b.en}</span>
              </button>
            ))}
          </div>
        )}
        {judgePhrases.length > 0 && (
          <div className="judge-samples">
            <button type="button" className="samples-open-btn" onClick={() => setSamplesOpen(true)} disabled={c.status === "saving"}>
              <ChatIcon size={18} /> <span className="en">Sample responses ({judgePhrases.length})</span>
            </button>
            {samplesOpen && (
              <div className="samples-layer" onClick={() => setSamplesOpen(false)}>
                <div className="samples-sheet" role="dialog" aria-label="Sample responses" onClick={(e) => e.stopPropagation()}>
                  <div className="samples-head">
                    <div className="judge-samples-label en">Choose a sample response to continue</div>
                    <button type="button" className="sheet-close" aria-label="Close" onClick={() => setSamplesOpen(false)}>
                      <CloseIcon size={20} />
                    </button>
                  </div>
                  <div className="judge-samples-list">
                    {judgePhrases.map((ph) => (
                      <button
                        key={ph.te}
                        type="button"
                        className="sample-answer"
                        onClick={() => {
                          setSamplesOpen(false);
                          sampleSay(ph.te, ph.en);
                        }}
                        disabled={c.status === "saving"}
                      >
                        <span className="en">{ph.en}</span>
                        <span lang="te">{ph.te}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {!done ? (
          <>
            <div className="mic-row">
              <button
                type="button"
                className={`mic-mid ${micState}`}
                onClick={c.micTap}
                disabled={c.status === "saving" || !p.recognizer.available()}
                aria-label={c.status === "listening" ? "Stop listening" : judge ? (micLang === "en" ? "Speak in English" : "Speak in Telugu") : "Speak"}
              >
                {c.status === "listening" ? <StopIcon size={20} /> : <MicIcon size={24} />}
              </button>
              <div className={`mic-status ${c.paused ? "paused" : micState}`} role="status">
                <span lang="te">{statusTe}</span>
                <span className="en">{statusEn}</span>
              </div>
              <button
                type="button"
                className={`pause-btn ${c.paused ? "on" : ""}`}
                onClick={c.paused ? c.resume : c.pause}
                disabled={c.status === "saving"}
                aria-label={c.paused ? "Resume: repeat the question and listen" : "Pause: stop the voice and the microphone"}
              >
                {c.paused ? <PlayIcon size={20} /> : <PauseIcon size={20} />}
              </button>
            </div>
            <div className="type-row">
              {showType ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    c.typed(typing);
                    setTyping("");
                  }}
                >
                  <input value={typing} onChange={(e) => setTyping(e.target.value)} placeholder={judge ? "Type here" : "ఇక్కడ టైప్ చేయండి"} aria-label="Type instead" />
                  <button type="submit">
                    <span lang="te">పంపండి</span> <span className="en">Send</span>
                  </button>
                </form>
              ) : (
                <button type="button" className="type-btn" onClick={() => setShowType(true)}>
                  <KeyboardIcon size={16} /> <span lang="te">టైప్ చేయండి</span> <span className="en">Type instead</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="done-actions">
            {s?.outcome === "saved" && pond && mode === "emergency" && (
              <button type="button" className="primary-btn" onClick={() => p.onSummary(pond.id, s.savedId)}>
                <span lang="te">టెక్నీషియన్ సారాంశం</span>
                <span className="en">Technician summary</span>
              </button>
            )}
            <button type="button" className="secondary-btn" onClick={p.onHome}>
              <span lang="te">హోమ్</span>
              <span className="en">Back to Home</span>
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

/** The question the app is asking now: its last line, or, when the last is the medicine refusal said after a
 *  report, the line before it. */
export function currentQuestion(lines: readonly Line[]): Line | null {
  const last = lines[lines.length - 1] ?? null;
  if (last?.id === "medical_refusal" && lines.length > 1) return lines[lines.length - 2];
  return last;
}

/** The gloss the app gives a farmer's answer in which it understood nothing it could act on (shared/nlu/gloss.ts). */
const NOT_UNDERSTOOD = "not understood by the app";
/** Steps where the engine keeps such an answer in the farmer's own words (the report, since when, feed with no
 *  number, the technician's steps) instead of asking again. */
const WORDS_KEPT_STEPS: Step[] = ["report", "ask_since", "ask_feed", "ac_step", "ac_more"];

/** Judge view: the answer was not understood as a number, pond or yes/no, but the app went on and kept it as said. */
export function wordsKept(t: Turn, next: Turn | undefined): boolean {
  return t.who === "farmer" && t.gloss === NOT_UNDERSTOOD && WORDS_KEPT_STEPS.includes(t.before.step) && next?.who === "app" && !isRetry(next.lines);
}

/** The ids of the chat lines the guidance card shows instead: its "what to do next" heading and steps. None when no
 *  card is shown. */
export function cardLineIds(next: readonly Line[] | null): ReadonlySet<string> {
  return new Set(next ? ["next_head", ...next.map((l) => l.id)] : []);
}

/** The app's lines that ask again because an answer could not be used. */
const ASKED_AGAIN = new Set(["not_understood", "not_heard", "ambiguous", "impossible", "need_clear_yes", "medical_refusal"]);

/**
 * Judge view: an answer the keyword reader glossed as "not understood", which the app went on to use anyway (read by
 * the AI, or kept as said). Its tag never says "not understood" then (testing, round 3, item 9).
 */
export function usedAnswer(t: Turn, next: Turn | undefined): boolean {
  return t.who === "farmer" && t.gloss === NOT_UNDERSTOOD && next?.who === "app" && next.lines.length > 0 && !next.lines.some((l) => ASKED_AGAIN.has(l.id));
}

/** Judge view only: the hand-written English meaning of a demo-data technician step, under the Telugu words. */
export function Meaning({ en }: { en: string }) {
  return (
    <span className="en meaning">
      <span className="meaning-label">{MEANING_LABEL}:</span> {en}
    </span>
  );
}

/** A line of the chat: the Telugu that is spoken and its English (Judge view: English first, the Telugu small under it). */
function LineView({ l, judge }: { l: Line; judge: boolean }) {
  return (
    <p className={`line ${l.tone ?? ""}`}>
      <span lang="te">{l.te}</span>
      <span className="en">{l.en}</span>
      {l.meaning && <Meaning en={l.meaning.en} />}
      <RewordMark l={l} judge={judge} />
    </p>
  );
}

/** The past-incident recall (AI brain), as one small card: the date line, the technician's steps as a list, then
 *  whether they helped and the confirm line. Every line is the engine's own line, word for word. */
function RecallCard({ lines, judge }: { lines: Line[]; judge: boolean }) {
  const isStep = (l: Line) => l.id === "incident_step" || l.id === "incident_medicine";
  const head = lines.filter((l) => l.id === "incident_head");
  const label = lines.filter((l) => l.id === "incident_steps_head");
  const steps = lines.filter(isStep);
  const rest = lines.filter((l) => !isStep(l) && l.id !== "incident_head" && l.id !== "incident_steps_head");
  return (
    <div className="recall-card">
      {head.map((l, i) => (
        <div key={`h${i}`} className="recall-date">
          <LineView l={l} judge={judge} />
        </div>
      ))}
      {label.map((l, i) => (
        <div key={`l${i}`} className="recall-label">
          <LineView l={l} judge={judge} />
        </div>
      ))}
      {steps.length > 0 && (
        <ol className="recall-steps">
          {steps.map((l, i) => (
            <li key={i} className={l.id === "incident_medicine" ? "medicine" : ""}>
              <LineView l={l} judge={judge} />
            </li>
          ))}
        </ol>
      )}
      {rest.map((l, i) => (
        <div key={`r${i}`} className={l.id === "incident_confirm" ? "recall-confirm" : "recall-note"}>
          <LineView l={l} judge={judge} />
        </div>
      ))}
    </div>
  );
}

/** The assistant's mark beside its messages: the app's logo, as in the top bar. */
function AppAvatar() {
  return (
    <span className="bubble-avatar" aria-hidden="true">
      <LogoIcon size={16} />
    </span>
  );
}

export function TurnView(props: {
  turn: Turn;
  /** the answer was kept in the farmer's own words (see wordsKept): its gloss says so */
  wordsKept?: boolean;
  /** the app used the answer (see usedAnswer): its gloss never says "not understood" */
  used?: boolean;
  /** lines shown in the guidance card instead (cardLineIds): not drawn again in the chat */
  hideIds?: ReadonlySet<string>;
  /** Judge view: a tapped sample response is two lines (English, Telugu) with a small "Tapped" tag, no Edit */
  judge?: boolean;
  /** the current question, shown in the card instead */
  hideLine?: Line | null;
  editable: boolean;
  editing: string | null;
  onEdit: (text: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (text: string) => void;
}) {
  const t = props.turn;
  const judge = !!props.judge;
  if (t.who === "app") {
    const shown = props.hideLine ? t.lines.filter((l) => l !== props.hideLine) : t.lines;
    const lines = props.hideIds?.size ? shown.filter((l) => !props.hideIds!.has(l.id)) : shown;
    if (lines.length === 0) return null;
    // consecutive past-incident lines become one recall card; every other line stays a line
    const groups: (Line | Line[])[] = [];
    for (const l of lines) {
      const last = groups[groups.length - 1];
      if (l.id.startsWith("incident_")) Array.isArray(last) ? last.push(l) : groups.push([l]);
      else groups.push(l);
    }
    return (
      <div className="bubble-row app">
        <AppAvatar />
        <div className="bubble app">
          {groups.map((g, i) => (Array.isArray(g) ? <RecallCard key={i} lines={g} judge={judge} /> : <LineView key={i} l={g} judge={judge} />))}
        </div>
      </div>
    );
  }
  const label = SOURCE_LABEL[t.source];
  if (judge && t.source === "demo") {
    return (
      <div className="bubble farmer src-demo tapped">
        <span className="tapped-line">
          <span className="en tapped-en">{t.gloss}</span>
          <span className="tapped-tag">Tapped</span>
        </span>
        <span className="said" lang="te">{t.text}</span>
      </div>
    );
  }
  if (props.editable && props.editing !== null) {
    return (
      <form
        className="bubble farmer editing"
        onSubmit={(e) => {
          e.preventDefault();
          props.onSubmitEdit(props.editing ?? "");
        }}
      >
        <input autoFocus value={props.editing} onChange={(e) => props.onEdit(e.target.value)} aria-label="Correct what was heard" />
        <div className="row-mini">
          <button type="submit">
            <span lang="te">ఇది వాడండి</span> <span className="en">Use this</span>
          </button>
          <button type="button" onClick={props.onCancelEdit}>
            <span lang="te">రద్దు</span> <span className="en">Cancel</span>
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className={`bubble farmer src-${t.source}`}>
      <span className="said" lang="te">{t.text}</span>
      <span className="en gloss">{props.wordsKept ? "saved in the farmer's own words" : props.used ? "used by the app" : t.gloss}</span>
      <span className="src">
        <span className="src-label">
          {label.icon}
          <span lang="te">{label.te}</span> <span className="en">{label.en}</span>
        </span>
        {props.editable && (
          <button type="button" className="edit-btn" onClick={() => props.onEdit(t.text)}>
            <PencilIcon size={14} /> <span lang="te">సరిచేయండి</span> <span className="en">Edit</span>
          </button>
        )}
      </span>
    </div>
  );
}
