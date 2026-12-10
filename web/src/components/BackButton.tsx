/** The back control on inner screens: a 48 px pill with a chevron, Telugu first. */
export function BackButton({ te, en, onClick }: { te: string; en: string; onClick: () => void }) {
  return (
    <button type="button" className="back-pill" onClick={onClick}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      <span lang="te">{te}</span>
      <span className="en">{en}</span>
    </button>
  );
}
