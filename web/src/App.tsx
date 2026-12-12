import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppConfig, Concern, PondOverview } from "../../shared/types.ts";
import type { ChecklistItem, Ctx, Mode } from "../../shared/engine/conversation.ts";
import { api } from "./api.ts";
import { Home } from "./screens/Home.tsx";
import { Conversation } from "./screens/Conversation.tsx";
import { Recorder } from "./screens/Recorder.tsx";
import { AfterCallIntro } from "./screens/AfterCallIntro.tsx";
import { BottomNav } from "./components/BottomNav.tsx";
import { DemoControl } from "./components/DemoControl.tsx";
import { Ponds } from "./screens/Ponds.tsx";
import { pausable } from "./conversation/pausable.ts";
import { clearConvo, loadConvo, storeConvo } from "./conversation/saved.ts";
import * as nav from "./nav.ts";
import { JudgeToggle } from "./components/Judge.tsx";
import { ChevronLeftIcon, LogoIcon } from "./components/Icons.tsx";
import { effectiveMicLang, JudgeContext, MicLangContext, useJudgeToggle, useMicLangToggle } from "./judge.ts";
import { Diary } from "./screens/Diary.tsx";
import { Summary } from "./screens/Summary.tsx";
import { BrowserRecognizer } from "./speech/browserRecognizer.ts";
import { LocalSpeaker, loadManifest, voicesReady } from "./speech/speaker.ts";
import type { Recognizer, Speaker } from "./speech/types.ts";
import { SarvamRecognizer, SarvamSpeaker } from "./speech/sarvam.ts";
import { FallbackRecognizer } from "./speech/fallback.ts";
import { EnglishSpeaker } from "./speech/englishSpeaker.ts";

const fromHash = (): nav.View => (window.location.hash === "#/record" ? { name: "record" } : { name: "home" });

const DAY_MS = 86_400_000;


export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [ponds, setPonds] = useState<PondOverview[]>([]);
  // The same ponds with their latest records as of the demo date. The conversation reads back only these, so a
  // record dated after the selected date (the date was moved back) is never read back as the latest.
  const [pondsAsOf, setPondsAsOf] = useState<PondOverview[]>([]);
  const [followups, setFollowups] = useState<Concern[]>([]);
  const [selectedPondId, setSelectedPondId] = useState<string | null>(null);
  // The screen showing, and the conversation kept alive across tab changes (see nav.ts).
  const [navState, setNav] = useState<nav.Nav>(() => nav.initialNav(fromHash()));
  const screen = navState.view;
  const setScreen = (v: nav.View) => setNav((n) => nav.go(n, v));
  useEffect(() => {
    const onHash = () => setNav((n) => nav.go(n, fromHash()));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const clearHash = () => {
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
  };
  const goHome = () => {
    clearHash();
    setScreen({ name: "home" });
  };
  const [error, setError] = useState<string | null>(null);
  // Judge view (English): display only, remembered per visitor. Never touches the voice or demo mode.
  const [judge, setJudge] = useJudgeToggle();
  const [busy, setBusy] = useState(false);
  const [speaker, setSpeaker] = useState<Speaker | null>(null);

  // Speech provider: Sarvam through our server when the server has a key, otherwise the browser.
  // If Sarvam fails (credits run out, rate limit, service down), listening switches to browser speech and
  // speaking to the recorded clips / device voice. Sarvam is tried again after a short wait; the badge
  // says "Sarvam unavailable" until it works again.
  const [sttDown, setSttDown] = useState(false);
  const [ttsDown, setTtsDown] = useState(false);
  const sarvamDown = sttDown || ttsDown;
  const browserRecognizer = useMemo(() => new BrowserRecognizer(), []);
  const sarvamWithFallback = useMemo(
    () => new FallbackRecognizer(new SarvamRecognizer(), browserRecognizer, () => setSttDown(true), { onRecover: () => setSttDown(false) }),
    [browserRecognizer],
  );
  const useSarvam = config?.speechProvider === "sarvam";
  // Judge view's English mic: Sarvam as Indian English (same server route), browser English if Sarvam fails or has
  // no key. Outside Judge view, or with Telugu chosen, the mic is exactly the Telugu one above.
  const [micLang, setMicLang] = useMicLangToggle();
  const englishMic = effectiveMicLang(judge, micLang) === "en";
  const browserEnglish = useMemo(() => new BrowserRecognizer({ lang: "en-IN" }), []);
  const sarvamEnglish = useMemo(
    () => new FallbackRecognizer(new SarvamRecognizer({ lang: "en-IN" }), browserEnglish, () => setSttDown(true), { onRecover: () => setSttDown(false) }),
    [browserEnglish],
  );
  const recognizer: Recognizer = englishMic ? (useSarvam ? sarvamEnglish : browserEnglish) : useSarvam ? sarvamWithFallback : browserRecognizer;
  const [localSpeaker, setLocalSpeaker] = useState<LocalSpeaker | null>(null);
  useEffect(() => {
    // Wait for the device's voices first: a phone with a Telugu voice speaks with it and never downloads
    // the clips; a laptop without one preloads every clip now, so speech has no gaps.
    void Promise.all([loadManifest(), voicesReady()]).then(([m]) => {
      const local = new LocalSpeaker(m);
      void local.preload();
      setLocalSpeaker(local);
    });
  }, []);
  const configLoaded = config !== null;
  useEffect(() => {
    if (!localSpeaker || !configLoaded) return;
    setSpeaker(useSarvam ? new SarvamSpeaker(localSpeaker, () => setTtsDown(true), { onRecover: () => setTtsDown(false) }) : localSpeaker);
  }, [localSpeaker, configLoaded, useSarvam]);

  const refresh = useCallback(async () => {
    try {
      const [c, p, pa, f] = await Promise.all([api.config(), api.ponds(), api.pondsAsOf(), api.followups()]);
      setConfig(c);
      setPonds(p);
      setPondsAsOf(pa); // loaded together with ponds, so the two lists always match
      setFollowups(f);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // An unfinished conversation from before a page reload comes back, paused (item 16). Once, when the demo date is known.
  const restoredOnce = useRef(false);
  useEffect(() => {
    if (restoredOnce.current || !config) return;
    restoredOnce.current = true;
    const c = loadConvo(config.today);
    if (c) setNav((n) => nav.restored(n, { key: c.key, mode: c.mode, pondId: c.pondId, concern: c.concern, checklist: c.checklist, restore: { session: c.session, reply: c.reply, turns: c.turns, used: c.used } }));
  }, [config]);

  // The engine reads the latest ponds and demo clock through a ref, never a stale copy.
  const live = useRef({ ponds, pondsAsOf, config });
  live.current = { ponds, pondsAsOf, config };
  const ctx = useCallback((): Ctx => {
    const offset = live.current.config?.dayOffset ?? 0;
    const now = new Date(Date.now() + offset * DAY_MS);
    return {
      ponds: live.current.pondsAsOf,
      now: now.toISOString(),
      today: live.current.config?.today ?? now.toISOString().slice(0, 10),
      brain: live.current.config?.brainKeySet ?? false,
    };
  }, []);

  const demo = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const openConversation = (mode: Mode, opts: { pondId: string | null; concern?: Concern; checklist?: ChecklistItem[]; listenFirst: boolean }) =>
    setNav((n) => nav.open(n, { key: Date.now(), mode, ...opts }));

  // The conversation's mic and voice, through a pause switch: while another tab shows, it neither listens nor speaks.
  // Judge view with the mic set to English: each line's English is spoken (device English voice, then Sarvam's);
  // with Telugu, or outside Judge view, the voice is exactly the Telugu one
  const englishSpeaker = useMemo(
    () => (speaker ? new EnglishSpeaker(speaker, { sarvam: useSarvam, onFail: () => setTtsDown(true), onRecover: () => setTtsDown(false) }) : null),
    [speaker, useSarvam],
  );
  const voice: Speaker | null = englishMic && englishSpeaker ? englishSpeaker : speaker;
  const speech = useRef({ recognizer, speaker: voice });
  speech.current = { recognizer, speaker: voice };
  // switching the mic's language stops any listening in progress, so the next tap listens in the new language
  const micLangCtx = useMemo(() => ({ lang: micLang, set: (l: "te" | "en") => {
    speech.current.recognizer.abort();
    speech.current.speaker?.stop();
    setMicLang(l);
  } }), [micLang]); // eslint-disable-line react-hooks/exhaustive-deps
  const convoKey = navState.convo?.key ?? null;
  const convoSpeech = useMemo(
    () => (convoKey === null ? null : pausable(() => speech.current.recognizer, () => speech.current.speaker!)),
    [convoKey],
  );
  const showingConvo = screen.name === "conversation";
  useEffect(() => {
    if (!convoSpeech) return;
    if (showingConvo) convoSpeech.resume();
    else convoSpeech.pause();
  }, [convoSpeech, showingConvo]);
  // Reset demo: stop all audio and the microphone, discard any paused or in-progress conversation (its screen
  // unmounts), then reset the farm. The next mic tap starts a brand new conversation, in both modes.
  const resetDemo = () => {
    convoSpeech?.pause();
    recognizer.abort();
    voice?.stop();
    setNav(nav.discard);
    clearConvo();
    return demo(api.resetDemo);
  };
  const onConvoDone = useCallback((done: boolean) => setNav((n) => nav.setDone(n, done)), []);

  // Every screen or tab change starts at the top. Back in a conversation, at its newest message instead.
  // (A layout effect: it runs before the screens' own scrolling.)
  const viewKey = [screen.name, "pondId" in screen ? screen.pondId : "", convoKey ?? ""].join(":");
  useLayoutEffect(() => {
    if (screen.name === "conversation") window.scrollTo(0, document.documentElement.scrollHeight);
    else window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey]);

  // Open checklist tasks for the selected pond (ordinary actions only; medicine items are never tasks).
  const [openTasks, setOpenTasks] = useState<ChecklistItem[]>([]);
  useEffect(() => {
    if (!selectedPondId || screen.name !== "home") return;
    api.techSteps(selectedPondId).then(
      (steps) => setOpenTasks(steps.filter((s) => s.kind === "action" && !s.done).map((s) => ({ id: s.id, text: s.text }))),
      () => setOpenTasks([]),
    );
  }, [selectedPondId, screen.name]);

  return (
    <JudgeContext.Provider value={judge}>
    <MicLangContext.Provider value={micLangCtx}>
    <div className={`app-root ${judge ? "judge" : ""} ${englishMic ? "english-only" : ""} ${showingConvo ? "in-convo" : ""}`}>
      <header className="topbar">
        {/* In a conversation the tabs are hidden: this goes back to Home, and an unfinished conversation stays paused */}
        {showingConvo && (
          <button
            type="button"
            className="back-btn"
            aria-label="Back to Home (the conversation stays paused)"
            onClick={() => {
              clearHash();
              setNav((n) => nav.tab(n, "home", selectedPondId));
            }}
          >
            <ChevronLeftIcon size={22} />
          </button>
        )}
        <button type="button" className="brand" onClick={goHome}>
          <span className="brand-mark" aria-hidden>
            <LogoIcon size={20} />
          </span>
          <span className="brand-name">
            <span className="brand-te" lang="te">ఆక్వా రక్షక్</span>
            <span className="brand-en en">AquaRakshak</span>
          </span>
        </button>
        <div className="topbar-right">
          <JudgeToggle on={judge} onChange={setJudge} />
          <DemoControl
            config={config}
            sarvamDown={sarvamDown}
            busy={busy}
            onPrevDay={() => demo(api.prevDay)}
            onNextDay={() => demo(api.nextDay)}
            onResetDemo={resetDemo}
          />
        </div>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          <span lang="te">సర్వర్‌తో కనెక్షన్ లేదు. మీ డేటా సురక్షితంగా ఉంది.</span>
          <span className="en">Cannot reach the server ({error}). Saved data is safe.</span>
        </div>
      )}

      {screen.name === "home" && (
        <Home
          config={config}
          ponds={ponds}
          pondsAsOf={pondsAsOf}
          followups={followups}
          selectedPondId={selectedPondId}
          convoInProgress={nav.inProgress(navState)}
          afterCallInProgress={nav.inProgress(navState) && navState.convo?.mode === "aftercall"}
          onMic={() => setNav((n) => nav.mic(n, Date.now(), selectedPondId, !!config?.brainKeySet && config?.brainFlow === "v2"))}
          onStartNew={() => {
            // the paused conversation is discarded without saving: its voice and mic stop, its saved copy is cleared
            convoSpeech?.pause();
            recognizer.abort();
            voice?.stop();
            clearConvo();
            setNav((n) => nav.startNew(n, Date.now(), selectedPondId, !!config?.brainKeySet && config?.brainFlow === "v2"));
          }}
          onAfterCall={() => setScreen({ name: "afterIntro", pondId: selectedPondId })}
          onChecklist={() => openConversation("checklist", { pondId: selectedPondId, checklist: openTasks, listenFirst: false })}
          onAsk={config?.brainKeySet ? () => openConversation("ask", { pondId: selectedPondId, listenFirst: false }) : undefined}
          openTasks={openTasks.length}
          onFollowUp={(c) => setNav((n) => nav.followUp(n, Date.now(), c))}
        />
      )}

      {/* Kept mounted while another tab shows (hidden and paused), so a tab change never restarts or erases it. */}
      {navState.convo && convoSpeech && speaker && ponds.length > 0 && (
        <div className="convo-host" hidden={!showingConvo}>
          <Conversation
            key={navState.convo.key}
            ponds={ponds}
            ctx={ctx}
            recognizer={convoSpeech.recognizer}
            speaker={convoSpeech.speaker}
            mode={navState.convo.mode}
            pondId={navState.convo.pondId}
            concern={navState.convo.concern}
            checklist={navState.convo.checklist}
            restore={navState.convo.restore}
            onSnapshot={(snap) => {
              const cv = navState.convo;
              if (cv && config) storeConvo({ v: 1, key: cv.key, mode: cv.mode, pondId: cv.pondId, concern: cv.concern, checklist: cv.checklist, today: config.today, ...snap });
            }}
            brain={config?.brainKeySet ?? false}
            brainModel={config?.brainModel ?? null}
            // brain v2: the linking sentence takes the place of natural voice (one AI call per answer, not two)
            naturalVoice={(config?.brainNaturalVoice ?? false) && config?.brainFlow !== "v2"}
            v2={!!config?.brainKeySet && config?.brainFlow === "v2"}
            onSaved={() => void refresh()}
            onDone={onConvoDone}
            onHome={() => {
              clearHash();
              clearConvo();
              setNav(nav.endConvo);
            }}
            onSummary={(pondId, diaryId) => setScreen({ name: "summary", pondId, diaryId })}
          />
        </div>
      )}

      {screen.name === "diary" && (
        <Diary
          key={screen.pondId}
          pondId={screen.pondId}
          today={config?.today ?? null}
          onBack={() => setScreen({ name: "ponds" })}
          onSummary={(diaryId) => setScreen({ name: "summary", pondId: screen.pondId, diaryId, back: "diary" })}
          onAsk={config?.brainKeySet ? () => openConversation("ask", { pondId: screen.pondId, listenFirst: false }) : undefined}
        />
      )}

      {screen.name === "summary" && (
        <Summary
          pondId={screen.pondId}
          diaryId={screen.diaryId}
          onBack={() => (screen.back === "diary" ? setScreen({ name: "diary", pondId: screen.pondId }) : goHome())}
        />
      )}

      {screen.name === "record" && <Recorder onHome={goHome} />}

      {/* After the call: the intro first; nothing speaks or listens until Start is tapped */}
      {screen.name === "afterIntro" && (
        <AfterCallIntro onStart={() => openConversation("aftercall", { pondId: screen.pondId, listenFirst: false })} onBack={goHome} />
      )}

      {/* The Ponds tab: always the list first; a card opens that pond's diary */}
      {screen.name === "ponds" && (
        <Ponds
          ponds={ponds}
          today={config?.today ?? null}
          onOpen={(pondId) => {
            setSelectedPondId(pondId);
            setScreen({ name: "diary", pondId });
          }}
        />
      )}

      {!showingConvo && (
        <BottomNav
          active={nav.navTab(navState)}
          onTab={(t) => {
            clearHash();
            setNav((n) => nav.tab(n, t, selectedPondId));
          }}
        />
      )}
    </div>
    </MicLangContext.Provider>
    </JudgeContext.Provider>
  );
}
