# Brain v2: final report

Branch `brain-v2` (main is untouched and nothing is pushed). Every stage is a separate commit, and all 369 tests
pass with a clean typecheck. Decisions taken while you slept are in [DECISIONS.md](DECISIONS.md).

**Switching.** With `OPENAI_API_KEY` set, `BRAIN_FLOW=v1` brings back the old flow; anything else (or unset) is brain
v2. With no key, `/api/config` reports `brainFlow: null`, `/api/brain/turn` answers 503, and the browser runs the old
engine exactly as before (the v2 engine is only picked when both the key and v2 are on).

## 1. The 16 items

| # | Item | Status | Notes |
|---|------|--------|-------|
| 1 | AI on every answer, with the conversation and that pond's records | Done | `POST /api/brain/turn`. Skipped only when code settles it: nothing said, repeat/stop/later, a bare yes/no, a bare "హా", a bare "అంతే". Only this visitor's records are sent; technician steps go only as "(a step)". |
| 2 | Checklist; ask only what is missing; confirm the pond only when unclear | Done | Pond → history → since → feed → tray (feeding signs only) → tested → reading → verdict → save. Today's DO (under 3 h old) and today's feed are taken from the records and said, not asked. |
| 3 | One short linking sentence, checked; fixed line on failure; "thinking" up to 4 s | Done | `checkLink`: ≤14 words, no "?", no number, pond, medicine or verdict word. Server limit 4 s, browser gives up at 4.5 s, then the keyword parser. Not said before a re-ask, after a bare yes/no, or before the urgent warning. |
| 4 | Verdict by code, spoken as soon as known; never "healthy" | Done (key only, as approved) | Urgent = confirmed DO below 4 → warning at once, then straight to "shall I save". Watch / nothing urgent wording as asked. Uses `doStatus` from `safety.ts`. |
| 5 | Short history line, then ask before reading the technician's words | Done | Full recall only on a clear yes. Medicine wording from another pond is never read (the existing rule). |
| 6 | Questions: AI picks records and kind; code computes and speaks | Done | Kinds latest, trend, compare, records. For a param + pond, code fetches the readings itself, not the model's ids. Trend: up to 7 readings, first vs last, direction, lowest. |
| 7 | Home mic takes anything; daily entry with one read-back, save on clear yes | Done | Problem → report, daily → daily, question → ask, technician advice → After the call with the exact words. No separate daily tile (decision). |
| 8 | No "mg/L or ppm" question | Done (key only) | DO is always mg/L; the unit is said in the read-back. |
| 9 | Save the time of day given | Done (key only) | early morning/morning/afternoon/evening/night (+ "yesterday") → fixed IST clock times. A time later than now is dropped to "measured now", and said so in the read-back. |
| 10 | Speak first, then listen | Done | Every flow. |
| 11 | Never listen while speaking | Done | The mic waits while any speech plays; a tap still interrupts. |
| 12 | Pause button | Done | Stops voice and mic; anything heard while paused is ignored. |
| 13 | Report and Ask: own title and colour tag | Done | Plus Today's entry, Speak (Home), Follow-up, What the technician said. The tag follows what the Home conversation became. |
| 14 | Technician screen: Back button; Start not over the yellow note | Done | |
| 15 | Judge view: "Sample answers" sheet | Done | Also "What the AI found" after code's checks, with each rule code applied. |
| 16 | Keep an unfinished conversation across a reload | Done | Comes back paused, as it was, nothing spoken. |

Not done / limits:
- The live checks were typed (and in the browser, typed into the real app), not spoken into a microphone: the
  browser pane blocks the mic. Speech recognition itself did not change.
- `confirm the pond only when unclear` relies on the AI naming a pond the farmer has; a pond it invents is dropped
  and asked.
- The "morning" demo phrase reads as "measured now" late at night (the time is later than now), by design.

## 2. Tests

Added:
- `shared/brain/turn.test.ts` (7): the turn contract and every check on the AI's facts and linking sentence.
- `server/src/brain.turn.test.ts` (6): the route (no key, v1, foreign pond, spend cap), what is sent to the model.
- `shared/engine/brainflow.test.ts` (17): urgent, watch, calm, weak yes, history, tray, daily, questions, time of day,
  open mic routing, the live-run fixes.
- `server/src/daily.test.ts` (2): `POST /api/ponds/:id/daily`.
- `web/src/conversation/brainv2.browser.test.ts` (5): the hook with v2 on and off, the skip rules, the timeout.

Changed:
- `shared/safety.sweep.test.ts`: a brain v2 fuzz appended (2,000 random walks: nothing saved without a clear yes,
  no AI number ever spoken unchecked).
- `web/src/conversation/interrupt.browser.test.ts`: speak first then listen, never listen while speaking, pause,
  restore (12 tests).
- `web/src/screens/judgeLayout.render.test.ts`: tests 1, 1b, 4, 4b, 6, 6b rewritten or added (titles and tags,
  the session's own mode, the Back button, Start clear of the note).
- `web/src/screens/judgeVoice.render.test.ts`: the samples button; the demo now calls `unpause()`.
- `aftercallIntro`, `inner`, `judge`, `redesign`, `screens` render tests: updated in the UI polish commit (90cd128)
  for the new markup and theme tokens.

Deleted: none.

## 3. Live transcripts (real model, typed farmer answers)

Model `gpt-6-luna`, demo date 11 Dec. The `[ ]` lines are what happened underneath. 10 model calls for all four;
the whole trial (including the runs that found bugs) was about 25 calls.

```text
=== 1. Urgent (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రెండో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, ఇప్పుడే ఆక్సిజన్ కొలిచాను, రెండు పాయింట్ ఎనిమిది వచ్చింది
        [AI, 1988 ms: kind="problem", pond="pond-2", symptoms=["at_edge"], tested=true, readings=[{"param":"do","value":2.8,"unit":null,"time":null,"yesterday":false}], linkTe="అయ్యో, రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి.", linkEn="Oh, the prawns are coming to the pond edge."]
APP:    అయ్యో, రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి.
        (Oh, the prawns are coming to the pond edge.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 2.8 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 2 West: Oxygen (DO) 2.8 mg/L, measured now. Correct?)
FARMER: హా
        [no AI call: weak_yes]
APP:    దయచేసి అవును లేదా కాదు అని స్పష్టంగా చెప్పండి, లేదా బటన్ నొక్కండి.
        (Please say 'yes' (అవును) or 'no' (కాదు) clearly, or tap a button.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 2.8 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 2 West: Oxygen (DO) 2.8 mg/L, measured now. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    హెచ్చరిక: ఆక్సిజన్ నాలుగు కంటే తక్కువ ఉంది. ఇది రొయ్యలకు ప్రమాదం.
        (Warning: oxygen is below 4 mg/L. This is dangerous for prawns.)
APP:    ఏరేటర్లు సరిగ్గా నడుస్తున్నాయో వెంటనే చూడండి.
        (Check right now that the aerators are running properly.)
APP:    కొద్దిసేపట్లో ఆక్సిజన్ మళ్ళీ కొలవండి.
        (Measure oxygen again shortly.)
APP:    వెంటనే అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌కు ఫోన్ చేయండి.
        (Call a qualified aquaculture technician now.)
APP:    ఈ వివరాలు చెరువు డైరీలో సేవ్ చేయనా?
        (Shall I save these details to the pond diary?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_session → HTTP 201; payload {"pondId":"pond-2","report":{"text":"రెండో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, ఇప్పుడే ఆక్సిజన్ కొలిచాను, రెండు పాయింట్ ఎనిమిది వచ్చింది","symptoms":["at_edge"]},"since":null,"feed":null,"tested":true,"readings":[{"param":"do","value":2.8,"unit":"mg/L","takenAt":"2026-12-10T19:20:40.948Z"}],"feedLeft":null}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict urgent

```

```text
=== 2. Watch (Report a problem) (mode: emergency) ===
APP:    ఏం జరిగిందో చెప్పండి.
        (Tell me what is happening at the pond.)
FARMER: ఒకటో చెరువులో నిన్నటి నుంచి రొయ్యలు సరిగా మేత తినడం లేదు
        [AI, 2569 ms: kind="problem", pond="pond-1", symptoms=["off_feed"], sinceDays=1, linkTe="అయ్యో, రొయ్యలు సరిగా మేత తినడం లేదా.", linkEn="Oh, the prawns aren’t eating their feed properly."]
APP:    అయ్యో, రొయ్యలు సరిగా మేత తినడం లేదా.
        (Oh, the prawns aren’t eating their feed properly.)
        [past-incident lookup: incident #2, 1464 ms]
APP:    రెండో చెరువు (పడమర)లో నలభై రెండు రోజుల క్రితం (30 అక్టోబర్) కూడా ఇలా జరిగింది.
        (This also happened in Pond 2 West 42 days ago (30 Oct).)
APP:    అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?
        (Shall I read what the technician said then?)
FARMER: నిన్న సాయంత్రం ఇరవై కేజీలు వేశాను
        [AI, 1803 ms: kind="daily", pond="pond-1", feedKg=20, linkTe="సరే, నిన్న సాయంత్రం మేత వేశారు.", linkEn="Okay, you gave feed yesterday evening."]
APP:    సరే, నిన్న సాయంత్రం మేత వేశారు.
        (Okay, you gave feed yesterday evening.)
APP:    ఇరవై కేజీలు. సరేనా?
        (20 kg. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
APP:    చెక్ ట్రేలో మేత మిగిలిందా?
        (Was any feed left in the check tray?)
FARMER: అవును, ట్రేలో మేత మిగిలింది
        [AI, 1833 ms: kind="problem", pond="pond-1", symptoms=["off_feed","leftover_feed"], sinceDays=1, feedKg=20, feedLeft=true, yesNo="yes", linkTe="అర్థమైంది, ట్రేలో మేత మిగిలింది.", linkEn="I understand, feed was left in the tray."]
        [code: The AI gave a number the farmer did not say, so it was dropped; The AI gave a 'since when' the farmer did not say, so the farmer's own words are kept instead]
APP:    అర్థమైంది, ట్రేలో మేత మిగిలింది.
        (I understand, feed was left in the tray.)
APP:    సరే.
        (Okay.)
APP:    ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?
        (Did you test oxygen or pH?)
FARMER: ఉదయం టెస్ట్ చేశాను, ఆక్సిజన్ ఐదు పాయింట్ ఒకటి
        [AI, 1722 ms: kind="daily", pond="pond-1", tested=true, readings=[{"param":"do","value":5.1,"unit":null,"time":"morning","yesterday":false}], yesNo="yes", linkTe="సరే, ఉదయం పరీక్ష చేసి ఆక్సిజన్ కొలిచారు.", linkEn="Okay, you tested and measured oxygen this morning."]
        [code: The time of day given is later than now, so the reading is taken as measured now]
APP:    సరే, ఉదయం పరీక్ష చేసి ఆక్సిజన్ కొలిచారు.
        (Okay, you tested and measured oxygen this morning.)
APP:    ఒకటో చెరువు (తూర్పు): ఆక్సిజన్ 5.1 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 1 East: Oxygen (DO) 5.1 mg/L, measured now. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
APP:    ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం కాదు. కానీ మీరు సమస్య చెప్పారు, కాబట్టి జాగ్రత్తగా గమనించండి.
        (Not urgent by the oxygen rule. But you reported a problem, so keep a close watch.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఈ రాత్రి, తెల్లవారుజామున ఆక్సిజన్ మళ్ళీ కొలవండి.
        (Measure oxygen again tonight and early in the morning.)
APP:    తర్వాతి మేతకు ముందు చెక్ ట్రే చూడండి.
        (Look at the check tray before the next feed.)
APP:    రొయ్యలను, నీటి రంగును గమనించి నోట్ చేయండి.
        (Watch the prawns and the water colour, and note what you see.)
APP:    అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌ను సంప్రదించండి.
        (Contact a qualified aquaculture technician.)
APP:    ఈ వివరాలు చెరువు డైరీలో సేవ్ చేయనా?
        (Shall I save these details to the pond diary?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_session → HTTP 201; payload {"pondId":"pond-1","report":{"text":"ఒకటో చెరువులో నిన్నటి నుంచి రొయ్యలు సరిగా మేత తినడం లేదు","symptoms":["off_feed","leftover_feed"]},"since":{"text":"ఒకటో చెరువులో నిన్నటి నుంచి రొయ్యలు సరిగా మేత తినడం లేదు","days":1},"feed":{"text":"నిన్న సాయంత్రం ఇరవై కేజీలు వేశాను","kg":20},"tested":true,"readings":[{"param":"do","value":5.1,"unit":"mg/L","takenAt":"2026-12-10T19:19:33.315Z"}],"feedLeft":true}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict watch

```

```text
=== 3. Daily entry (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఈ రోజు రెండో చెరువులో ముప్పై రెండు కేజీల మేత వేశాను, నిన్న సాయంత్రం ఆక్సిజన్ నాలుగు పాయింట్ ఆరు
        [AI, 2514 ms: kind="daily", pond="pond-2", feedKg=32, tested=true, readings=[{"param":"do","value":4.6,"unit":null,"time":"evening","yesterday":true}], linkTe="సరే, వివరాలు అర్థమయ్యాయి.", linkEn="Okay, I understand the details."]
APP:    సరే, వివరాలు అర్థమయ్యాయి.
        (Okay, I understand the details.)
APP:    రెండో చెరువు (పడమర): మేత 32 కేజీలు; ఆక్సిజన్ 4.6 mg/L, నిన్న సాయంత్రం. ఇది సేవ్ చేయనా?
        (Pond 2 West: feed 32 kg; Oxygen (DO) 4.6 mg/L, yesterday evening. Shall I save this?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    ఆక్సిజన్ సరిగా ఉంది, ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం ఏమీ లేదు.
        (Oxygen is fine, nothing urgent by the oxygen rule.)
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_daily → HTTP 201; payload {"pondId":"pond-2","feed":{"text":"ఈ రోజు రెండో చెరువులో ముప్పై రెండు కేజీల మేత వేశాను, నిన్న సాయంత్రం ఆక్సిజన్ నాలుగు పాయింట్ ఆరు","kg":32},"readings":[{"param":"do","value":4.6,"unit":"mg/L","takenAt":"2026-12-10T12:30:00.000Z"}]}]
APP:    సేవ్ అయింది.
        (Saved.)
--- ended at step "done", outcome saved, verdict calm

```

```text
=== 4. Trend question (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రెండో చెరువులో ఈ వారం ఆక్సిజన్ ఎలా ఉంది?
        [AI, 2026 ms: kind="question", pond="pond-2", question={"kind":"trend","param":"do","ponds":["pond-2"],"recordIds":["r:27","r:25","r:23","r:21","r:19"]}, linkTe="ఈ వారం ఆక్సిజన్ వివరాలు చూస్తున్నారు.", linkEn="You’re checking this week’s oxygen readings."; 7 records fetched by code]
APP:    ఈ వారం ఆక్సిజన్ వివరాలు చూస్తున్నారు.
        (You’re checking this week’s oxygen readings.)
APP:    రెండో చెరువు (పడమర), ఆక్సిజన్, చివరి 7 కొలతలు: ఏడు రోజుల క్రితం (4 డిసెంబర్) 5.2 mg/L, నిన్న (10 డిసెంబర్) 4.8 mg/L. తగ్గింది.
        (Pond 2 West, Oxygen (DO), last 7 readings: 5.2 mg/L 7 days ago, 4.8 mg/L yesterday; it went down.)
APP:    అతి తక్కువ 4.8 mg/L, మొన్న (9 డిసెంబర్).
        (The lowest was 4.8 mg/L, 2 days ago (9 Dec).)
APP:    ఇంకా ఏమైనా అడగండి, లేకపోతే అంతే అనండి.
        (Ask something else, or say 'that's all' (అంతే).)
FARMER: అంతే
        [no AI call: intent]
APP:    సరే.
        (Okay.)
--- ended at step "done", outcome -, verdict -

```

Also checked in the real app (browser, Judge view on): the Home mic → typed a daily entry → read-back with
"yesterday evening" → "అవును" → "Oxygen is fine, nothing urgent by the oxygen rule" → saved.

## 4. Entry points, paths and endings (for the flow diagram)

Entry points:
1. **Home big mic** → `home`. The AI's kind decides:
   - problem (or no AI answer) → **Report** path
   - daily → **Today's entry** path
   - question → **Ask** path
   - technician → **What the technician said** (old engine, exact words)
2. **Report a problem** tile → Report path.
3. **Ask about my ponds** tile → Ask path.
4. **What the technician said** tile → old After the call flow (+ Back button).
5. **Follow-up** card on Home → old follow-up flow.
6. **Checklist** → old checklist flow.
7. **Reload with an unfinished conversation** → the same conversation, paused.

Report path: pond (asked only if unclear) → past-incident lookup → if found: short history line → "shall I read
what the technician said?" (clear yes: full recall; anything else: skipped) → since when → feed → tray (feeding signs
only) → tested? → reading (every number read back; clear yes only) →
- confirmed DO below 4 → **urgent warning** → "shall I save?"
- else verdict (watch: problem and DO ≥ 4, or no reading) → what to do next → "shall I save?"

Today's entry path: what is missing of feed and reading → one read-back of everything → clear yes → verdict line
(calm, or urgent if DO below 4) → saved.

Ask path: AI picks kind and records → code answers (latest / trend / compare / records) → "ask something else, or
say that's all" → loop or end.

Endings: **saved** (session or daily entry, with "I will check tomorrow" for a report) · **not saved** (no at
"shall I save?") · **cancelled** (stop) · **ended** (that's all, in Ask) · **handed to** After the call. A save that
fails says so and offers to try again.

## 5. Every new fixed Telugu sentence

Conversation lines (`shared/speech/linesV2.ts`):

| Telugu | English |
|---|---|
| చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న. | Go ahead: a problem at a pond, today's entry, or any question. |
| ఈ రోజు వివరాలు చెప్పండి. ఉదాహరణకు, రెండో చెరువులో మేత ఎంత వేశారు, ఆక్సిజన్ ఎంత. | Tell me today's entry. For example: the feed you gave in Pond 2, and the oxygen. |
| చెక్ ట్రేలో మేత మిగిలిందా? | Was any feed left in the check tray? |
| ఈ రోజు ఎంత మేత వేశారు? | How much feed did you give today? |
| ఈ రోజు ఆక్సిజన్ కొలిచారా? కొలిస్తే విలువ, ఎప్పుడు కొలిచారో చెప్పండి. లేకపోతే లేదు అనండి. | Did you measure oxygen today? If so, tell me the value and when. If not, say no. |
| కొలత, ఎప్పుడు కొలిచారో చెప్పండి. ఉదాహరణకు, ఉదయం ఆక్సిజన్ రెండు పాయింట్ ఎనిమిది. | Tell me the reading and when you took it, e.g. "this morning, oxygen two point eight". |
| ఏ వివరాలూ వినబడలేదు. మేత ఎంత వేశారు, లేదా ఏ కొలత తీసుకున్నారో చెప్పండి. | I did not get any details. Tell me the feed you gave or a reading you took. |
| సేవ్ అయింది. | Saved. |
| ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం కాదు. కానీ మీరు సమస్య చెప్పారు, కాబట్టి జాగ్రత్తగా గమనించండి. | Not urgent by the oxygen rule. But you reported a problem, so keep a close watch. |
| ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి. | There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch. |
| ఆక్సిజన్ సరిగా ఉంది, ఆక్సిజన్ నియమం ప్రకారం అత్యవసరం ఏమీ లేదు. | Oxygen is fine, nothing urgent by the oxygen rule. |
| అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా? | Shall I read what the technician said then? |
| సరే, టెక్నీషియన్ చెప్పింది మీ మాటల్లోనే సేవ్ చేస్తాను. | Okay, I will save what the technician said, in your own words. |
| ఏ చెరువు గురించి? చెరువు పేరు, ఏ కొలత కావాలో చెప్పండి. | Which pond, and which reading? Ask again with the pond and the reading. |
| దీనికి రికార్డు లేదు. | There is no record for that. |

Composed by code (the parts in ‹ › are filled from checked data):

| Telugu | English |
|---|---|
| ‹చెరువు›: ‹ఆక్సిజన్› ‹2.8› mg/L, ‹ఇప్పుడే కొలిచారు / ఈ రోజు ఉదయం / నిన్న సాయంత్రం›. సరేనా? | ‹Pond›: ‹Oxygen› ‹2.8› mg/L, ‹measured now / this morning / yesterday evening›. Correct? |
| ఇదే చెరువులో ‹నలభై రెండు రోజుల క్రితం› కూడా ఇలా జరిగింది. / ‹చెరువు›లో ‹…› కూడా ఇలా జరిగింది. | This also happened in this pond / in ‹Pond› ‹42 days ago›. |
| ఈ రోజు ఆక్సిజన్ రికార్డులో ఉంది: ‹5.1› mg/L. | Today's oxygen is already in the records: ‹5.1› mg/L. |
| ఈ రోజు మేత రికార్డులో ఉంది: ‹30› కేజీలు. | Today's feed is already in the records: ‹30› kg. |
| ‹చెరువు›: మేత ‹30› కేజీలు; ‹ఆక్సిజన్› ‹5.2› mg/L, ‹నిన్న సాయంత్రం›. ఇది సేవ్ చేయనా? | ‹Pond›: feed ‹30› kg; ‹Oxygen› ‹5.2› mg/L, ‹yesterday evening›. Shall I save this? |
| ‹చెరువు›: చివరి ‹ఆక్సిజన్› ‹4.8› mg/L, ‹నిన్న›. | ‹Pond›: the last ‹Oxygen› was ‹4.8› mg/L, ‹yesterday›. |
| ‹చెరువు›, ‹ఆక్సిజన్›, చివరి ‹7› కొలతలు: ‹…› ‹5.2› mg/L, ‹…› ‹4.8› mg/L. పెరిగింది / తగ్గింది / దాదాపు అలాగే ఉంది. | ‹Pond›, ‹Oxygen›, last ‹7› readings: …; it went up / down / stayed about the same. |
| అతి తక్కువ ‹4.8› mg/L, ‹మొన్న›. | The lowest was ‹4.8› mg/L, ‹2 days ago›. |

Time words: తెల్లవారుజామున (early morning), ఉదయం (morning), మధ్యాహ్నం (afternoon), సాయంత్రం (evening),
రాత్రి (night), with ఈ రోజు (today) or నిన్న (yesterday) before them.

The urgent warning reuses existing lines (oxygen below four, check the aerators, measure again shortly, call a
technician now); nothing new there.

Screen text:

| Telugu | English |
|---|---|
| ఈ రోజు వివరాలు | Today's entry (title and tag) |
| మాట్లాడండి | Speak (Home mic title) |
| చెప్పండి | Listening (Home mic stage chip) |
| ఫాలో-అప్ | Follow-up (title) |
| ఆపాను. కొనసాగించడానికి ప్లే నొక్కండి. | Paused. Tap play to continue. |
| వెనక్కి | Back |

New sample answers (Judge view, tapped instead of speaking):

| Telugu | English |
|---|---|
| రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8 | Pond 2: prawns dying, oxygen 2.8 (urgent) |
| రెండో చెరువులో నిన్నటి నుంచి రొయ్యలు మేత తినడం లేదు | Pond 2: off-feed since yesterday |
| రెండో చెరువులో ఈ రోజు ముప్పై కేజీల మేత వేశాను, ఉదయం ఆక్సిజన్ 5.2 | Daily entry: Pond 2, 30 kg feed, oxygen 5.2 this morning |
| రెండో చెరువులో ఈ వారం ఆక్సిజన్ ఎలా ఉంది? | How has oxygen been in Pond 2 this week? |
| అవును, మేత మిగిలింది | Yes, feed was left |
| లేదు, ట్రే ఖాళీగా ఉంది | No, the tray was empty |

The linking sentences are written by the AI each time (not fixed); each one passed `checkLink` or was dropped.
