import { useEffect, useRef, type ReactNode } from "react";
import type { NavTab } from "../nav.ts";

/**
 * Bottom navigation: two tabs, Home and Ponds, large targets, the current screen marked. After the call opens from
 * a card on Home, so while it shows, Home is the tab marked.
 */
export function BottomNav({ active, onTab }: { active: NavTab | null; onTab: (t: NavTab) => void }) {
  const current = active === "aftercall" ? "home" : active;
  const tab = (id: NavTab, icon: ReactNode, te: string, en: string) => (
    <button type="button" className={`nav-tab ${current === id ? "active" : ""}`} aria-current={current === id ? "page" : undefined} onClick={() => onTab(id)}>
      <span className="nav-icon" aria-hidden>{icon}</span>
      <span lang="te">{te}</span>
      <span className="en">{en}</span>
    </button>
  );
  // The bar's real height (its labels can wrap, and it includes the phone's bottom safe area) goes into --nav-h,
  // so the page reserves exactly that space and nothing is ever hidden under the bar.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const set = () => document.documentElement.style.setProperty("--nav-h", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      // hidden (a conversation is open): nothing to keep room for
      document.documentElement.style.setProperty("--nav-h", "0px");
    };
  }, []);
  return (
    <nav className="bottom-nav" aria-label="Main" ref={ref}>
      {tab("home", <HomeIcon />, "హోమ్", "Home")}
      {tab("ponds", <PondsIcon />, "చెరువులు", "Ponds")}
    </nav>
  );
}

const HomeIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 11 12 4l9 7" />
    <path d="M5.5 9.5V20h13V9.5" />
    <path d="M10 20v-5h4v5" />
  </svg>
);
const PondsIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />
    <path d="M2 14c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />
    <path d="M2 19c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />
  </svg>
);
