import type { AppConfig, Concern, PondOverview } from "../../../shared/types.ts";
import { Te } from "../components/Te.tsx";
import { dateEn, dateTe, dayIso } from "../format.ts";
import { isLaterDated } from "../components/LaterDated.tsx";
import { JudgeVoiceNotice } from "../components/Judge.tsx";

export interface HomeProps {
  config: AppConfig | null;
  ponds: PondOverview[];
  followups: Concern[];
  selectedPondId: string | null;
  onMic: () => void;
  onAfterCall: () => void;
  onChecklist: () => void;
  /** "Ask about my ponds": only when the AI brain is on. */
  onAsk?: () => void;
  openTasks: number;
  onFollowUp: (c: Concern) => void;
  onResetDemo: () => void;
  onNextDay: () => void;
  onPrevDay: () => void;
  busy: boolean;
  /** a conversation was left for another tab and not finished: the mic goes back to it */
  convoInProgress?: boolean;
}

const istDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const weekdayEn = (date: string) => new Date(dayIso(date)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * The demo date, always visible at the top, with a back and a forward arrow. Forward: one day ahead, any number
 * of times. Back: one day back, never earlier than the real today (disabled there). Per visitor, on the server.
 */
function DemoDate({ today, offset, busy, onPrev, onNext }: { today: string; offset: number; busy: boolean; onPrev: () => void; onNext: () => void }) {
  return (
    <div className="demo-date" aria-label="Demo date">
      <button type="button" className="date-arrow" onClick={onPrev} disabled={busy || offset <= 0} aria-label="Back one day (not before today)">
        ←
      </button>
      <span className="te-pair" role="status">
        <span className="te" lang="te">డెమో తేదీ: {dateTe(dayIso(today))}</span>
        <span className="en">
          Demo date: <strong>{weekdayEn(today)}</strong>
          {offset > 0 ? ` · ${offset} day${offset === 1 ? "" : "s"} ahead` : ""}
        </span>
      </span>
      <button type="button" className="date-arrow" onClick={onNext} disabled={busy} aria-label="Forward one day">
        →
      </button>
    </div>
  );
}

export function Home(p: HomeProps) {
  const today = p.config?.today ?? null;
  const attention = needsAttention(p.followups, p.ponds, today);
  return (
    <main className="screen home">
      <JudgeVoiceNotice />
      {today && <DemoDate today={today} offset={p.config?.dayOffset ?? 0} busy={p.busy} onPrev={p.onPrevDay} onNext={p.onNextDay} />}
      <section className="mic-zone">
        {p.convoInProgress && (
          <Te te="మాట్లాడుతున్న సంభాషణ ఆగి ఉంది. మైక్ నొక్కితే అక్కడే కొనసాగుతుంది." en="A conversation is paused. Tap the mic to continue it where you left off." className="convo-paused" />
        )}
        <button type="button" className="mic-big" onClick={p.onMic} aria-label={p.convoInProgress ? "Continue the conversation" : "Tap and speak"}>
          <MicIcon />
        </button>
        <Te te="నొక్కి మాట్లాడండి" en="Tap and speak" className="mic-caption" />
        <Te
          te="ఉదా: “రెండో చెరువులో రొయ్యలు మేత తినడం లేదు”"
          en="e.g. “Prawns in Pond 2 are off-feed”"
          className="mic-hint"
        />
      </section>

      {/* Needs attention: one card per pond with a follow-up due, directly under the microphone */}
      <section className={`attention ${attention.length ? "" : "clear"}`} aria-label="Needs attention">
        <h2 className="section-title attention-title">
          <span className="te-pair">
            <span className="te" lang="te">గమనించాల్సినవి</span>
            <span className="en">Needs attention</span>
          </span>
          {attention.length > 0 && <span className="count-badge" aria-label={`${attention.length} due`}>{attention.length}</span>}
        </h2>
        {attention.length === 0 ? (
          <Te te="అన్నీ బాగున్నాయి: ఈ రోజు అడగాల్సిన ఫాలో-అప్ లేదు." en="All clear: no follow-up due today." className="all-clear" />
        ) : (
          <ul className="followups">
            {attention.map(({ pond, concern: c, sameDay }) => (
              <li key={c.pondId}>
                <div className="followup-card">
                  <div className="followup-pond">
                    {pond && <span className="pond-num" aria-hidden>{pond.number}</span>}
                    <Te te={pond?.nameTe ?? c.pondId} en={pond?.nameEn ?? c.pondId} />
                  </div>
                  <Te te={c.summaryTe} en={`${c.summaryEn} · reported ${dateEn(c.openedAt)}`} className="followup-text" />
                  {sameDay && (
                    <div className="followup-hint">
                      <Te
                        te="ఇది ఈ రోజే చెప్పారు. రేపటి ఫాలో-అప్ చూడటానికి పైన డెమో తేదీలో → బాణం నొక్కండి."
                        en="Reported today. To try the next-day check-in, tap the → arrow on the demo date at the top."
                      />
                    </div>
                  )}
                  {/* reported on the demo date itself: not due yet, so only the hint above, no Check in now */}
                  {!sameDay && (
                    <button type="button" className="primary-btn checkin-btn" onClick={() => p.onFollowUp(c)}>
                      <span lang="te">ఇప్పుడు అడగండి</span> <span className="en">Check in now</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="row secondary-row">
        {p.onAsk && (
          <button type="button" onClick={p.onAsk}>
            <span lang="te">❓ చెరువుల గురించి అడగండి</span>
            <span className="en">Ask about my ponds</span>
          </button>
        )}
        <button type="button" onClick={p.onAfterCall}>
          <span lang="te">📞 టెక్నీషియన్ ఏం చెప్పారు?</span>
          <span className="en">After the technician call</span>
        </button>
        {/* shown only once the chosen pond has a checklist */}
        {p.selectedPondId && p.openTasks > 0 && (
          <button type="button" onClick={p.onChecklist}>
            <span lang="te">✓ చెక్‌లిస్ట్ ({p.openTasks})</span>
            <span className="en">Tick tasks by voice</span>
          </button>
        )}
      </section>

      <section className="demo-tools" aria-label="Demo tools">
        <h2 className="section-title">
          <span className="te-pair">
            <span className="te" lang="te">డెమో సాధనాలు</span>
            <span className="en">Demo tools (for testing)</span>
          </span>
        </h2>
        <Te
          te="డెమో తేదీని మార్చడానికి పైన ఉన్న ← → బాణాలు నొక్కండి. రీసెట్ నమూనా డేటాను, తేదీని మొదటికి తెస్తుంది."
          en="To change the demo date, use the ← → arrows at the top. Reset puts the sample data and the date back."
          className="demo-tools-note"
        />
        <button type="button" className="reset-btn" onClick={p.onResetDemo} disabled={p.busy}>
          <span lang="te">↺ డెమో రీసెట్</span> <span className="en">Reset demo</span>
        </button>
        {p.config?.recorder && (
          <a className="link-btn small" href="#/record">🎙 Record Telugu voice clips (one-time setup, not part of the demo)</a>
        )}
      </section>
    </main>
  );
}

export interface Attention {
  pond: PondOverview | undefined;
  concern: Concern;
  /** reported on the demo date itself: shown with a hint to move the date forward */
  sameDay: boolean;
}

/**
 * One card per pond with an open follow-up, in pond order. A follow-up reported after the selected demo date
 * (the date was moved back) is not due, so it is left out here; it stays marked later-dated in the pond's diary.
 * When a pond has more than one, the most recently reported one is asked about.
 */
export function needsAttention(followups: Concern[], ponds: PondOverview[], today: string | null): Attention[] {
  const byPond = new Map<string, Concern>();
  for (const c of followups) {
    if (isLaterDated(c.openedAt, today)) continue;
    const had = byPond.get(c.pondId);
    if (!had || c.openedAt > had.openedAt) byPond.set(c.pondId, c);
  }
  const num = (id: string) => ponds.find((x) => x.id === id)?.number ?? 99;
  return [...byPond.values()]
    .sort((x, y) => num(x.pondId) - num(y.pondId))
    .map((c) => ({ pond: ponds.find((x) => x.id === c.pondId), concern: c, sameDay: today !== null && istDay(c.openedAt) === today }));
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="56" height="56" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
