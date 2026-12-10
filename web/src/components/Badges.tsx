import type { AppConfig } from "../../../shared/types.ts";

/** The speech and AI brain status, in the Demo control. Telugu in Telugu mode, English in Judge view. */
export function ProviderBadges({ config, sarvamDown = false }: { config: AppConfig | null; sarvamDown?: boolean }) {
  if (!config) return null;
  const badge = (on: boolean, te: string, en: string) => (
    <span className={`badge ${on ? "badge-on" : "badge-off"}`}>
      <span lang="te">{te}</span>
      <span className="en">{en}</span>
    </span>
  );
  return (
    <div className="badges" aria-label="Speech provider">
      {config.speechProvider === "sarvam" && !sarvamDown && badge(true, "సర్వం వాయిస్", "Sarvam")}
      {config.speechProvider === "sarvam" && sarvamDown && (
        <>
          {badge(false, "సర్వం అందుబాటులో లేదు", "Sarvam unavailable")}
          {badge(true, "బ్రౌజర్ వాయిస్", "Browser speech")}
        </>
      )}
      {config.speechProvider !== "sarvam" && badge(true, "బ్రౌజర్ వాయిస్", "Browser speech")}
      {!config.sarvamKeySet && badge(false, "సర్వం: కీ లేదు", "Sarvam: key not set")}
      {config.brainKeySet ? badge(true, "ఏఐ సహాయం ఆన్", `AI brain: ${config.brainModel}`) : badge(false, "ఏఐ: కీ లేదు", "AI brain: key not set")}
    </div>
  );
}

export function SampleBadge() {
  return (
    <span className="badge badge-sample">
      <span lang="te">నమూనా</span>
      <span className="en">Sample data</span>
    </span>
  );
}
