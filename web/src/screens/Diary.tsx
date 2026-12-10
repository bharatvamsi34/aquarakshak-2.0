import { useEffect, useState } from "react";
import type { DiaryItem, Pond, Unit } from "../../../shared/types.ts";
import { assess, type ConfirmedReading } from "../../../shared/engine/guidance.ts";
import { SYMPTOMS } from "../../../shared/nlu/lexicon.ts";
import { api } from "../api.ts";
import { dateEn, dateTe, timeEn } from "../format.ts";
import { isLaterDated, LaterDated } from "../components/LaterDated.tsx";
import { SampleBadge } from "../components/Badges.tsx";
import { TechChecklist } from "../components/TechChecklist.tsx";
import { READING_SOURCE, TECH_LABEL } from "../../../shared/engine/aftercall.ts";

const PARAM_SHORT: Record<string, string> = { do: "DO", ph: "pH", temp: "Temp", salinity: "Salinity", ammonia: "Ammonia" };
const unitShow = (u: string) => (u === "pH" ? "" : ` ${u}`);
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
      <button type="button" className="link-btn" onClick={onBack}>
        ← <span lang="te">చెరువులు</span> <span className="en">Ponds</span>
      </button>
      {err && <div className="error-banner">{err}</div>}
      {data && (
        <>
          <h2 className="te-pair section-title">
            <span className="te" lang="te">{data.pond.nameTe}: చెరువు డైరీ</span>
            <span className="en">{data.pond.nameEn} · pond diary · crop day {data.pond.cropDay}</span>
          </h2>
          <button type="button" className="primary-btn" onClick={() => onSummary(null)}>
            <span lang="te">టెక్నీషియన్ సారాంశం</span>
            <span className="en">Technician summary</span>
          </button>
          {/* only when the AI brain is on */}
          {onAsk && (
            <button type="button" className="link-btn" onClick={onAsk}>
              <span lang="te">❓ ఈ చెరువు గురించి అడగండి</span> <span className="en">Ask about this pond</span>
            </button>
          )}
          <TechChecklist pondId={pondId} />
          {[...byDay.entries()].map(([d, items]) => (
            <section key={d} className={`diary-day ${isLaterDated(d, today) ? "later" : ""}`}>
              <h3>
                <span lang="te">{dateTe(d + "T06:30:00Z")}</span> <span className="en">{dateEn(d + "T06:30:00Z")}</span>
                {isLaterDated(d, today) && <LaterDated />}
              </h3>
              <ul>
                {items.map((it, i) => (
                  <li key={i} className={`entry entry-${it.kind}`}>
                    <Entry item={it} onSummary={onSummary} />
                    {it.isSample && <SampleBadge />}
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
          <span className="te">
            {PARAM_SHORT[r.param] ?? r.param} {r.value}
            {unitShow(r.unit as Unit)} <small>· {timeEn(item.at)}</small>
          </span>
          <span className="en">
            {st === "low" ? "Below 4 mg/L (MPEDA)" : st === "ok" ? "Not below 4 mg/L" : "Reference not yet configured"}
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
          <span className="en">
            Concern ({String(d.status)}) · {dateEn(item.at)}, {timeEn(item.at)}: {String(d.summaryEn)}
          </span>
          {fus.length > 0 && (
            <ul className="linked-followups">
              {fus.map((fu, i) => (
                <li key={i}>
                  <span lang="te">↳ ఫాలో-అప్ {dateTe(fu.at)}: {feedTe(fu.feedingImproved)}</span>{" "}
                  <span className="en">
                    ↳ Follow-up {dateEn(fu.at)}, {timeEn(fu.at)}: feeding {feedEn(fu.feedingImproved)}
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
            <span className="te" lang="te">అత్యవసర నమోదు {g.doLow ? "· ఆక్సిజన్ తక్కువ" : ""}</span>
            <span className="en">
              Emergency check-in · {timeEn(item.at)} {g.doLow ? "· LOW OXYGEN" : ""}
            </span>
          </summary>
          <div className="entry-body">
            <p className="en">Reported: {(rep?.symptoms ?? []).map((c) => SYMPTOMS.find((s) => s.code === c)?.en).filter(Boolean).join(", ") || "—"}</p>
            {rep?.text && <p lang="te">“{rep.text}”</p>}
            <p className="en">Measured: {readings.length ? readings.map((r) => `${PARAM_SHORT[r.param]} ${r.value}${unitShow(r.unit)}`).join(", ") : "nothing"}</p>
            <p className="en">Next steps given:</p>
            <ol>
              {g.next.map((l, i) => (
                <li key={i}>
                  <span lang="te">{l.te}</span> <span className="en">{l.en}</span>
                </li>
              ))}
            </ol>
            <button type="button" className="link-btn small" onClick={() => onSummary(Number(d.id))}>Technician summary for this check-in →</button>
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
            {readings.length ? ` · ${readings.map((r) => `${PARAM_SHORT[r.param]} ${r.value}${unitShow(r.unit)}`).join(", ")}` : ""}
            {d.closed ? " · concern closed" : " · concern still open"}
          </span>
        </span>
      );
    }
    case "technician": {
      return (
        <span className="te-pair">
          <span className="te" lang="te">{TECH_LABEL.te}: “{String(d.text)}”</span>
          <span className="en">{TECH_LABEL.en}{d.kind === "medicine" ? " · medicine/dose: confirm again with your technician" : ""}</span>
        </span>
      );
    }
  }
}
