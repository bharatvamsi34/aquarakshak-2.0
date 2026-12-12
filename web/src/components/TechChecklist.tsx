import { useEffect, useState } from "react";
import { api, type TechStep } from "../api.ts";
import { MEANING_LABEL, MEDICINE_FLAG, TECH_LABEL } from "../../../shared/engine/aftercall.ts";
import { AlertIcon, CheckIcon } from "./Icons.tsx";

/** The technician's steps for one pond: ordinary actions as a checklist, medicine/dose items flagged apart. */
export function TechChecklist({ pondId, refreshKey = 0 }: { pondId: string; refreshKey?: number }) {
  const [steps, setSteps] = useState<TechStep[] | null>(null);

  const load = () => api.techSteps(pondId).then(setSteps, () => setSteps([]));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pondId, refreshKey]);

  if (!steps || steps.length === 0) return null;
  const actions = steps.filter((s) => s.kind === "action");
  const medicine = steps.filter((s) => s.kind === "medicine");

  return (
    <section className="tech-list">
      <h3 className="te-pair section-title">
        <span className="te" lang="te">{TECH_LABEL.te}</span>
        <span className="en">{TECH_LABEL.en}</span>
      </h3>
      {actions.length > 0 && (
        <ul className="checklist">
          {actions.map((s) => (
            <li key={s.id} className={s.done ? "done" : ""}>
              <button
                type="button"
                className="tick"
                aria-pressed={s.done}
                aria-label={s.done ? "Mark as not done" : "Mark as done"}
                onClick={() => void api.tick(s.id, !s.done).then(load)}
              >
                {s.done && <CheckIcon size={20} />}
              </button>
              <span className="te-pair">
                <span className="te farmer-words" lang="te">“{s.text}”</span>
                <span className="en">technician's step, in the farmer's own words</span>
                {s.meaningEn && (
                  <span className="en meaning">
                    <span className="meaning-label">{MEANING_LABEL}:</span> {s.meaningEn}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {medicine.length > 0 && (
        <ul className="medicine-list">
          {medicine.map((s) => (
            <li key={s.id}>
              <span className="te-pair">
                <span className="te farmer-words" lang="te">“{s.text}”</span>
                <span className="en">technician's step, in the farmer's own words</span>
                {s.meaningEn && (
                  <span className="en meaning">
                    <span className="meaning-label">{MEANING_LABEL}:</span> {s.meaningEn}
                  </span>
                )}
              </span>
              <span className="flag">
                <AlertIcon size={16} /> <span lang="te">{MEDICINE_FLAG.te}</span> <span className="en">{MEDICINE_FLAG.en}. Stored in the farmer's exact words; not a checklist step.</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
