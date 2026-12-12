import { useEffect, useState } from "react";
import { api, type TechnicianSummary } from "../api.ts";
import { BackButton } from "../components/BackButton.tsx";
import { useJudge } from "../judge.ts";

export function Summary({ pondId, diaryId, onBack }: { pondId: string; diaryId: number | null; onBack: () => void }) {
  const [s, setS] = useState<TechnicianSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The farmer's view: the summary in Telugu, headings included, and that is what is copied or shared.
  // Judge view: the English summary, as before (finale, item 5).
  const judge = useJudge();
  const shown = s ? (judge ? { title: s.title, sections: s.sections, text: s.text } : s.te) : null;

  useEffect(() => {
    api.summary(pondId, diaryId).then(setS, (e: Error) => setErr(e.message));
  }, [pondId, diaryId]);

  const copy = async () => {
    if (!s) return;
    try {
      await navigator.clipboard.writeText(shown!.text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = shown!.text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const share = async () => {
    if (!s) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: shown!.title, text: shown!.text });
        return;
      } catch {
        /* cancelled: fall through to copy */
      }
    }
    await copy();
  };

  return (
    <main className="screen summary">
      <BackButton te="వెనక్కి" en="Back" onClick={onBack} />
      <h2 className="te-pair section-title">
        <span className="te" lang="te">టెక్నీషియన్ కోసం సారాంశం</span>
        <span className="en">Technician-ready summary: reported and confirmed facts only</span>
      </h2>
      <p className="summary-lead">
        <span lang="te">మీరు చెప్పినవి, మీటర్ కొలతలు మాత్రమే. టెక్నీషియన్‌కు ఫోన్‌లో పంపండి.</span>
        <span className="en">Only what the farmer said and the meter readings. Send it to the technician.</span>
      </p>
      {err && <div className="error-banner">{err}</div>}
      {!s && !err && (
        <div className="summary-loading" role="status" aria-busy="true">
          <span className="sr-only">Loading the summary</span>
          <span className="sk sk-line w60" />
          <span className="sk sk-line w80" />
          <span className="sk sk-line w80" />
          <span className="sk sk-line w40" />
        </div>
      )}
      {s && shown && (
        <>
          {/* The summary first: the message itself (Telugu for the farmer, English in Judge view); then how to send it */}
          <p className="summary-label te-pair">
            <span className="te" lang="te">పంపే సందేశం</span>
            <span className="en">The message the technician receives</span>
          </p>
          <article className={`summary-card ${s.hasLowDo ? "low" : ""}`} lang={judge ? "en" : "te"}>
            <h3>{shown.title}</h3>
            {shown.sections.map((sec) => (
              <section key={sec.heading}>
                <h4>{sec.heading}</h4>
                <ul>
                  {sec.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </section>
            ))}
            <p>{judge ? "No diagnosis. Guidance is demonstrative until reviewed by a qualified expert." : s.te.footer}</p>
          </article>
          <div className="summary-actions">
            <button type="button" className="primary-btn" onClick={() => void share()}>
              <span lang="te">పంపండి</span>
              <span className="en">Share</span>
            </button>
            <button type="button" className="secondary-btn" onClick={() => void copy()}>
              <span lang="te">{copied ? "కాపీ అయింది" : "కాపీ"}</span>
              <span className="en">{copied ? "Copied" : "Copy text"}</span>
            </button>
          </div>
        </>
      )}
    </main>
  );
}
