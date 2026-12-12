// Judge view (English) pieces: the header toggle, the voice notice and the AI brain panels.
import { PencilIcon, SpeakIcon } from "./Icons.tsx";
import { useJudge, useMicLang } from "../judge.ts";
import type { BrainExplained } from "../../../shared/brain/explain.ts";

/** Small switch in the header. It shows "Judge"; its full name, read by screen readers, is "Judge view (English labels)". */
export function JudgeToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={`judge-toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <span className="judge-knob" aria-hidden />
      <span className="judge-short" aria-hidden>Judge</span>
      <span className="sr-only">Judge view (English labels)</span>
    </button>
  );
}

/** The words a judge sees in Judge view: Telugu is the main language; an English speaker can switch the mic, type or tap a sample answer. */
export const VOICE_NOTICE = "Built for Telugu-speaking farmers. Don't speak Telugu? Switch the mic to English, type in English, or tap a sample answer.";
export const RETRY_HINT = "Don't speak Telugu? Switch the mic to English, type in English, or tap a sample answer below.";

/** Judge view only: a compact notice at the top of Home and of the conversation screen. */
export function VoiceNotice() {
  return (
    <div className="voice-notice" role="note">
      <SpeakIcon size={18} /> <span className="en">{VOICE_NOTICE}</span>
    </div>
  );
}

/** The notice, shown only when Judge view is on. */
export function JudgeVoiceNotice() {
  return useJudge() ? <VoiceNotice /> : null;
}

/**
 * Judge view only: a small switch beside the mic, Telugu (the default) or English. English sends the recording to
 * Sarvam as Indian English through the same server route; everything after that is the same brain and the same checks.
 */
export function MicLangSwitch() {
  const judge = useJudge();
  const { lang, set } = useMicLang();
  if (!judge) return null;
  return (
    <div className="mic-lang en" role="radiogroup" aria-label="Microphone language">
      {(["te", "en"] as const).map((l) => (
        <button key={l} type="button" role="radio" aria-checked={lang === l} className={lang === l ? "on" : ""} onClick={() => set(l)}>
          {l === "te" ? "Telugu" : "English"}
        </button>
      ))}
    </div>
  );
}

/** What the AI understood in the last answer, and which rule decided. Display only. */
/** What happened to the last question that could have been reworded. */
export const REWORD_OUTCOME_EN: Record<"used" | "failed_checks" | "late" | "unavailable" | "no_voice", string> = {
  used: "reworded by the AI, passed every check",
  failed_checks: "the AI's rewording failed a check twice, so the fixed line was spoken",
  late: "the rewording was late (over 1.5 s), so the fixed line was spoken",
  unavailable: "the AI brain was not available, so the fixed line was spoken",
  no_voice: "this device has no Telugu voice for unrecorded lines, so the recorded fixed line was spoken",
};

/** Natural voice (stage three): on or off, and what happened to the questions it could reword. Display only. */
export function NaturalVoicePanel(p: { on: boolean; voice: boolean; used: number; fixed: number; last: string | null }) {
  return (
    <div className="brain-panel en" role="note" aria-label="Natural voice">
      <div>
        <b>Natural voice:</b>{" "}
        {!p.on ? "off (BRAIN_NATURAL_VOICE)" : p.voice ? "on" : "on, but this device can only play recorded lines, so fixed lines are used"}
        {p.on && ` · reworded ${p.used}, fixed ${p.fixed}`}
      </div>
      {p.on && p.last && (
        <div>
          <b>Last question:</b> {p.last}
        </div>
      )}
      <div>
        Only a few questions with no number, pond or medicine may be reworded; lines marked <PencilIcon size={14} className="icon inline" /> were.
      </div>
    </div>
  );
}

export function BrainPanel({ info }: { info: BrainExplained | null }) {
  if (!info) return null;
  return (
    <div className="brain-panel en" role="note" aria-label="AI brain">
      <div>
        <b>Read by:</b> {info.how}
      </div>
      {info.understood !== null && (
        <div>
          <b>AI understood:</b> {info.understood}
        </div>
      )}
      <div>
        <b>Decided by code:</b> {info.decided}
      </div>
    </div>
  );
}
