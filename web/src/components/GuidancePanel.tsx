import type { Guidance } from "../../../shared/engine/guidance.ts";
import type { Line } from "../../../shared/speech/lines.ts";
import { MPEDA_PH_RULE, MPEDA_RULE } from "../mpedaRule.ts";
import { useJudge } from "../judge.ts";
import { timeEn, timeTe } from "../format.ts";
import { READING_SOURCE } from "../../../shared/engine/aftercall.ts";
import { L, line, shownUnit } from "../../../shared/speech/lines.ts";
import { AlertIcon, CheckIcon } from "./Icons.tsx";

type Pair = Pick<Line, "te" | "en" | "tone">;

/** The three parts of the guidance, kept visibly separate: reported, measured, next. MPEDA's recommended
 *  range and AquaRakshak's own urgent label are shown as two separate things. */
export function GuidancePanel({ g, showReported = true }: { g: Pick<Guidance, "reported" | "measured" | "next" | "doLow"> & { measuredLines?: Pair[] }; showReported?: boolean }) {
  const judge = useJudge();
  const low = g.measured.find((r) => r.status === "low");
  const safe = !g.doLow && g.measured.some((r) => r.param === "do" && r.status === "ok");
  const safeLine = line(L.doNotLow);
  return (
    <section className="guidance" aria-label="Guidance">
      {g.doLow && low && (
        <div className="urgent-banner" role="alert">
          <AlertIcon size={22} className="icon banner-icon" />
          <span className="label-kind">
            <span lang="te">ఆక్వారక్షక్ హెచ్చరిక</span>
            <span className="en">AquaRakshak urgent label</span>
          </span>
          <strong lang="te">ఆక్సిజన్ తక్కువ: వెంటనే చర్య తీసుకోండి</strong>
          <span className="en">Low oxygen: act now</span>
          <span className="en">
            Your reading {low.value} {shownUnit(low.param, low.unit)} is below MPEDA's 4 ppm, so AquaRakshak marks it urgent.
          </span>
          {judge && (
            <span className="rule-fired">
              Rule fired: the dissolved oxygen rule, one of the two verified rules (MPEDA). Why: the confirmed reading {low.value} {shownUnit(low.param, low.unit)} is below 4 ppm (ppm = mg/L).
            </span>
          )}
        </div>
      )}
      {safe && (
        <div className="safe-banner" role="status">
          <CheckIcon size={22} className="icon banner-icon" />
          <strong lang="te">{safeLine.te}</strong>
          <span className="en">{safeLine.en}</span>
        </div>
      )}
      {showReported && (
        <div className="g-card g-reported">
          <h3><span lang="te">మీరు చెప్పింది</span> <span className="en">Reported by the farmer</span></h3>
          {g.reported.length ? <PairList items={g.reported} /> : <p className="en">Nothing reported.</p>}
        </div>
      )}
      <div className="g-card g-measured">
        <h3><span lang="te">కొలతలు</span> <span className="en">Readings: {READING_SOURCE.en}</span></h3>
        {g.measured.length === 0 ? (
          <p><span lang="te">ఇంకా ఏ కొలతా లేదు.</span> <span className="en">Nothing measured yet.</span></p>
        ) : (
          <ul className="readings">
            {g.measured.map((r, i) => (
              <li key={i} className={`reading reading-${r.status}`}>
                <span className="r-main">
                  {judge ? (r.param === "do" ? "DO" : r.param === "ph" ? "pH" : r.param) : r.param === "do" ? "ఆక్సిజన్" : r.param === "ph" ? "పీహెచ్" : r.param} <b>{r.value}</b> {r.unit === "pH" ? "" : shownUnit(r.param, r.unit)}
                  <small> · {judge ? timeEn(r.takenAt) : timeTe(r.takenAt)}</small>
                </span>
                {r.status === "low" && (
                  <span className="r-status">
                    <span lang="te">4 కంటే తక్కువ: ప్రమాదం</span> <span className="en">Below 4 mg/L · AquaRakshak: urgent</span>
                  </span>
                )}
                {r.status === "ok" && (
                  <span className="r-status">
                    <span lang="te">4 కంటే తక్కువ కాదు</span> <span className="en">Not below 4 mg/L</span>
                  </span>
                )}
                {r.status === "ph_outside" && (
                  <span className="r-status">
                    <span lang="te">7.5–8.3 పరిధి బయట</span> <span className="en">Outside MPEDA's 7.5–8.3 · AquaRakshak: watch, confirm with your technician</span>
                  </span>
                )}
                {r.status === "ph_inside" && (
                  <span className="r-status">
                    <span lang="te">7.5–8.3 పరిధి లోపల</span> <span className="en">Within MPEDA's 7.5–8.3</span>
                  </span>
                )}
                {r.status === "no_reference" && (
                  <span className="r-status">
                    <span lang="te">సూచన విలువ సెట్ చేయలేదు</span> <span className="en">Reference not yet configured</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {g.measured.some((r) => r.param === "do") && (
          <div className="mpeda-box" aria-label="MPEDA recommendation">
            <span className="label-kind">
              <span lang="te">ఎంపెడా సిఫారసు</span>
              <span className="en">MPEDA recommendation</span>
            </span>
            <span lang="te">{MPEDA_RULE.te}</span>
            <span className="en">{MPEDA_RULE.en}</span>
            <a href={MPEDA_RULE.source.url} target="_blank" rel="noreferrer">
              <span lang="te">మూలం: ఎంపెడా మంచి నిర్వహణ పద్ధతులు</span>
              <span className="en">{MPEDA_RULE.source.label}</span>
            </a>
          </div>
        )}
        {g.measured.some((r) => r.param === "ph") && (
          <div className="mpeda-box mpeda-ph" aria-label="MPEDA pH recommendation">
            <span className="label-kind">
              <span lang="te">ఎంపెడా సిఫారసు</span>
              <span className="en">MPEDA recommendation</span>
            </span>
            <span lang="te">{MPEDA_PH_RULE.te}</span>
            <span className="en">{MPEDA_PH_RULE.en}</span>
            <a href={MPEDA_PH_RULE.source.url} target="_blank" rel="noreferrer">
              <span lang="te">మూలం: ఎంపెడా మంచి నిర్వహణ పద్ధతులు</span>
              <span className="en">{MPEDA_PH_RULE.source.label}</span>
            </a>
          </div>
        )}
      </div>
      <div className={`g-card g-next ${g.doLow ? "urgent" : ""}`}>
        <h3><span lang="te">ఇప్పుడు చేయాల్సినవి</span> <span className="en">What to check or do next</span></h3>
        <ol>
          {g.next.map((l, i) => (
            <li key={i} className={l.tone === "urgent" ? "urgent" : ""}>
              <span lang="te">{l.te}</span>
              <span className="en">{l.en}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function PairList({ items }: { items: Pair[] }) {
  return (
    <ul className="pairs">
      {items.map((l, i) => (
        <li key={i}>
          <span lang="te">{l.te}</span>
          <span className="en">{l.en}</span>
        </li>
      ))}
    </ul>
  );
}
