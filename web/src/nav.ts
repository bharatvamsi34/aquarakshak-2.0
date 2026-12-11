// Which screen is showing, and the conversation in progress. Pure functions, so the rules are tested directly:
// - switching tabs never restarts or erases a conversation in progress: it stays mounted (hidden and paused)
//   and comes back exactly as it was;
// - the Ponds tab always opens the pond list first, never a pond's diary directly;
// - "Check in now" opens the follow-up for that card's own pond.
import type { Concern } from "../../shared/types.ts";
import type { ChecklistItem, Mode } from "../../shared/engine/conversation.ts";
import type { Snapshot } from "./conversation/useConversation.ts";

/** `listenFirst` is kept for older callers and ignored: every flow speaks first, then listens.
 *  `restore`: a conversation brought back after a page reload, shown paused. */
export type Convo = { key: number; mode: Mode; pondId: string | null; concern?: Concern; checklist?: ChecklistItem[]; listenFirst?: boolean; restore?: Snapshot };

export type View =
  | { name: "home" }
  | { name: "ponds" }
  | { name: "diary"; pondId: string }
  | { name: "afterIntro"; pondId: string | null }
  | { name: "summary"; pondId: string; diaryId: number | null; back?: "diary" | "home" }
  | { name: "record" }
  | { name: "conversation" };

export interface Nav {
  view: View;
  /** The conversation kept alive across tab changes (null when none). */
  convo: Convo | null;
  /** The conversation has finished (saved, or ended): leaving it then lets it go. */
  convoDone: boolean;
}

/** The bottom bar shows Home and Ponds. "aftercall" is reached from Home's "What the technician said" card and is
 *  marked as Home in the bar. */
export type NavTab = "home" | "ponds" | "aftercall";

export const initialNav = (view: View): Nav => ({ view, convo: null, convoDone: false });

/** A conversation that was started and has not finished. */
export const inProgress = (n: Nav) => n.convo !== null && !n.convoDone;

/** Show another screen. A conversation in progress is kept; a finished one is let go. */
export function go(n: Nav, view: View): Nav {
  if (view.name === "conversation") return n.convo ? { ...n, view } : n;
  return { view, convo: n.convoDone ? null : n.convo, convoDone: false };
}

/** Start a new conversation (replaces any other). */
export const open = (n: Nav, c: Convo): Nav => ({ view: { name: "conversation" }, convo: c, convoDone: false });

/** The big microphone: back to the conversation in progress if there is one, otherwise a new report.
 *  With brain v2 the mic takes anything ("home"): a problem, a daily entry, a question or the technician's words. */
export const mic = (n: Nav, key: number, pondId: string | null, open_ = false): Nav =>
  inProgress(n) ? go(n, { name: "conversation" }) : open(n, { key, mode: open_ ? "home" : "emergency", pondId, listenFirst: false });

/** "Start a new one" beside a paused conversation: the paused one is discarded, never saved, and a new one opens. */
export const startNew = (n: Nav, key: number, pondId: string | null, open_ = false): Nav => mic(discard(n), key, pondId, open_);

/** After a page reload: the unfinished conversation is kept, paused, and Home shows; the mic goes back to it. */
export const restored = (n: Nav, c: Convo): Nav => (n.convo ? n : { view: n.view, convo: c, convoDone: false });

/** "Check in now" on a follow-up card: the follow-up for that concern's own pond. */
export const followUp = (n: Nav, key: number, c: Concern): Nav => open(n, { key, mode: "followup", pondId: c.pondId, concern: c, listenFirst: false });

/** A bottom tab. Ponds: always the list. After the call: back to an After-the-call conversation in progress, else its intro. */
export function tab(n: Nav, t: NavTab, selectedPondId: string | null): Nav {
  if (t === "home") return go(n, { name: "home" });
  if (t === "ponds") return go(n, { name: "ponds" });
  if (inProgress(n) && n.convo?.mode === "aftercall") return go(n, { name: "conversation" });
  return go(n, { name: "afterIntro", pondId: selectedPondId });
}

/** The conversation's own "Back to Home": it is finished with. */
export const endConvo = (_n: Nav): Nav => ({ view: { name: "home" }, convo: null, convoDone: false });

/** Reset demo: any conversation, paused or in progress, is discarded; the next mic tap starts a new one. */
export const discard = (_n: Nav): Nav => ({ view: { name: "home" }, convo: null, convoDone: false });

/** The conversation reports whether it has finished. */
export const setDone = (n: Nav, done: boolean): Nav => (n.convoDone === done ? n : { ...n, convoDone: done });

/** Which bottom tab the current screen belongs to. */
export function navTab(n: Nav): NavTab | null {
  const v = n.view;
  if (v.name === "home") return "home";
  if (v.name === "ponds" || v.name === "diary" || v.name === "summary") return "ponds";
  if (v.name === "afterIntro" || (v.name === "conversation" && n.convo?.mode === "aftercall")) return "aftercall";
  return null;
}
