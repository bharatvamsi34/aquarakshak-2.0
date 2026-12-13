import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useJudge } from "../judge.ts";
import type { AppConfig } from "../../../shared/types.ts";
import { dateTe, dayIso } from "../format.ts";
import { ProviderBadges } from "./Badges.tsx";
import { ArrowLeftIcon, ArrowRightIcon, CloseIcon, InfoIcon, MicIcon, ResetIcon } from "./Icons.tsx";
import { DO_RANGE, MPEDA_SOURCE, PH_RANGE, PLANNED_RANGES } from "../../../shared/safety.ts";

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
 * "Info" in the top bar (సమాచారం in Telugu): opens the "About this app" sheet with the sample-data note, the rules
 * the app uses, the planned ones, the source, the speech and AI brain status, (recorder mode only) the clip recorder
 * link, and Reset demo at the very bottom. The hidden demo date row stays in the sheet (finale, item 7).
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
        <InfoIcon size={18} />
        <span lang="te">సమాచారం</span>
        <span className="en">Info</span>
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

/** One rule row: the parameter, what the app does, and a small tag (Live or Planned). */
function RuleRow({ te, en, tag }: { te: string; en: string; tag: "live" | "planned" }) {
  return (
    <li className="rule-row">
      <span className="te-pair">
        <span className="te" lang="te">{te}</span>
        <span className="en">{en}</span>
      </span>
      <span className={`rule-tag ${tag}`}>
        {tag === "live" ? <><span lang="te">అమలులో</span><span className="en">Live</span></> : <><span lang="te">ప్రణాళికలో</span><span className="en">Planned</span></>}
      </span>
    </li>
  );
}

const { salinity: sal, alkalinity: alk } = PLANNED_RANGES;

/** The sheet's contents (also rendered on its own by the tests). Title and close stay put; the body scrolls. */
export function DemoSheet(p: DemoControlProps & { onClose: () => void }) {
  const offset = p.config?.dayOffset ?? 0;
  return (
    <section className="demo-sheet" role="dialog" aria-label="About this app" onClick={(e) => e.stopPropagation()}>
      <div className="demo-sheet-head">
        <h2 className="te-pair">
          <span className="te" lang="te">ఈ యాప్ గురించి</span>
          <span className="en">About this app</span>
        </h2>
        <button type="button" className="sheet-close" onClick={p.onClose} aria-label="Close">
          <CloseIcon />
        </button>
      </div>
      <div className="demo-sheet-body">
      <p className="demo-note te-pair" role="note">
        <span className="te" lang="te">నమూనా డేటా: ఈ చెరువులు, రికార్డులు ఉదాహరణ కోసం మాత్రమే.</span>
        <span className="en">Sample data: these ponds and records are illustrative, not a real farm.</span>
      </p>
      <div className="about-section" aria-label="Rules live in this app">
        <h3 className="te-pair">
          <span className="te" lang="te">ఈ యాప్‌లో పనిచేస్తున్న నియమాలు</span>
          <span className="en">Rules live in this app</span>
        </h3>
        <ul className="rule-list">
          <RuleRow
            tag="live"
            te={`కరిగిన ఆక్సిజన్: ${DO_RANGE.min} నుంచి ${DO_RANGE.max} ppm ఉండాలి. ${DO_RANGE.min} కంటే తక్కువైతే యాప్ హెచ్చరిస్తుంది.`}
            en={`Dissolved oxygen: ${DO_RANGE.min} to ${DO_RANGE.max} ppm recommended, the app warns below ${DO_RANGE.min}.`}
          />
          <RuleRow
            tag="live"
            te={`పీహెచ్: ${PH_RANGE.min} నుంచి ${PH_RANGE.max} ఉండాలి. ఈ పరిధి బయట ఉంటే, జాగ్రత్తగా గమనించమని యాప్ చెబుతుంది.`}
            en={`pH: ${PH_RANGE.min} to ${PH_RANGE.max} recommended, the app says watch outside this range.`}
          />
        </ul>
      </div>
      <div className="about-section" aria-label="Coming next">
        <h3 className="te-pair">
          <span className="te" lang="te">త్వరలో</span>
          <span className="en">Coming next</span>
        </h3>
        <ul className="rule-list">
          <RuleRow tag="planned" te={`లవణీయత: ${sal.min} నుంచి ${sal.max} ${sal.unit}`} en={`Salinity: ${sal.min} to ${sal.max} ${sal.unit}`} />
          <RuleRow tag="planned" te={`మొత్తం క్షారత: ${alk.min} నుంచి ${alk.max} ${alk.unit}`} en={`Total alkalinity: ${alk.min} to ${alk.max} ${alk.unit}`} />
        </ul>
        <p className="about-more te-pair">
          <span className="te" lang="te">మరిన్ని నియమాలు ఎంపెడా నుంచి తీసుకుంటాం. నిపుణుల సమీక్ష తర్వాతే అవి అమలులోకి వస్తాయి.</span>
          <span className="en">More rules are sourced from MPEDA and will go live only after an expert's review.</span>
        </p>
      </div>
      <p className="about-source">
        <a href={MPEDA_SOURCE.url} target="_blank" rel="noreferrer">
          <span lang="te">మూలం: ఎంపెడా ఉత్తమ యాజమాన్య పద్ధతులు</span>
          <span className="en">{MPEDA_SOURCE.label}</span>
        </a>
      </p>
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
      {p.config?.phoneLine && <CallMyPhone />}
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
      </div>
    </section>
  );
}

/**
 * Phone line prototype: shown only when the server has all the phone settings. The server calls only the one
 * number it is allowed to; the button never sends a number. The technician's page lists each call.
 */
function CallMyPhone() {
  const [state, setState] = useState<"idle" | "calling" | "ok" | "failed">("idle");
  const [why, setWhy] = useState("");
  const call = async () => {
    setState("calling");
    try {
      const res = await fetch("/phone/call", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (res.ok) return setState("ok");
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setWhy(body.error ?? `failed (${res.status})`);
      setState("failed");
    } catch {
      setWhy("the server could not be reached");
      setState("failed");
    }
  };
  return (
    <div className="phone-line">
      <button type="button" className="link-btn small" disabled={state === "calling"} onClick={() => void call()}>
        <span lang="te">నా ఫోన్‌కు కాల్ చేయండి</span> <span className="en">Call my phone</span>
      </button>
      {state === "ok" && <p className="demo-hint" role="status">Calling now. Answer the phone and speak in Telugu.</p>}
      {state === "failed" && <p className="demo-hint" role="status">The call did not start: {why}</p>}
      <a className="demo-hint" href="/phone/summary" target="_blank" rel="noreferrer">Phone calls for the technician</a>
    </div>
  );
}
