import type { AppConfig } from "../../../shared/types.ts";

export function ProviderBadges({ config, sarvamDown = false }: { config: AppConfig | null; sarvamDown?: boolean }) {
  if (!config) return null;
  return (
    <div className="badges" aria-label="Speech provider">
      {config.speechProvider === "sarvam" && !sarvamDown && <span className="badge badge-on">Sarvam</span>}
      {config.speechProvider === "sarvam" && sarvamDown && (
        <>
          <span className="badge badge-off">Sarvam unavailable</span>
          <span className="badge badge-on">Browser speech</span>
        </>
      )}
      {config.speechProvider !== "sarvam" && <span className="badge badge-on">Browser speech</span>}
      {!config.sarvamKeySet && <span className="badge badge-off">Sarvam: key not set</span>}
      {config.brainKeySet ? <span className="badge badge-on">AI brain: {config.brainModel}</span> : <span className="badge badge-off">AI brain: key not set</span>}
    </div>
  );
}

export function SampleBadge() {
  return <span className="badge badge-sample">Sample data</span>;
}
