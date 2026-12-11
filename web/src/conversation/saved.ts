// An unfinished conversation survives a page reload (item 16). It is kept in this browser's local storage, per
// anonymous visitor, and only while it is unfinished: it is cleared when the conversation ends (saved, not saved,
// cancelled), when the farmer leaves it with "Back to Home", and on Reset demo. After a reload it comes back
// paused: nothing is spoken or heard until the farmer taps Resume, which repeats the current question.
// Nothing here is sent anywhere.

import type { Concern } from "../../../shared/types.ts";
import type { ChecklistItem, Mode, Reply, Session } from "../../../shared/engine/conversation.ts";
import type { Turn } from "./useConversation.ts";
import { visitorId } from "../visitor.ts";

export interface SavedConvo {
  v: 1;
  key: number;
  mode: Mode;
  pondId: string | null;
  concern?: Concern;
  checklist?: ChecklistItem[];
  /** The demo date it was started on: a conversation from another demo day is not brought back. */
  today: string;
  session: Session;
  reply: Reply;
  turns: Turn[];
  used: string[];
}

export const savedKey = (visitor: string) => `aquarakshak.convo.${visitor}`;

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}
const storage = (): Store | null => {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
};

export function loadConvo(today: string, store: Store | null = storage(), visitor = visitorId()): SavedConvo | null {
  try {
    const raw = store?.getItem(savedKey(visitor));
    if (!raw) return null;
    const c = JSON.parse(raw) as SavedConvo;
    if (c?.v !== 1 || !c.session || !c.reply || !Array.isArray(c.turns)) return null;
    // a finished conversation, one waiting on a save, or one from another demo day is never brought back
    if (c.today !== today || c.session.step === "done" || c.session.step === "saving") return null;
    return c;
  } catch {
    return null;
  }
}

export function storeConvo(c: SavedConvo, store: Store | null = storage(), visitor = visitorId()): void {
  try {
    if (c.session.step === "done") store?.removeItem(savedKey(visitor));
    else store?.setItem(savedKey(visitor), JSON.stringify(c));
  } catch {
    // storage blocked or full: the conversation still works, it just does not survive a reload
  }
}

export function clearConvo(store: Store | null = storage(), visitor = visitorId()): void {
  try {
    store?.removeItem(savedKey(visitor));
  } catch {
    // storage blocked
  }
}
