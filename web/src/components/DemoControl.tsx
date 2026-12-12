import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useJudge } from "../judge.ts";
import type { AppConfig } from "../../../shared/types.ts";
import { dateTe, dayIso } from "../format.ts";
import { ProviderBadges } from "./Badges.tsx";
import { ArrowLeftIcon, ArrowRightIcon, CloseIcon, MicIcon, ResetIcon } from "./Icons.tsx";

const weekdayEn = (date: string) => new Date(dayIso(date)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * The demo date with a back and a forward arrow. Forward: one day ahead, any number of times. Back: one day back,
 * never earlier than the real today (disabled there). Per visitor, on the server.
 */
export function DemoDate({ today, offset, busy, onPrev, onNext }: { today: string; offset: number; busy: boolean; onPrev: () => void; onNext: () => void }) {
  return (
    <div className="demo-date" aria-label="Demo date">
      <button type="button" className="date-arrow" onClick={onPrev} disabled={busy || offset <= 0} aria-label="Back one day (not before today)">
        <ArrowLeftIcon />
      </button>
      <span className="te-pair" role="status">
        <span className="te" lang="te">డెమో తేదీ: {dateTe(dayIso(today))}</span>
        <span className="en">
          Demo date: <strong>{weekdayEn(today)}</strong>
          {offset > 0 ? ` · ${offset} day${offset === 1 ? "" : "s"} ahead` : ""}
        </span>
      </span>
      <button type="button" className="date-arrow" onClick={onNext} disabled={busy} aria-label="Forward one day">
        <ArrowRightIcon />
      </button>
    </div>
  );
}

export interface DemoControlProps {
  config: AppConfig | null;
  sarvamDown: boolean;
  busy: boolean;
  onPrevDay: () => void;
  onNextDay: () => void;
  onResetDemo: () => void;
}

/**
 * Everything for testers in one place, so Home stays clean: the sample-data note, the demo date with its arrows,
 * Reset, the speech and AI brain status, and (recorder mode only) the clip recorder link.
 * A small "Demo" chip in the top bar; tapping it opens a sheet.
 */
export function DemoControl(p: DemoControlProps) {
  const [open, setOpen] = useState(false);
  const judge = useJudge();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const offset = p.config?.dayOffset ?? 0;
  return (
    <>
      <button type="button" className={`demo-chip ${open ? "on" : ""} ${offset > 0 ? "ahead" : ""}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span lang="te">డెమో</span>
        <span className="en">Demo</span>
        {offset > 0 && <span className="demo-chip-dot" aria-label={`${offset} day${offset === 1 ? "" : "s"} ahead`}>+{offset}</span>}
      </button>
      {open &&
        createPortal(
          // on <body>, above the bottom bar; carries the Judge flag itself, since it is outside the page
          <div className={`demo-layer ${judge ? "judge" : ""}`} onClick={() => setOpen(false)}>
            <DemoSheet {...p} onClose={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}

/** The sheet's contents (also rendered on its own by the tests). */
export function DemoSheet(p: DemoControlProps & { onClose: () => void }) {
  const offset = p.config?.dayOffset ?? 0;
  return (
    <section className="demo-sheet" role="dialog" aria-label="Demo controls" onClick={(e) => e.stopPropagation()}>
      <div className="demo-sheet-head">
        <h2 className="te-pair">
          <span className="te" lang="te">డెమో నియంత్రణలు</span>
          <span className="en">Demo controls (for testing)</span>
        </h2>
        <button type="button" className="sheet-close" onClick={p.onClose} aria-label="Close">
          <CloseIcon />
        </button>
      </div>
      <p className="demo-note te-pair" role="note">
        <span className="te" lang="te">నమూనా డేటా: ఈ చెరువులు, రికార్డులు ఉదాహరణ కోసం మాత్రమే.</span>
        <span className="en">Sample data: these ponds and records are illustrative, not a real farm.</span>
      </p>
      {/* The demo date and its line are hidden from the screen (finale, item 7); the date code, its arrows and the
          follow-up logic behind them are unchanged, and Reset demo below still returns the date to today. */}
      <div className="demo-date-row" hidden>
      {p.config && <DemoDate today={p.config.today} offset={offset} busy={p.busy} onPrev={p.onPrevDay} onNext={p.onNextDay} />}
      <p className="demo-hint te-pair">
        <span className="te" lang="te">
          <ArrowLeftIcon size={14} className="icon inline" /> <ArrowRightIcon size={14} className="icon inline" /> తో తేదీ మార్చి, మరుసటి రోజు ఫాలో-అప్ చూడవచ్చు.
        </span>
        <span className="en">
          Move the date with <ArrowLeftIcon size={14} className="icon inline" /> <ArrowRightIcon size={14} className="icon inline" /> to try the next-day follow-up.
        </span>
      </p>
      </div>
      <button
        type="button"
        className="reset-btn"
        disabled={p.busy}
        onClick={() => {
          p.onClose();
          p.onResetDemo();
        }}
      >
        <ResetIcon size={18} />
        <span lang="te">డెమో రీసెట్</span> <span className="en">Reset demo</span>
      </button>
      <div className="demo-status">
        <span className="demo-status-label te-pair">
          <span className="te" lang="te">స్థితి</span>
          <span className="en">Status</span>
        </span>
        <ProviderBadges config={p.config} sarvamDown={p.sarvamDown} />
      </div>
      {p.config?.recorder && (
        <a className="link-btn small" href="#/record" onClick={p.onClose}>
          <MicIcon size={18} /> Record Telugu voice clips (one-time setup, not part of the demo)
        </a>
      )}
    </section>
  );
}
