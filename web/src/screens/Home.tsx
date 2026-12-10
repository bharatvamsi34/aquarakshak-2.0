import type { ReactNode } from "react";
import type { AppConfig, Concern, PondOverview } from "../../../shared/types.ts";
import { doStatus } from "../../../shared/safety.ts";
import { Te } from "../components/Te.tsx";
import { dateEn, dateTe, dayIso } from "../format.ts";
import { isLaterDated } from "../components/LaterDated.tsx";
import { JudgeVoiceNotice } from "../components/Judge.tsx";

export interface HomeProps {
  config: AppConfig | null;
  ponds: PondOverview[];
  /** The same ponds with their latest records as of the demo date (for Today). Defaults to `ponds`. */
  pondsAsOf?: PondOverview[];
  followups: Concern[];
  selectedPondId: string | null;
  onMic: () => void;
  onAfterCall: () => void;
  onChecklist: () => void;
  /** "Ask about my ponds": only when the AI brain is on. */
  onAsk?: () => void;
  openTasks: number;
  onFollowUp: (c: Concern) => void;
  /** a conversation was left for another tab and not finished: the mic goes back to it */
  convoInProgress?: boolean;
  /** that conversation is an After the call one: "What the technician said" goes back to it too */
  afterCallInProgress?: boolean;
}

const istDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/**
 * Home is the assistant: a short greeting, one large microphone, three things to do, then Today and Needs attention.
 * Demo tools live in the Demo control in the top bar, never here.
 */
export function Home(p: HomeProps) {
  const today = p.config?.today ?? null;
  const attention = needsAttention(p.followups, p.ponds, today);
  return (
    <main className="screen home">
      <JudgeVoiceNotice />

      <section className="hello">
        <Te as="h1" te="నమస్కారం" en="Hello" className="hello-title" />
        <Te te="మీ చెరువులో ఏం జరిగినా నాతో మాట్లాడండి." en="Tell me anything about your ponds." className="hello-sub" />
      </section>

      <section className="mic-zone">
        {p.convoInProgress && (
          <Te te="మాట్లాడుతున్న సంభాషణ ఆగి ఉంది. మైక్ నొక్కితే అక్కడే కొనసాగుతుంది." en="A conversation is paused. Tap the mic to continue it where you left off." className="convo-paused" />
        )}
        <button type="button" className="mic-big" onClick={p.onMic} aria-label={p.convoInProgress ? "Continue the conversation" : "Tap and speak"}>
          <MicIcon />
        </button>
        <Te te="నొక్కి మాట్లాడండి" en="Tap and speak" className="mic-caption" />
        <Te te="ఉదా: “రెండో చెరువులో రొయ్యలు మేత తినడం లేదు”" en="e.g. “Prawns in Pond 2 are off-feed”" className="mic-hint" />
      </section>

      <section className="actions" aria-label="What would you like to do?">
        <ActionCard icon={<AlertIcon />} te="సమస్య చెప్పండి" en="Report a problem" subTe="చెరువులో ఏం జరిగిందో చెప్పండి" subEn="Say what is happening in a pond" onClick={p.onMic} />
        <ActionCard
          icon={<AskIcon />}
          te="చెరువుల గురించి అడగండి"
          en="Ask about my ponds"
          subTe={p.onAsk ? "గత సమస్యలు, కొలతలు, సలహాలు" : "ఏఐ సహాయం ఆన్‌లో ఉన్నప్పుడు మాత్రమే"}
          subEn={p.onAsk ? "Past problems, readings and advice" : "Only when the AI brain is on"}
          onClick={p.onAsk}
        />
        <ActionCard
          icon={<PhoneIcon />}
          te="టెక్నీషియన్ ఏం చెప్పారు?"
          en="What the technician said"
          subTe="ఫోన్‌లో చెప్పిన సలహా సేవ్ చేయండి"
          subEn="Save the advice from the phone call"
          onClick={p.afterCallInProgress ? p.onMic : p.onAfterCall}
        />
      </section>

      <section className="today" aria-label="Today">
        <div className="today-head">
          <Te as="h2" te="ఈ రోజు" en="Today" className="section-title" />
          {today && <Te te={dateTe(dayIso(today))} en={dateEn(dayIso(today))} className="demo-date-line" />}
        </div>
        <ul className="today-ponds">
          {(p.pondsAsOf ?? p.ponds).map((pond) => (
            <TodayPond key={pond.id} pond={pond} />
          ))}
        </ul>
        {/* shown only once the chosen pond has a checklist */}
        {p.selectedPondId && p.openTasks > 0 && (
          <button type="button" className="checklist-card" onClick={p.onChecklist}>
            <span lang="te">✓ చెక్‌లిస్ట్ ({p.openTasks})</span>
            <span className="en">Tick tasks by voice</span>
          </button>
        )}
      </section>

      {/* Needs attention: one card per pond with a follow-up due */}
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
                        te="ఇది ఈ రోజే చెప్పారు. రేపటి ఫాలో-అప్ చూడటానికి పైన డెమో తెరిచి, తేదీలో → బాణం నొక్కండి."
                        en="Reported today. To try the next-day check-in, open Demo and tap the → arrow on the demo date at the top."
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
    </main>
  );
}

function ActionCard(p: { icon: ReactNode; te: string; en: string; subTe: string; subEn: string; onClick?: () => void }) {
  return (
    <button type="button" className="action-card" onClick={p.onClick} disabled={!p.onClick}>
      <span className="action-icon" aria-hidden>{p.icon}</span>
      <span className="action-text">
        <span className="action-title">
          <span lang="te">{p.te}</span>
          <span className="en">{p.en}</span>
        </span>
        <span className="action-sub">
          <span lang="te">{p.subTe}</span>
          <span className="en">{p.subEn}</span>
        </span>
      </span>
      <span className="chevron" aria-hidden>›</span>
    </button>
  );
}

/** One line per pond: number, name, crop day, and the oxygen state from its latest reading (MPEDA: below 4 ppm). */
function TodayPond({ pond }: { pond: PondOverview }) {
  const d = pond.lastDo;
  const state = d && (d.unit === "mg/L" || d.unit === "ppm") ? doStatus(d.value, d.unit) : null;
  return (
    <li className="today-pond">
      <span className="pond-num" aria-hidden>{pond.number}</span>
      <span className="today-pond-name">
        <span lang="te">{pond.nameTe}</span>
        <span className="en">{pond.nameEn}</span>
        <span className="today-meta">
          <span lang="te">పంట రోజు {pond.cropDay}</span>
          <span className="en">Crop day {pond.cropDay}</span>
          {d ? (
            <span className={`today-do ${state ?? ""}`}>
              <span className="dot" aria-hidden />
              <span lang="te">ఆక్సిజన్</span>
              <span className="en">DO</span> {d.value} <small>{d.unit}</small>
            </span>
          ) : (
            <span className="today-do none">
              <span lang="te">DO లేదు</span>
              <span className="en">No DO yet</span>
            </span>
          )}
        </span>
      </span>
    </li>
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
    <svg viewBox="0 0 24 24" width="52" height="52" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const AlertIcon = () => (
  <Icon>
    <path d="M12 3 2.5 20h19L12 3z" />
    <path d="M12 10v4M12 17.5v.01" />
  </Icon>
);
const AskIcon = () => (
  <Icon>
    <path d="M4 5h16v11H9l-5 4V5z" />
    <path d="M10 9.2a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.3M12 14.2v.01" />
  </Icon>
);
const PhoneIcon = () => (
  <Icon>
    <path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 3 5a2 2 0 0 1 2-2z" />
  </Icon>
);
