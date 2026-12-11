import { ChevronLeftIcon } from "./Icons.tsx";

/** The back control on inner screens: a 44 px button with a chevron, Telugu first. */
export function BackButton({ te, en, onClick }: { te: string; en: string; onClick: () => void }) {
  return (
    <button type="button" className="back-pill" onClick={onClick}>
      <ChevronLeftIcon size={18} />
      <span lang="te">{te}</span>
      <span className="en">{en}</span>
    </button>
  );
}
