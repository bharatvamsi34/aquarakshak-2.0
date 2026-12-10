import { useEffect, useRef, useState } from "react";
import type { ChecklistItem, Mode, Step } from "../../../shared/engine/conversation.ts";
import type { Concern, PondOverview } from "../../../shared/types.ts";
import type { Ctx } from "../../../shared/engine/conversation.ts";
import { DEMO_PHRASES } from "../conversation/demoPhrases.ts";
import { isRetry, judgeSamples } from "../conversation/judgeSamples.ts";
import { cannotListen, type Line } from "../../../shared/speech/lines.ts";
import { useConversation, type Source, type Turn } from "../conversation/useConversation.ts";
import { GuidancePanel } from "../components/GuidancePanel.tsx";
import { BrainPanel, NaturalVoicePanel, REWORD_OUTCOME_EN, RETRY_HINT, StepIndicator } from "../components/Judge.tsx";
import { explainBrain } from "../../../shared/brain/explain.ts";
import { useJudge } from "../judge.ts";
import { TechChecklist } from "../components/TechChecklist.tsx";
import type { ListenFailure, Recognizer, Speaker, VoiceMode } from "../speech/types.ts";

const STAGES = [
  { te: "చెప్పండి", en: "Report" },
  { te: "రికార్డు", en: "Recall" },
  { te: "ప్రశ్నలు", en: "Investigate" },
  { te: "కొలత", en: "Measure" },
  { te: "సూచన", en: "Guide" },
  { te: "సేవ్", en: "Save" },
  { te: "ఫాలో-అప్", en: "Follow up" },
];

/** The Judge view step indicator: the same seven steps, with "Investigate" shown as "Ask" so it fits at 360 px. */
const JUDGE_STAGES = STAGES.map((s) => (s.en === "Investigate" ? { ...s, en: "Ask" } : s));

function stageOf(step: Step, saved: boolean): number {
  if (saved) return 6;
  switch (step) {
    case "report": case "confirm_pond": case "ask_pond": return 0;
    case "ask_since": return 1;
    case "ask_feed": case "confirm_feed": case "ask_tested": case "fu_feeding": case "fu_measured": return 2;
    case "ask_reading": case "ask_param": case "ask_unit": case "confirm_reading": case "ask_more": return 3;
    case "ask_save": return 4;
    case "saving": case "save_retry": case "done": return 5;
    default: return 0;
  }
}

const MODE_STAGE: Record<Exclude<Mode, "emergency">, { te: string; en: string }> = {
  followup: STAGES[6],
  aftercall: { te: "టెక్నీషియన్ చెప్పింది", en: "After the technician call" },
  checklist: { te: "చెక్‌లిస్ట్", en: "Checklist" },
  ask: { te: "చెరువుల గురించి అడగండి", en: "Ask about my ponds" },
};

const FAILURE_TEXT: Record<ListenFailure, { te: string; en: string }> = {
  not_allowed: {
    te: "మైక్‌కు అనుమతి లేదు. బ్రౌజర్‌లో చిరునామా పక్కన ఉన్న గుర్తు నొక్కి మైక్‌ను అనుమతించండి. అప్పటివరకు కింద వాక్యాలు నొక్కవచ్చు.",
    en: "The microphone is blocked. Tap the icon next to the web address and allow the microphone. Until then, tap the sample phrases below (demo mode).",
  },
  offline: {
    te: "ఇంటర్నెట్ లేదు. మాటలు గుర్తించడానికి ఇంటర్నెట్ కావాలి. మీ డేటా సురక్షితంగా ఉంది. కింద వాక్యాలు నొక్కవచ్చు.",
    en: "No internet: speech recognition needs a connection. Your saved data is safe. Demo mode is on until the connection returns.",
  },
  network: { te: "మాటల సేవ అందుబాటులో లేదు. మీ డేటా సురక్షితంగా ఉంది.", en: "The speech service could not be reached. Your saved data is safe. Demo mode is on." },
  unavailable: { te: cannotListen().te, en: cannotListen().en },
  error: { te: "మైక్ ప్రారంభం కాలేదు.", en: "The microphone could not start. Demo mode is on." },
  no_speech: { te: "వినబడలేదు.", en: "Nothing heard." },
  aborted: { te: "ఆపేశారు.", en: "Stopped." },
  busy: { te: "మైక్ సిద్ధమవుతోంది.", en: "Microphone is getting ready." },
};

const SOURCE_LABEL: Record<Source, { te: string; en: string }> = {
  mic: { te: "🎤 విన్నది", en: "heard by microphone" },
  demo: { te: "👆 నమూనా వాక్యం", en: "tapped sample phrase (demo mode), not spoken" },
  typed: { te: "⌨ టైప్ చేసింది", en: "typed" },
  edited: { te: "✎ సరిచేసింది", en: "corrected by hand" },
  button: { te: "👆 బటన్", en: "tapped button" },
};

const VOICE_LABEL: Record<VoiceMode, string> = {
  clips: "Voice: recorded Telugu",
  device: "Voice: this device's Telugu voice",
  "partial-clips": "Voice: recorded Telugu for numbers and key words; read the screen for the rest",
  server: "Voice: Sarvam",
  none: "No Telugu voice on this device: please read the screen",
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
  listenFirst: boolean;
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
}

/** Judge view: a small mark on a line the AI brain reworded, with the fixed line it replaced. */
function RewordMark({ l, judge }: { l: Line; judge: boolean }) {
  if (!judge || !l.reworded) return null;
  return <span className="en reworded-mark">✎ AI reworded. Fixed line: “{l.reworded.fromEn}”</span>;
}

export function Conversation(p: ConversationProps) {
  const c = useConversation(p);
  const endRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const stagesRef = useRef<HTMLOListElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [typing, setTyping] = useState("");
  const [showType, setShowType] = useState(false);
  const judge = useJudge();
  // How the mic looks: listening (blue pulse), thinking (the recording is being turned into text, or saving),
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

  // The dock (question card, answer buttons, mic, status, Type instead) stays fixed above the bottom bar.
  // Its height goes into --dock-h so the page's scroll padding keeps the newest message just above it.
  useEffect(() => {
    const el = dockRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let last = 0;
    const set = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h === last) return;
      last = h;
      document.documentElement.style.setProperty("--dock-h", `${h}px`);
      // the dock grew (a longer question, answer buttons): keep the newest message above it, unless the farmer scrolled up
      const end = endRef.current?.getBoundingClientRect();
      if (end && end.top < window.innerHeight + 240) endRef.current?.scrollIntoView({ block: "end" });
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--dock-h");
    };
  }, []);

  const s = c.reply?.session;
  const pond = p.ponds.find((x) => x.id === (s?.pondId ?? s?.candidatePondId));
  const stage = s ? stageOf(s.step, s.outcome === "saved") : 0;
  const lastFarmerId = [...c.turns].reverse().find((t) => t.who === "farmer")?.id;
  // When the step already shows answer buttons (units, parameters, yes/no after two misses), those are the taps:
  // repeating them as demo phrases only confused the screen.
  const hasButtons = (c.reply?.buttons.length ?? 0) > 0;
  const phrases = s && c.demo && !hasButtons ? DEMO_PHRASES[s.step] ?? [] : [];
  const done = s?.step === "done";
  const onDone = p.onDone;
  useEffect(() => onDone?.(done), [done, onDone]);
  // the question being asked now = the last line the app said
  const lastApp = [...c.turns].reverse().find((t) => t.who === "app");
  const currentQ = lastApp && lastApp.who === "app" ? lastApp.lines[lastApp.lines.length - 1] : null;
  // The question is shown once, in the card: the history bubble leaves out that last line while the card shows it.
  const showCard = !!currentQ && !done;
  // Judge view: the voice stays Telugu, so the sample answers for this step are always offered (above the question
  // card), tapped answers are labelled as tapped exactly as in demo mode, and the mic stays on.
  const judgePhrases = judgeSamples(s?.step, judge, done, c.used, c.reply?.buttons ?? []);
  // Judge view: after "I didn't understand" / "I couldn't hear", point to the sample answers.
  const retried = judge && !done && !!lastApp && lastApp.who === "app" && lastApp === c.turns[c.turns.length - 1] && isRetry(lastApp.lines);
  // the hook stops any listening and speaking first, and ignores the cancelled listening session
  const sampleSay = (te: string, en: string) => c.demoSay(te, en);
  // the newest message lands just above the dock
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [c.turns.length, c.reply?.buttons.length, c.interim, c.demo, phrases.length]);
  // keep the current step visible in the one-line stage strip (it scrolls sideways at 360 px)
  useEffect(() => {
    const ol = stagesRef.current;
    const now = ol?.querySelector<HTMLElement>("li.now");
    if (ol && now) ol.scrollLeft = now.offsetLeft - (ol.clientWidth - now.offsetWidth) / 2;
  }, [stage, p.mode]);

  return (
    <main className="screen convo">
      <div className="convo-head">
        <div className="convo-pond">
          {pond ? (
            <>
              <span lang="te">{pond.nameTe}</span> <span className="en">{pond.nameEn} · crop day {pond.cropDay}</span>
            </>
          ) : (
            <>
              <span lang="te">చెరువు ఇంకా ఎంచుకోలేదు</span> <span className="en">Pond not chosen yet</span>
            </>
          )}
          {!judge && (
            <span className="stage-now" lang="te">
              {p.mode === "emergency" ? `${stage + 1}/${STAGES.length} · ${STAGES[stage].te}` : MODE_STAGE[p.mode].te}
            </span>
          )}
        </div>
        {judge && (p.mode === "emergency" || p.mode === "followup") && (
          <StepIndicator stages={JUDGE_STAGES} current={p.mode === "followup" ? JUDGE_STAGES.length - 1 : stage} />
        )}
        {judge && <BrainPanel info={c.brainUse ? explainBrain(c.brainUse, p.ponds, p.brainModel ?? null) : null} />}
        {judge && p.brain && (
          <NaturalVoicePanel
            on={!!p.naturalVoice}
            voice={p.speaker.speaksFreeText?.() ?? false}
            used={c.rewords.filter((e) => e.outcome === "used").length}
            fixed={c.rewords.filter((e) => e.outcome !== "used").length}
            last={c.rewords.length ? REWORD_OUTCOME_EN[c.rewords[c.rewords.length - 1].outcome] : null}
          />
        )}
        <ol className="stages" aria-label="Steps" ref={stagesRef}>
          {(p.mode === "emergency" ? STAGES : [MODE_STAGE[p.mode]]).map((st, i) => (
            <li key={st.en} className={p.mode !== "emergency" ? "now" : i < stage ? "past" : i === stage ? "now" : ""}>
              <span lang="te">{st.te}</span>
              <span className="en">{st.en}</span>
            </li>
          ))}
        </ol>
        {p.speaker.mode() === "none" && (
          <div className="voice-note-te" lang="te">ఈ ఫోన్‌లో తెలుగు వాయిస్ లేదు. దయచేసి స్క్రీన్ చదవండి.</div>
        )}
        <div className="voice-note en">
          {VOICE_LABEL[p.speaker.mode()]}
          {p.speaker.note?.() ? ` · last sentence: recorded Telugu (device voice error: ${p.speaker.note?.()})` : ""}
        </div>
      </div>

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
            hideLast={showCard && t.id === lastApp?.id}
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
        {s?.guidance && (s.step === "ask_save" || s.step === "saving" || s.step === "save_retry" || done) && (
          <GuidancePanel g={s.guidance} showReported={p.mode === "emergency"} />
        )}
        {done && pond && (p.mode === "aftercall" || p.mode === "checklist") && <TechChecklist pondId={pond.id} refreshKey={c.turns.length} />}
      </div>

      <div ref={endRef} className="convo-end" />

      <div className={`dock ${done ? "done" : ""}`} ref={dockRef}>
        {/* Demo mode (no microphone): the sample phrases as one compact row of chips, so the chat keeps the screen */}
        {c.demo && !judge && !done && phrases.length > 0 && (
          <div className="demo-mode" role="group" aria-label="Sample phrases (demo mode)">
            <span className="demo-label" lang="te">నమూనా వాక్యం నొక్కండి</span>
            <div className="demo-phrases">
              {phrases.map((ph) => (
                <button key={ph.te} type="button" className="demo-phrase" onClick={() => c.demoSay(ph.te, ph.en)} disabled={c.status === "saving"}>
                  <span lang="te">{ph.te}</span>
                  <span className="en">{ph.en}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {judgePhrases.length > 0 && (
          <div className="judge-samples">
            <div className="judge-samples-label en">Choose a sample answer to continue</div>
            <div className="judge-samples-list">
              {judgePhrases.map((ph) => (
                <button key={ph.te} type="button" className="sample-answer" onClick={() => sampleSay(ph.te, ph.en)} disabled={c.status === "saving"}>
                  <span lang="te">{ph.te}</span>
                  <span className="en">{ph.en}</span>
                </button>
              ))}
            </div>
          </div>
        )}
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

        {!done && judge ? (
          // Judge view: the sample answers are the main control; the mic is secondary, under them
          <div className="mic-row judge-mic">
            <div className="mic-alt">
              <button type="button" className={`mic-mid ${micState}`} onClick={c.micTap} disabled={c.status === "saving" || !p.recognizer.available()} aria-label={c.status === "listening" ? "Stop listening" : "Speak in Telugu"}>
                {c.status === "listening" ? "■" : <MicGlyph />}
              </button>
              <span className="en mic-alt-label">or speak in Telugu</span>
            </div>
            <div className={`mic-status ${micState}`} role="status">
              <span className="en">
                {(c.status === "understanding" || (micState === "thinking" && c.status === "listening")) ? "Understanding what you said…" : c.status === "listening" ? "Listening… speak now (tap ■ when done)" : c.status === "speaking" ? "Speaking…" : c.status === "saving" ? "Saving…" : "Ready"}
              </span>
              <span lang="te">
                {(c.status === "understanding" || (micState === "thinking" && c.status === "listening")) ? "అర్థం చేసుకుంటున్నాను…" : c.status === "listening" ? "వింటున్నాను… మాట్లాడండి" : c.status === "speaking" ? "చెబుతున్నాను…" : c.status === "saving" ? "సేవ్ చేస్తున్నాను…" : "సిద్ధం"}
              </span>
            </div>
          </div>
        ) : !done ? (
          <div className="mic-row">
            <button type="button" className={`mic-mid ${micState}`} onClick={c.micTap} disabled={c.status === "saving" || !p.recognizer.available()} aria-label={c.status === "listening" ? "Stop listening" : "Speak"}>
              {c.status === "listening" ? "■" : <MicGlyph />}
            </button>
            <div className={`mic-status ${micState}`} role="status">
              <span lang="te">
                {(c.status === "understanding" || (micState === "thinking" && c.status === "listening")) ? "అర్థం చేసుకుంటున్నాను…" : c.status === "listening" ? "వింటున్నాను… మాట్లాడండి" : c.status === "speaking" ? "చెబుతున్నాను…" : c.status === "saving" ? "సేవ్ చేస్తున్నాను…" : "మైక్ నొక్కి మాట్లాడండి"}
              </span>
              <span className="en">
                {(c.status === "understanding" || (micState === "thinking" && c.status === "listening")) ? "Understanding what you said…" : c.status === "listening" ? "Listening… speak now (tap ■ when done)" : c.status === "speaking" ? "Speaking…" : c.status === "saving" ? "Saving…" : "Tap the mic and speak"}
              </span>
            </div>
            {!c.demo && (
              <button type="button" className="link-btn small" onClick={() => c.setDemo(true)}>
                <span lang="te">నమూనా వాక్యాలు</span>
                <span className="en">Demo mode</span>
              </button>
            )}
          </div>
        ) : (
          <div className="done-actions">
            {s?.outcome === "saved" && pond && p.mode === "emergency" && (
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

        {!done && (
          <div className="type-row">
            {showType ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  c.typed(typing);
                  setTyping("");
                }}
              >
                <input value={typing} onChange={(e) => setTyping(e.target.value)} placeholder={judge ? "Type instead" : "ఇక్కడ టైప్ చేయండి"} aria-label="Type instead" />
                <button type="submit">
                  <span lang="te">పంపండి</span> <span className="en">Send</span>
                </button>
              </form>
            ) : (
              <button type="button" className="link-btn small" onClick={() => setShowType(true)}>
                ⌨ <span lang="te">టైప్ చేయండి</span> <span className="en">Type instead</span>
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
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

export function TurnView(props: {
  turn: Turn;
  /** the answer was kept in the farmer's own words (see wordsKept): its gloss says so */
  wordsKept?: boolean;
  /** Judge view: a tapped sample answer is two lines (English, Telugu) with a small "Tapped" tag, no Edit */
  judge?: boolean;
  /** the last line is the current question, shown in the card instead */
  hideLast?: boolean;
  editable: boolean;
  editing: string | null;
  onEdit: (text: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (text: string) => void;
}) {
  const t = props.turn;
  if (t.who === "app") {
    const lines = props.hideLast ? t.lines.slice(0, -1) : t.lines;
    if (lines.length === 0) return null;
    return (
      <div className="bubble app">
        {lines.map((l, i) => (
          <p key={i} className={`line ${l.tone ?? ""}`}>
            <span lang="te">{l.te}</span>
            <span className="en">{l.en}</span>
            <RewordMark l={l} judge={!!props.judge} />
          </p>
        ))}
      </div>
    );
  }
  const label = SOURCE_LABEL[t.source];
  if (props.judge && t.source === "demo") {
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
      <span className="en gloss">{props.wordsKept ? "saved in the farmer's own words" : t.gloss}</span>
      <span className="src">
        {label.te} <span className="en">{label.en}</span>
        {props.editable && (
          <button type="button" className="edit-btn" onClick={() => props.onEdit(t.text)}>
            ✎ <span lang="te">సరిచేయండి</span> <span className="en">Edit</span>
          </button>
        )}
      </span>
    </div>
  );
}

/** The microphone, drawn (an emoji mic is purple on some phones). */
function MicGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
