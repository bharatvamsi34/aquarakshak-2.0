import { useEffect, useState } from "react";
import type { DiaryItem, Pond, Unit } from "../../../shared/types.ts";
import { assess, type ConfirmedReading } from "../../../shared/engine/guidance.ts";
import { SYMPTOMS } from "../../../shared/nlu/lexicon.ts";
import { api } from "../api.ts";
import { dateEn, dateTe, timeEn, timeTe } from "../format.ts";
import { isLaterDated, LaterDated } from "../components/LaterDated.tsx";
import { TechChecklist } from "../components/TechChecklist.tsx";
import { MEDICINE_FLAG, READING_SOURCE, TECH_LABEL, MEANING_LABEL } from "../../../shared/engine/aftercall.ts";
import { paramTe, shownUnit } from "../../../shared/speech/lines.ts";
import type { Param } from "../../../shared/types.ts";
import { BackButton } from "../components/BackButton.tsx";
import { AlertIcon, ChevronRightIcon, ReplyIcon } from "../components/Icons.tsx";

const PARAM_SHORT: Record<string, string> = { do: "DO", ph: "pH", temp: "Temp", salinity: "Salinity", ammonia: "Ammonia" };
// old oxygen readings saved as ppm are shown as mg/L (the same number)
const unitShow = (u: string, param?: string) => (u === "pH" ? "" : ` ${param ? shownUnit(param, u as Unit) : u}`);
const istDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

type Pair = { te: string; en: string; tone?: string | null };
const feedTe = (v: boolean | null) => (v === true ? "మేత మెరుగైంది" : v === false ? "మేత మెరుగుపడలేదు" : "—");
const feedEn = (v: boolean | null) => (v === true ? "improved" : v === false ? "not improved" : "not said");

export function Diary({ pondId, today = null, onBack, onSummary, onAsk }: { pondId: string; today?: string | null; onBack: () => void; onSummary: (diaryId: number | null) => void; onAsk?: () => void }) {
  const [data, setData] = useState<{ pond: Pond; items: DiaryItem[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.diary(pondId).then(setData, (e: Error) => setErr(e.message));
  }, [pondId]);

  const byDay = new Map<string, DiaryItem[]>();
  for (const it of data?.items ?? []) {
    const d = istDay(it.at);
    byDay.set(d, [...(byDay.get(d) ?? []), it]);
  }

  return (
    <main className="screen diary">
      <BackButton te="చెరువులు" en="Ponds" onClick={onBack} />
      {err && <div className="error-banner">{err}</div>}
      {!data && !err && <DiaryLoading />}
      {data && (
        <>
          <header className="diary-head">
            <span className="pond-num" aria-hidden>{data.pond.number}</span>
            <div>
              <h2 className="te-pair section-title">
                <span className="te" lang="te">{data.pond.nameTe}</span>
                <span className="en">{data.pond.nameEn} · pond diary</span>
              </h2>
              <p className="diary-sub">
                <span lang="te">చెరువు డైరీ · పంట రోజు {data.pond.cropDay}</span>
                <span className="en">Crop day {data.pond.cropDay}</span>
              </p>
            </div>
          </header>
          {/* one note for the whole diary, instead of a badge on every sample row */}
          {data.items.some((it) => it.isSample) && (
            <p className="sample-note te-pair" role="note">
              <span className="te" lang="te">నమూనా డేటా: ఈ చెరువులు, రికార్డులు ఉదాహరణ కోసం మాత్రమే.</span>
              <span className="en">Sample data: these ponds and records are illustrative, not a real farm.</span>
            </p>
          )}
          <div className="diary-actions">
            <button type="button" className="primary-btn summary-btn" onClick={() => onSummary(null)}>
              <span lang="te">టెక్నీషియన్ సారాంశం</span>
              <span className="en">Technician summary</span>
            </button>
            {/* only when the AI brain is on */}
            {onAsk && (
              <button type="button" className="secondary-btn ask-pond-btn" onClick={onAsk}>
                <span lang="te">ఈ చెరువు గురించి అడగండి</span> <span className="en">Ask about this pond</span>
              </button>
            )}
          </div>
          <TechChecklist pondId={pondId} />
          {[...byDay.entries()].map(([d, items]) => (
            <section key={d} className={`diary-day ${isLaterDated(d, today) ? "later" : ""}`}>
              <h3 className="day-head">
                <span lang="te">{dateTe(d + "T06:30:00Z")}</span> <span className="en">{dateEn(d + "T06:30:00Z")}</span>
                {isLaterDated(d, today) && <LaterDated />}
              </h3>
              <ul className="day-card">
                {items.map((it, i) => (
                  <li key={i} className={`entry entry-${it.kind}`}>
                    <Entry item={it} onSummary={onSummary} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </main>
  );
}

/** While the diary loads: the shape of the page, so nothing jumps when it arrives. */
function DiaryLoading() {
  return (
    <div className="diary-loading" role="status" aria-busy="true">
      <span className="sr-only">Loading the diary</span>
      <div className="sk-head">
        <span className="sk sk-circle" />
        <span className="sk-lines">
          <span className="sk sk-line w60" />
          <span className="sk sk-line w40" />
        </span>
      </div>
      <span className="sk sk-button" />
      {[3, 2].map((n, i) => (
        <div key={i} className="sk-day">
          <span className="sk sk-line w30" />
          <div className="sk-card">
            {Array.from({ length: n }, (_, j) => (
              <span key={j} className="sk sk-line w80" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Entry({ item, onSummary }: { item: DiaryItem; onSummary: (diaryId: number | null) => void }) {
  const d = item.data as Record<string, unknown>;
  switch (item.kind) {
    case "feed":
      return (
        <span className="te-pair">
          <span className="te" lang="te">మేత {String(d.qtyKg)} కేజీలు</span>
          <span className="en">Feed {String(d.qtyKg)} kg</span>
        </span>
      );
    case "reading": {
      const r = { param: d.param, value: d.value, unit: d.unit, takenAt: item.at } as ConfirmedReading;
      const st = assess(r).status;
      return (
        <span className={`te-pair reading-line ${st}`}>
          <span className="te" lang="te">
            {paramTe(r.param as Param)} {r.value}
            {unitShow(r.unit as Unit, r.param)} <small>· {timeTe(item.at)}</small>
          </span>
          <span className="reading-note" lang="te">
            {st === "low" ? "4 కంటే తక్కువ: ప్రమాదం" : st === "ok" ? "4 కంటే తక్కువ కాదు" : st === "ph_outside" ? "7.5–8.3 పరిధి బయట" : st === "ph_inside" ? "7.5–8.3 పరిధి లోపల" : "సూచన విలువ సెట్ చేయలేదు"}
            {d.source === "farmer" ? ` · ${READING_SOURCE.te}` : ""}
          </span>
          <span className="en">
            {PARAM_SHORT[r.param] ?? r.param} {r.value}
            {unitShow(r.unit as Unit, r.param)} · {timeEn(item.at)}:{" "}
            {st === "low" ? "Below 4 mg/L (MPEDA)" : st === "ok" ? "Not below 4 mg/L" : st === "ph_outside" ? "Outside 7.5–8.3 (MPEDA)" : st === "ph_inside" ? "Within 7.5–8.3 (MPEDA)" : "Reference not yet configured"}
            {d.source === "farmer" ? ` · ${READING_SOURCE.en}` : ""}
          </span>
        </span>
      );
    }
    case "concern": {
      const fus = (d.followups as Array<{ at: string; feedingImproved: boolean | null; closed: boolean }> | undefined) ?? [];
      return (
        <span className="te-pair">
          <span className="te" lang="te">సమస్య: {String(d.summaryTe)}</span>
          <span className="entry-meta" lang="te">
            {d.status === "closed" ? "ముగిసింది" : "తెరిచి ఉంది"} · {timeTe(item.at)}
          </span>
          <span className="en">
            Concern ({String(d.status)}) · {dateEn(item.at)}, {timeEn(item.at)}: {String(d.summaryEn)}
          </span>
          {fus.length > 0 && (
            <ul className="linked-followups">
              {fus.map((fu, i) => (
                <li key={i}>
                  <ReplyIcon size={14} className="icon inline" />{" "}
                  <span lang="te">ఫాలో-అప్ {dateTe(fu.at)}: {feedTe(fu.feedingImproved)}</span>{" "}
                  <span className="en">
                    Follow-up {dateEn(fu.at)}, {timeEn(fu.at)}: feeding {feedEn(fu.feedingImproved)}
                    {fu.closed ? " · concern closed" : " · still open"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </span>
      );
    }
    case "session": {
      const rep = d.report as { text: string; symptoms: string[] } | null;
      const g = d.guidance as { next: Pair[]; doLow: boolean };
      const readings = (d.readings as ConfirmedReading[]) ?? [];
      return (
        <details className="te-pair">
          <summary>
            <span className="te" lang="te">అత్యవసర నమోదు · {timeTe(item.at)} {g.doLow ? "· ఆక్సిజన్ తక్కువ" : ""}</span>
            <span className="en">
              Emergency check-in · {timeEn(item.at)} {g.doLow ? "· LOW OXYGEN" : ""}
            </span>
            <ChevronRightIcon size={16} className="icon chevron" />
          </summary>
          <div className="entry-body">
            <p className="entry-label" lang="te">మీరు చెప్పింది</p>
            <p className="en">Reported: {(rep?.symptoms ?? []).map((c) => SYMPTOMS.find((s) => s.code === c)?.en).filter(Boolean).join(", ") || "—"}</p>
            {rep?.text && <p className="farmer-words" lang="te">“{rep.text}”</p>}
            <p lang="te">కొలతలు: {readings.length ? readings.map((r) => `${paramTe(r.param)} ${r.value}${unitShow(r.unit, r.param)}`).join(", ") : "లేవు"}</p>
            <p className="en">Measured: {readings.length ? readings.map((r) => `${PARAM_SHORT[r.param]} ${r.value}${unitShow(r.unit, r.param)}`).join(", ") : "nothing"}</p>
            <p className="entry-label" lang="te">ఇచ్చిన సూచనలు</p>
            <p className="en">Next steps given:</p>
            <ol>
              {g.next.map((l, i) => (
                <li key={i}>
                  <span lang="te">{l.te}</span> <span className="en">{l.en}</span>
                </li>
              ))}
            </ol>
            <button type="button" className="secondary-btn entry-summary-btn" onClick={() => onSummary(Number(d.id))}>
              <span lang="te">ఈ నమోదుకు టెక్నీషియన్ సారాంశం</span>
              <span className="en">Technician summary for this check-in</span>
            </button>
          </div>
        </details>
      );
    }
    case "followup": {
      const readings = (d.readings as ConfirmedReading[]) ?? [];
      const improved = d.feedingImproved as boolean | null;
      const concern = d.concern as { openedAt: string; summaryTe: string; summaryEn: string } | undefined;
      return (
        <span className="te-pair">
          {concern && (
            <span className="followup-of">
              <span lang="te">{dateTe(concern.openedAt)} నాటి సమస్యకు ఫాలో-అప్: {concern.summaryTe}</span>{" "}
              <span className="en">
                Follow-up ({dateEn(item.at)}) to the concern of {dateEn(concern.openedAt)}: {concern.summaryEn}
              </span>
            </span>
          )}
          <span className="te" lang="te">
            ఫాలో-అప్: {improved === true ? "మేత మెరుగైంది" : improved === false ? "మేత మెరుగుపడలేదు" : "—"}
            {d.closed ? " · సమస్య ముగిసింది" : ""}
          </span>
          <span className="en">
            Follow-up · {timeEn(item.at)}: feeding {improved === true ? "improved" : improved === false ? "not improved" : "not said"}
            {readings.length ? ` · ${readings.map((r) => `${PARAM_SHORT[r.param]} ${r.value}${unitShow(r.unit, r.param)}`).join(", ")}` : ""}
            {d.closed ? " · concern closed" : " · concern still open"}
          </span>
        </span>
      );
    }
    case "technician": {
      return (
        <span className="te-pair">
          <span className="te" lang="te">{TECH_LABEL.te}:</span>
          <span className="en">{TECH_LABEL.en}:</span>
          <span className="farmer-words" lang="te">“{String(d.text)}”</span>
          {typeof d.meaningEn === "string" && (
            <span className="en meaning">
              <span className="meaning-label">{MEANING_LABEL}:</span> {d.meaningEn}
            </span>
          )}
          {d.kind === "medicine" && (
            <>
              <span className="entry-flag" lang="te">
                <AlertIcon size={14} className="icon inline" /> {MEDICINE_FLAG.te}
              </span>
              <span className="entry-flag en">
                <AlertIcon size={14} className="icon inline" /> Medicine/dose: confirm again with your technician
              </span>
            </>
          )}
        </span>
      );
    }
  }
}
