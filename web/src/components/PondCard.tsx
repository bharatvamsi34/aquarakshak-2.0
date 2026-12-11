import { shownUnit } from "../../../shared/speech/lines.ts";
import type { PondOverview } from "../../../shared/types.ts";
import { doStatus } from "../../../shared/safety.ts";
import { dateEn, dateTe, dayIso } from "../format.ts";
import { useJudge } from "../judge.ts";
import { isLaterDated, LaterDated } from "./LaterDated.tsx";
import { ChevronRightIcon } from "./Icons.tsx";

/** DO colour state, from the MPEDA rule in shared/safety.ts (below 4, ppm = mg/L: aeration advised). Words as well as
 *  colour. One unit on screen: mg/L, the unit the readings are shown in. */
const DO_STATE = {
  low: { te: "4 mg/L కంటే తక్కువ", en: "Below 4 mg/L" },
  ok: { te: "4 mg/L లేదా ఎక్కువ", en: "4 mg/L or more" },
} as const;

/**
 * One pond on the Ponds tab. The whole card is one button: it opens that pond's diary.
 * Name on one line, the open-concern chip under it; one row of three numbers (label, value, unit);
 * the oxygen state on its own full-width line; each date on one line, in the page's language.
 */
export function PondCard({ pond, today = null, onOpen }: { pond: PondOverview; today?: string | null; onOpen: () => void }) {
  const judge = useJudge();
  const d = pond.lastDo;
  const state = d && (d.unit === "mg/L" || d.unit === "ppm") ? doStatus(d.value, d.unit) : null;
  const date = (iso: string) => (judge ? dateEn(iso) : dateTe(iso));
  const label = (te: string, en: string) => (
    <dt>
      <span lang="te">{te}</span>
      <span className="en">{en}</span>
    </dt>
  );
  return (
    <button type="button" className="pond-card" onClick={onOpen} aria-label={`${pond.nameEn}: open diary`}>
      <div className="pond-head">
        <span className="pond-num" aria-hidden>{pond.number}</span>
        <span className="pond-name">
          <span className="te" lang="te">{pond.nameTe}</span>
          <span className="en">{pond.nameEn}</span>
        </span>
      </div>
      {pond.openConcerns > 0 && (
        <span className="concern-chip">
          <span lang="te">{pond.openConcerns} సమస్య తెరిచి ఉంది</span>
          <span className="en">{pond.openConcerns} open concern{pond.openConcerns === 1 ? "" : "s"}</span>
        </span>
      )}
      <dl className="pond-facts">
        <div>
          {label("పంట రోజు", "Crop day")}
          <dd>{pond.cropDay}</dd>
        </div>
        <div className={state ? `do-${state}` : ""}>
          {label("చివరి ఆక్సిజన్", "Last DO")}
          <dd>{d ? <>{d.value} <small>{shownUnit("do", d.unit)}</small></> : <span className="muted">—</span>}</dd>
        </div>
        <div>
          {label("చివరి మేత", "Last feed")}
          <dd>
            {pond.lastFeed ? (
              <>
                {pond.lastFeed.qtyKg}{" "}
                <small>
                  <span lang="te">కేజీ</span>
                  <span className="en">kg</span>
                </small>
              </>
            ) : (
              <span className="muted">—</span>
            )}
          </dd>
        </div>
      </dl>
      {state && (
        <div className={`do-state ${state}`}>
          <span className="dot" aria-hidden />
          <span lang="te">ఆక్సిజన్: {DO_STATE[state].te}</span>
          <span className="en">Oxygen: {DO_STATE[state].en}</span>
        </div>
      )}
      {(d || pond.lastFeed) && (
        <ul className="pond-dates">
          {d && (
            <li>
              <span className="date-line">{judge ? "Last DO" : "చివరి ఆక్సిజన్"}: {date(d.takenAt)}</span>
              {isLaterDated(d.takenAt, today) && <LaterDated short />}
            </li>
          )}
          {pond.lastFeed && (
            <li>
              <span className="date-line">{judge ? "Last feed" : "చివరి మేత"}: {date(dayIso(pond.lastFeed.date))}</span>
              {isLaterDated(pond.lastFeed.date, today) && <LaterDated short />}
            </li>
          )}
        </ul>
      )}
      <span className="pond-open">
        <span lang="te">డైరీ చూడండి</span> <span className="en">Open diary</span>
        <ChevronRightIcon size={18} className="icon chevron" />
      </span>
    </button>
  );
}
