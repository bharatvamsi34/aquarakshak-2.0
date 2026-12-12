// One line icon set for the whole app: 24 px grid, 2 px round strokes, drawn in the current text colour.
// Every symbol on screen is one of these (no emoji, no text symbols such as ✎ ⌨ ■ ← → ↺ ✕ ⚠ ✓ ›).
import type { ReactNode } from "react";

export function Icon({ children, size = 20, className = "icon", strokeWidth = 2 }: { children: ReactNode; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

type P = { size?: number; className?: string };

/** The app's logo (the mark in the top bar): two waves and a drop. */
export const LogoIcon = (p: P) => (
  <Icon {...p} strokeWidth={2.2}>
    <path d="M3 13c2.2 0 2.2-2 4.5-2s2.2 2 4.5 2 2.2-2 4.5-2 2.3 2 4.5 2" />
    <path d="M3 18c2.2 0 2.2-2 4.5-2s2.2 2 4.5 2 2.2-2 4.5-2 2.3 2 4.5 2" />
    <path d="M12 3.5c2 2.2 3 4 3 5.2a3 3 0 0 1-6 0c0-1.2 1-3 3-5.2z" />
  </Icon>
);

/** The microphone. */
export const MicIcon = ({ size = 24, className = "icon" }: P) => (
  <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
    <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

/** Stop listening. */
export const StopIcon = ({ size = 20, className = "icon" }: P) => (
  <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
    <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
  </svg>
);

export const KeyboardIcon = (p: P) => (
  <Icon {...p}>
    <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
    <path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8" />
  </Icon>
);

export const PencilIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" />
    <path d="M13.5 6.5l4 4" />
  </Icon>
);

/** A tap: a finger pointing at a spot. */
export const TapIcon = (p: P) => (
  <Icon {...p}>
    <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11" />
    <path d="M12 10.5V9a1.5 1.5 0 0 1 3 0v2" />
    <path d="M15 10.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.8-2.4L4.6 15.8a1.6 1.6 0 0 1 2.5-2L9 15.5" />
  </Icon>
);

/** A spoken line: a head with sound. */
export const SpeakIcon = (p: P) => (
  <Icon {...p}>
    <path d="M11 4a6 6 0 0 0-6 6c0 1.6.6 2.6 1.3 3.6.5.7.7 1.4.7 2.2V20h5v-2h1.5a1.5 1.5 0 0 0 1.5-1.5V14l1.5-.5-1.5-3A6 6 0 0 0 11 4z" />
    <path d="M18.5 8.5a4 4 0 0 1 0 5M20.5 6.5a7 7 0 0 1 0 9" />
  </Icon>
);

export const ArrowLeftIcon = (p: P) => (
  <Icon {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Icon>
);

export const ArrowRightIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

export const ChevronLeftIcon = (p: P) => (
  <Icon {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Icon>
);

export const ChevronRightIcon = (p: P) => (
  <Icon {...p}>
    <path d="M9 5l7 7-7 7" />
  </Icon>
);

export const ResetIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 4v5h5" />
    <path d="M4.6 9A8 8 0 1 1 4 13" />
  </Icon>
);

/** Information: an "i" in a circle (the Info button in the top bar). */
export const InfoIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.5v.01" />
  </Icon>
);

export const CloseIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

export const CheckIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const AlertIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 3 2.5 20h19L12 3z" />
    <path d="M12 10v4M12 17.5v.01" />
  </Icon>
);

/** A reply to an earlier entry (the diary's linked follow-ups). */
export const ReplyIcon = (p: P) => (
  <Icon {...p}>
    <path d="M6 5v7a3 3 0 0 0 3 3h10" />
    <path d="M15 11l4 4-4 4" />
  </Icon>
);

export const AskIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 5h16v11H9l-5 4V5z" />
    <path d="M10 9.2a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.3M12 14.2v.01" />
  </Icon>
);

export const PhoneIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 3 5a2 2 0 0 1 2-2z" />
  </Icon>
);

export const ListCheckIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 6.5l1.5 1.5L8 5.5M4 12.5l1.5 1.5L8 11.5M4 18.5l1.5 1.5L8 17.5M11 7h9M11 13h9M11 19h9" />
  </Icon>
);

export const PauseIcon = ({ size = 20, className = "icon" }: P) => (
  <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
    <rect x="6.5" y="5" width="4" height="14" rx="1.5" fill="currentColor" />
    <rect x="13.5" y="5" width="4" height="14" rx="1.5" fill="currentColor" />
  </svg>
);

export const PlayIcon = ({ size = 20, className = "icon" }: P) => (
  <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" />
  </svg>
);

export const ChatIcon = (p: P) => (
  <Icon {...p}>
    <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
  </Icon>
);
