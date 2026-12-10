// Judge view (English) pieces: the header toggle, the "Safety rules active" strip and the step indicator.
import { MPEDA_RULE } from "../mpedaRule.ts";
import { useJudge } from "../judge.ts";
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

/** The words a judge sees in Judge view: the voice stays Telugu, so an English speaker can tap a sample answer. */
export const VOICE_NOTICE = "Voice is Telugu only, by design: this is built for Telugu-speaking farmers. Don't speak Telugu? Tap a sample answer.";
export const RETRY_HINT = "Voice is Telugu only: tap a sample answer below.";

/** Judge view only: a compact notice at the top of Home and of the conversation screen. */
export function VoiceNotice() {
  return (
    <div className="voice-notice" role="note">
      <span aria-hidden>🗣</span> <span className="en">{VOICE_NOTICE}</span>
    </div>
  );
}

/** The notice, shown only when Judge view is on. */
export function JudgeVoiceNotice() {
  return useJudge() ? <VoiceNotice /> : null;
}

/** One line by default; tap to see the rules. The verified rule is worded exactly as the warning card words it. */
export function SafetyStrip() {
  return (
    <details className="safety-strip">
      <summary>
        <span aria-hidden>🛡</span> <b>Safety rules active</b> <span className="strip-more">4 rules · tap to see</span>
      </summary>
      <ul>
        <li>Never names a disease.</li>
        <li>Never suggests a medicine or dose.</li>
        <li>Never saves an unconfirmed reading.</li>
        <li>
          One verified rule: {MPEDA_RULE.en}{" "}
          <a href={MPEDA_RULE.source.url} target="_blank" rel="noreferrer">{MPEDA_RULE.source.label}</a>
        </li>
      </ul>
    </details>
  );
}

export interface Stage {
  te: string;
  en: string;
}

/** The seven-step flow, numbered, with the current step highlighted. */
export function StepIndicator({ stages, current }: { stages: Stage[]; current: number }) {
  return (
    <div className="step-indicator" aria-label="Seven-step flow">
      <div className="step-now">
        Step {current + 1} of {stages.length}: <b>{stages[current]?.en}</b>
      </div>
      <ol>
        {stages.map((s, i) => (
          <li key={s.en} className={i < current ? "past" : i === current ? "now" : ""} aria-current={i === current ? "step" : undefined}>
            <span className="step-num">{i + 1}</span>
            <span className="en" lang="en">{s.en}</span>
            <span lang="te">{s.te}</span>
          </li>
        ))}
      </ol>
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
      <div>Only a few questions with no number, pond or medicine may be reworded; lines marked ✎ were.</div>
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
