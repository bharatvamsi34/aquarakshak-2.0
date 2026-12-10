// After the call: an intro screen first. Opening the tab or the Home tile never speaks or listens;
// the conversation begins only when Start is tapped. Display only: nothing here touches speech or the server.
import { Te } from "../components/Te.tsx";

export function AfterCallIntro({ onStart }: { onStart: () => void }) {
  return (
    <main className="screen aftercall-intro">
      <span className="intro-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
        </svg>
      </span>
      <Te as="h2" te="టెక్నీషియన్ ఏం చెప్పారు?" en="What did the technician say?" className="section-title intro-title" />
      <Te
        te="ఫోన్‌లో టెక్నీషియన్ రైతుకు చెప్పిన సూచనలను ఇది సేవ్ చేస్తుంది."
        en="This saves what the technician told the farmer on the phone."
        className="intro-lead"
      />
      <ol className="intro-steps">
        <li><Te te="ప్రతి సూచనను ఒక్కొక్కటిగా చెప్పండి." en="Say each step." /></li>
        <li><Te te="నేను దాన్ని మళ్ళీ చదివి వినిపిస్తాను." en="Hear it read back." /></li>
        <li><Te te="సరైనదైతే నిర్ధారించండి." en="Confirm it." /></li>
      </ol>
      <div className="intro-safety" role="note">
        <Te
          te="ఇది రైతుకు గుర్తున్నది మాత్రమే, ధృవీకరించలేదు. మందు లేదా డోస్ సూచనలు రైతు మాటల్లోనే సేవ్ అవుతాయి, గుర్తు పెట్టబడతాయి, చెక్‌లిస్ట్‌లో ఎప్పుడూ చేరవు."
          en="This is the farmer's recollection, not verified. Medicine or dose steps are saved in the farmer's exact words, flagged, and never put on the checklist."
        />
      </div>
      <button type="button" className="primary-btn start-btn" onClick={onStart}>
        <span lang="te">ప్రారంభించండి</span>
        <span className="en">Start</span>
      </button>
    </main>
  );
}
