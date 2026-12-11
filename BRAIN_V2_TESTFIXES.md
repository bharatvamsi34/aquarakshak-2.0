# Brain v2: fixes from testing (second round)

Branch `brain-v2`. Five commits, one per group plus one fix from the live runs. All 394 tests pass and the
typecheck is clean. The choices made are at the end of [DECISIONS.md](DECISIONS.md), under "Fixes from testing
(second round)".

| # | Fix | Commit |
|---|-----|--------|
| 1 | "Number not clear" only for a reading said as two bare digits; numbers for different facts use the AI's facts, then the pond is asked | 8654b87 |
| 2 | AI limit 7 s (browser 7.5 s), "understanding" stays on; the keyword fallback no longer says "not clear" for that sentence | 8654b87 |
| 3 | Every fact from every turn goes into the checklist (since, tray, not tested, new signs, numbers on an optional question) | 8654b87 |
| 4 | "Cannot measure / no meter" skips the reading and goes to the no-reading verdict | 8654b87 |
| 5 | A comparison says which pond is lower, plus the low-oxygen warning if a value is below 4 | 224a921 |
| 6 | A daily entry with no reading just says saved | 224a921 |
| 7 | Stricter linking-sentence instruction; code drops a sentence that names a topic the farmer did not say | 224a921 |
| 8 | Never two acknowledgements in a row | 224a921 |
| 9 | The follow-up uses the turn call and skips what was already answered | 8a3d99a, 3e67a82 |
| 10 | The technician's advice is split by the AI; code accepts only exact pieces of the farmer's words; only the medicine piece is flagged | 8a3d99a |
| 11 | "In your other pond, ‹name›" | 224a921 |
| 12 | Judge panel: no natural-voice line in v2; no "nothing it could use" beside found facts | f4d42f7 |
| 13 | Oxygen saved as ppm shown and spoken as mg/L (same number; the database unchanged) | f4d42f7 |
| 14 | No step counter and no progress bar in any mode | f4d42f7 |
| 15 | వద్దు, ఒద్దు, వద్దండి, వద్దులే, అక్కర్లేదు, అవసరం లేదు and spoken spellings are a clear no | 224a921 |

## Live transcripts (real model `gpt-6-luna`, typed farmer answers)

The `[ ]` lines show what happened underneath. These runs took 19 model calls in all (15 for the full run, plus
4 for the item 9 re-run after its fix).

```text
=== Item 1: two numbers for different facts (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.
        [AI, 1811 ms: kind="problem", symptoms=["off_feed","leftover_feed"], sinceDays=2, feedKg=25, feedLeft=true, linkTe="అయ్యో, రొయ్యలు మేత సరిగా తినడం లేదు, ట్రేలో మిగిలింది."]
APP:    అయ్యో, రొయ్యలు మేత సరిగా తినడం లేదు, ట్రేలో మిగిలింది.
        (Oh, the prawns aren’t eating properly, and some feed was left in the tray.)
APP:    ఏ చెరువు? ఒకటో చెరువు లేదా రెండో చెరువు?
        (Which pond? Pond 1 East or Pond 2 West?)
FARMER: రెండో చెరువు
        [AI, 1699 ms: kind="problem", pond="pond-2", symptoms=["off_feed","leftover_feed"], sinceDays=2, feedKg=25, feedLeft=true, linkTe="సరే, అర్థమైంది."]
        [code: The AI gave a number the farmer did not say, so it was dropped; The AI gave a 'since when' the farmer did not say, so the farmer's own words are kept instead]
APP:    సరే, అర్థమైంది.
        (Okay, I understand.)
APP:    ఇరవై ఐదు కేజీలు. సరేనా?
        (25 kg. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
        [past-incident lookup: incident #2, 2096 ms]
APP:    ఇదే చెరువులో నలభై రెండు రోజుల క్రితం (30 అక్టోబర్) కూడా ఇలా జరిగింది.
        (This also happened in this pond 42 days ago (30 Oct).)
APP:    అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?
        (Shall I read what the technician said then?)
FARMER: వద్దు
        [no AI call: clear_yes_no]
APP:    సరే.
        (Okay.)
APP:    ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?
        (Did you test oxygen or pH?)
FARMER: లేదు
        [no AI call: clear_yes_no]
APP:    దయచేసి ఇప్పుడే ఆక్సిజన్ కొలవండి. కొలిచాక విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.
        (Please measure oxygen now and tell me the value, or say 'later'.)
FARMER: తర్వాత
        [no AI call: intent]
APP:    ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి.
        (There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఆక్సిజన్ ఇంకా కొలవలేదు. వీలైనంత త్వరగా కొలవండి.
        (Oxygen has not been measured yet. Measure it as soon as you can.)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-2","report":{"text":"రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.","symptoms":["off_feed","leftover_feed"]},"since":{"text":"రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.","days":2},"feed":{"text":"రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.","kg":25},"tested":false,"readings":[],"feedLeft":true}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict watch
=== Item 10: the technician's advice in several steps (What the technician said) (mode: aftercall) ===
APP:    టెక్నీషియన్ చెప్పిన సూచనలు ఒక్కొక్కటిగా చెప్పండి. మొదటిది ఏమిటి?
        (Tell me what the technician said, one step at a time. What was the first step?)
FARMER: రాత్రంతా ఏరేటర్లు నడపండి, రెండు రోజులు మేత సగం తగ్గించండి, ఎకరానికి రెండు లీటర్ల మందు చల్లండి
        [AI, 2427 ms: kind="technician", steps=["రాత్రంతా ఏరేటర్లు నడపండి","రెండు రోజులు మేత సగం తగ్గించండి","ఎకరానికి రెండు లీటర్ల మందు చల్లండి"], linkTe="సరే, సూచనలు అర్థమయ్యాయి."]
APP:    3 సూచనలు విన్నాను. ఒక్కొక్కటి చదివి సేవ్ చేస్తాను.
        (I heard 3 steps. I will read each one back and save it.)
APP:    మీరు చెప్పింది: “రాత్రంతా ఏరేటర్లు నడపండి”. సరేనా?
        (You said (your exact words, above): “రాత్రంతా ఏరేటర్లు నడపండి”. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
        [saved: save_tech_step → HTTP 201; payload {"pondId":"pond-2","text":"రాత్రంతా ఏరేటర్లు నడపండి"}]
APP:    సరే, సేవ్ చేశాను.
        (Okay, saved.)
APP:    మీరు చెప్పింది: “రెండు రోజులు మేత సగం తగ్గించండి”. సరేనా?
        (You said (your exact words, above): “రెండు రోజులు మేత సగం తగ్గించండి”. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
        [saved: save_tech_step → HTTP 201; payload {"pondId":"pond-2","text":"రెండు రోజులు మేత సగం తగ్గించండి"}]
APP:    సరే, సేవ్ చేశాను.
        (Okay, saved.)
APP:    ఇది మందు, మోతాదు లేదా పరిమాణం గురించి. మీ మాటల్లోనే సేవ్ చేస్తాను. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి. ఇది చెక్‌లిస్ట్‌లో రాదు.
        (This is about a medicine, quantity or dose. I will save it in your exact words only. Confirm it again with your technician. It will not go on the checklist.)
APP:    మీరు చెప్పింది: “ఎకరానికి రెండు లీటర్ల మందు చల్లండి”. సరేనా?
        (You said (your exact words, above): “ఎకరానికి రెండు లీటర్ల మందు చల్లండి”. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
        [saved: save_tech_step → HTTP 201; payload {"pondId":"pond-2","text":"ఎకరానికి రెండు లీటర్ల మందు చల్లండి"}]
APP:    సరే, సేవ్ చేశాను.
        (Okay, saved.)
APP:    టెక్నీషియన్ ఇంకా ఏమైనా చెప్పారా?
        (Did the technician say anything else?)
FARMER: లేదు
        [no AI call: clear_yes_no]
APP:    అన్నీ సేవ్ అయ్యాయి. పనుల చెక్‌లిస్ట్ కింద ఉంది.
        (All saved. The task checklist is below.)
        [technician steps saved: ["రాత్రంతా ఏరేటర్లు నడపండి","రెండు రోజులు మేత సగం తగ్గించండి","ఎకరానికి రెండు లీటర్ల మందు చల్లండి"]]
--- ended at step "done", outcome saved, verdict -
```

```text
=== Item 3: facts given while answering another question (Report) (mode: emergency) ===
APP:    ఏం జరిగిందో చెప్పండి.
        (Tell me what is happening at the pond.)
FARMER: రెండో చెరువులో రొయ్యలు మేత సరిగా తినడం లేదు
        [AI, 1758 ms: kind="problem", pond="pond-2", symptoms=["off_feed"], linkTe="రొయ్యలు మేత సరిగా తినడం లేదని అర్థమైంది."]
APP:    రొయ్యలు మేత సరిగా తినడం లేదని అర్థమైంది.
        (I understand the prawns are not eating feed properly.)
        [past-incident lookup: incident #2, 1284 ms]
APP:    ఇదే చెరువులో నలభై రెండు రోజుల క్రితం (30 అక్టోబర్) కూడా ఇలా జరిగింది.
        (This also happened in this pond 42 days ago (30 Oct).)
APP:    అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?
        (Shall I read what the technician said then?)
FARMER: వద్దు. నిన్నటి నుంచి ఇలా ఉంది, ఆక్సిజన్ ఇంకా కొలవలేదు
        [AI, 1917 ms: kind="problem", pond="pond-2", symptoms=["off_feed"], sinceDays=1, tested=false, yesNo="no", linkTe="వద్దన్నారు; నిన్నటి నుంచి మేత సరిగా తినడం లేదు, ఆక్సిజన్ కొలవలేదు."]
        [code: The AI's linking sentence failed a check, so it is not spoken]
APP:    సరే.
        (Okay.)
APP:    చివరిసారి ఎంత మేత వేశారు?
        (How much feed did you give last time?)
FARMER: ఇరవై కేజీలు
        [AI, 1985 ms: kind="none", feedKg=20, linkTe="ఇరవై కేజీలు చెప్పారు."]
        [code: The AI's linking sentence failed a check, so it is not spoken]
APP:    ఇరవై కేజీలు. సరేనా?
        (20 kg. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
APP:    చెక్ ట్రేలో మేత మిగిలిందా?
        (Was any feed left in the check tray?)
FARMER: అవును, ట్రేలో మిగిలింది
        [AI, 2156 ms: kind="problem", pond="pond-2", symptoms=["off_feed","leftover_feed"], sinceDays=1, feedKg=20, feedLeft=true, tested=false, yesNo="yes", linkTe="అవును, ట్రేలో మేత మిగిలింది."]
        [code: The AI gave a number the farmer did not say, so it was dropped; The AI gave a 'since when' the farmer did not say, so the farmer's own words are kept instead; The AI's linking sentence named something the farmer did not say, so it is not spoken]
APP:    సరే.
        (Okay.)
APP:    ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి.
        (There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఆక్సిజన్ ఇంకా కొలవలేదు. వీలైనంత త్వరగా కొలవండి.
        (Oxygen has not been measured yet. Measure it as soon as you can.)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-2","report":{"text":"రెండో చెరువులో రొయ్యలు మేత సరిగా తినడం లేదు","symptoms":["off_feed","leftover_feed"]},"since":{"text":"వద్దు. నిన్నటి నుంచి ఇలా ఉంది, ఆక్సిజన్ ఇంకా కొలవలేదు","days":1},"feed":{"text":"ఇరవై కేజీలు","kg":20},"tested":false,"readings":[],"feedLeft":true}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict watch
```

```text
=== Item 4: cannot measure (Report) (mode: emergency) ===
APP:    ఏం జరిగిందో చెప్పండి.
        (Tell me what is happening at the pond.)
FARMER: ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, ఈ రోజు ఉదయం నుంచి
        [AI, 2101 ms: kind="problem", pond="pond-1", symptoms=["at_edge"], sinceDays=0, linkTe="రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి."]
APP:    రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి.
        (The prawns are coming to the edge.)
        [past-incident lookup: incident #2, 1322 ms]
APP:    మీ మరో చెరువు, రెండో చెరువు (పడమర)లో నలభై రెండు రోజుల క్రితం (30 అక్టోబర్) కూడా ఇలా జరిగింది.
        (This also happened in your other pond, Pond 2 West, 42 days ago (30 Oct).)
APP:    అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?
        (Shall I read what the technician said then?)
FARMER: వద్దు
        [no AI call: clear_yes_no]
APP:    సరే.
        (Okay.)
APP:    చివరిసారి ఎంత మేత వేశారు?
        (How much feed did you give last time?)
FARMER: ముప్పై కేజీలు
        [AI, 1897 ms: kind="daily", feedKg=30, linkTe="ముప్పై కేజీలు మేత వేశారు."]
        [code: The AI's linking sentence failed a check, so it is not spoken]
APP:    ముప్పై కేజీలు. సరేనా?
        (30 kg. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
APP:    ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?
        (Did you test oxygen or pH?)
FARMER: మీటర్ పాడైంది, కొలవలేను
        [AI, 1568 ms: kind="none", tested=false, cannotMeasure=true, linkTe="మీటర్ పాడైందని అర్థమైంది."]
APP:    ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి.
        (There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఆక్సిజన్ ఇంకా కొలవలేదు. వీలైనంత త్వరగా కొలవండి.
        (Oxygen has not been measured yet. Measure it as soon as you can.)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-1","report":{"text":"ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, ఈ రోజు ఉదయం నుంచి","symptoms":["at_edge"]},"since":{"text":"ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, ఈ రోజు ఉదయం నుంచి","days":0},"feed":{"text":"ముప్పై కేజీలు","kg":30},"tested":false,"readings":[],"feedLeft":null}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict watch
```

```text
=== Item 9: follow-up check-in (mode: followup) ===
APP:    రెండో చెరువు: నిన్న (11 డిసెంబర్) మీరు చెప్పారు: రొయ్యలు మేత తినడం లేదు, చెక్ ట్రేలో మేత మిగిలింది
        (Pond 2 West: yesterday (11 Dec) you reported: Prawns off-feed, Feed left in check tray)
APP:    ఇప్పుడు రొయ్యలు మేత బాగా తింటున్నాయా?
        (Are the prawns eating well now?)
FARMER: ఇప్పుడు బాగానే తింటున్నాయి, ఉదయం ఆక్సిజన్ ఐదు పాయింట్ రెండు వచ్చింది
        [AI, 2055 ms: kind="daily", feedLeft=false, tested=true, readings=[{"param":"do","value":5.2,"unit":null,"time":"morning","yesterday":false}], linkTe="సరే, ఇప్పుడు బాగానే తింటున్నాయి, ఉదయం ఆక్సిజన్ వచ్చింది."]
        [code: The AI's linking sentence failed a check, so it is not spoken]
APP:    మేత మెరుగైంది.
        (Feeding has improved.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 5.2 mg/L, ఈ రోజు ఉదయం. సరేనా?
        (Pond 2 West: Oxygen (DO) 5.2 mg/L, this morning. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
APP:    ఇంకా ఏమైనా కొలత ఉందా?
        (Any other reading?)
FARMER: లేదు
        [no AI call: clear_yes_no]
APP:    కొలతలు:
        (What was measured:)
APP:    ఆక్సిజన్: 5.2 mg/L
        (Oxygen (DO): 5.2 mg/L)
APP:    ఆక్సిజన్ నాలుగు కంటే తక్కువ లేదు.
        (Oxygen is not below 4 mg/L.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఈ రాత్రి, తెల్లవారుజామున ఆక్సిజన్ మళ్ళీ కొలవండి.
        (Measure oxygen again tonight and early in the morning.)
APP:    రొయ్యలను, నీటి రంగును గమనించి నోట్ చేయండి.
        (Watch the prawns and the water colour, and note what you see.)
APP:    అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌ను సంప్రదించండి.
        (Contact a qualified aquaculture technician.)
APP:    ఈ ఫాలో-అప్ డైరీలో సేవ్ చేయనా?
        (Shall I save this follow-up to the diary?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_followup → HTTP 201; payload {"pondId":"pond-2","concernId":3,"feedingImproved":true,"readings":[{"param":"do","value":5.2,"unit":"mg/L","takenAt":"2026-12-12T01:30:00.000Z"}]}]
APP:    సేవ్ అయింది. ఈ సమస్యను ముగించాను.
        (Saved. This concern is now closed.)
--- ended at step "done", outcome saved, verdict -
```

```text
=== Item 10: the technician's advice in several steps (What the technician said) (mode: aftercall) ===
APP:    టెక్నీషియన్ చెప్పిన సూచనలు ఒక్కొక్కటిగా చెప్పండి. మొదటిది ఏమిటి?
        (Tell me what the technician said, one step at a time. What was the first step?)
FARMER: రాత్రంతా ఏరేటర్లు నడపండి, రెండు రోజులు మేత సగం తగ్గించండి, ఎకరానికి రెండు లీటర్ల మందు చల్లండి
        [AI, 2427 ms: kind="technician", steps=["రాత్రంతా ఏరేటర్లు నడపండి","రెండు రోజులు మేత సగం తగ్గించండి","ఎకరానికి రెండు లీటర్ల మందు చల్లండి"], linkTe="సరే, సూచనలు అర్థమయ్యాయి."]
APP:    3 సూచనలు విన్నాను. ఒక్కొక్కటి చదివి సేవ్ చేస్తాను.
        (I heard 3 steps. I will read each one back and save it.)
APP:    మీరు చెప్పింది: “రాత్రంతా ఏరేటర్లు నడపండి”. సరేనా?
        (You said (your exact words, above): “రాత్రంతా ఏరేటర్లు నడపండి”. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
        [saved: save_tech_step → HTTP 201; payload {"pondId":"pond-2","text":"రాత్రంతా ఏరేటర్లు నడపండి"}]
APP:    సరే, సేవ్ చేశాను.
        (Okay, saved.)
APP:    మీరు చెప్పింది: “రెండు రోజులు మేత సగం తగ్గించండి”. సరేనా?
        (You said (your exact words, above): “రెండు రోజులు మేత సగం తగ్గించండి”. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
        [saved: save_tech_step → HTTP 201; payload {"pondId":"pond-2","text":"రెండు రోజులు మేత సగం తగ్గించండి"}]
APP:    సరే, సేవ్ చేశాను.
        (Okay, saved.)
APP:    ఇది మందు, మోతాదు లేదా పరిమాణం గురించి. మీ మాటల్లోనే సేవ్ చేస్తాను. టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి. ఇది చెక్‌లిస్ట్‌లో రాదు.
        (This is about a medicine, quantity or dose. I will save it in your exact words only. Confirm it again with your technician. It will not go on the checklist.)
APP:    మీరు చెప్పింది: “ఎకరానికి రెండు లీటర్ల మందు చల్లండి”. సరేనా?
        (You said (your exact words, above): “ఎకరానికి రెండు లీటర్ల మందు చల్లండి”. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
        [saved: save_tech_step → HTTP 201; payload {"pondId":"pond-2","text":"ఎకరానికి రెండు లీటర్ల మందు చల్లండి"}]
APP:    సరే, సేవ్ చేశాను.
        (Okay, saved.)
APP:    టెక్నీషియన్ ఇంకా ఏమైనా చెప్పారా?
        (Did the technician say anything else?)
FARMER: లేదు
        [no AI call: clear_yes_no]
APP:    అన్నీ సేవ్ అయ్యాయి. పనుల చెక్‌లిస్ట్ కింద ఉంది.
        (All saved. The task checklist is below.)
        [technician steps saved: ["రాత్రంతా ఏరేటర్లు నడపండి","రెండు రోజులు మేత సగం తగ్గించండి","ఎకరానికి రెండు లీటర్ల మందు చల్లండి"]]
--- ended at step "done", outcome saved, verdict -
```

```text
=== Comparison question (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రెండు చెరువుల్లో ఆక్సిజన్ ఎక్కడ తక్కువ ఉంది?
        [AI, 1705 ms: kind="question", question={"kind":"compare","param":"do","ponds":["pond-1","pond-2"],"recordIds":["r:29","r:13"]}, linkTe="రెండు చెరువుల్లో ఆక్సిజన్ గురించి అడిగారు."; 15 records fetched by code]
        [code: The AI's linking sentence failed a check, so it is not spoken]
APP:    ఒకటో చెరువు (తూర్పు): చివరి ఆక్సిజన్ 5.1 mg/L, మొన్న (10 డిసెంబర్).
        (Pond 1 East: the last Oxygen (DO) was 5.1 mg/L, 2 days ago (10 Dec).)
APP:    రెండో చెరువు (పడమర): చివరి ఆక్సిజన్ 5.2 mg/L, ఈ రోజు (12 డిసెంబర్).
        (Pond 2 West: the last Oxygen (DO) was 5.2 mg/L, today (12 Dec).)
APP:    ఒకటో చెరువు (తూర్పు)లో ఆక్సిజన్ తక్కువ ఉంది.
        (Oxygen (DO) is lower in Pond 1 East.)
APP:    ఇంకా ఏమైనా అడగండి, లేకపోతే అంతే అనండి.
        (Ask something else, or say 'that's all' (అంతే).)
FARMER: అంతే
        [no AI call: intent]
APP:    సరే.
        (Okay.)
--- ended at step "done", outcome -, verdict -
```

## Tests added

- `shared/engine/brainflow.test.ts` (16 new):
  - item 1: two numbers for different facts;
  - item 2: the same sentence with no AI answer;
  - item 1: split digits still unclear;
  - item 3: facts given at the history question (with and without the AI);
  - item 4: cannot measure (with and without the AI);
  - item 5: comparison conclusion and warning;
  - item 6: daily entry with no reading;
  - item 7: ungrounded linking sentence dropped;
  - item 8: one acknowledgement;
  - item 11: "your other pond";
  - item 9: follow-up reading said with the feeding answer, and "not measured / meter broken";
  - item 10: advice saved step by step, a split that is not exact is refused, and the split from the Home mic;
  - item 13: ppm said as mg/L.
- `shared/brain/turn.test.ts` (2 new): `checkSteps` (exact pieces, in order) and `linkGrounded` (topics the farmer
  did not say).
- `shared/nlu/nlu.test.ts` (1 new): the spoken forms of no; the weak yes unchanged.
- `shared/brain/brain.test.ts` (1 new): Judge view never says "nothing it could use" for a brain v2 answer.
- `server/src/brain.turn.test.ts` (1 new): the follow-up and technician turns are accepted and described to the
  model; an unknown mode is refused.
- `web/src/conversation/brainv2.browser.test.ts` (1 new): the follow-up in the real hook sends a turn call, and the
  reading is read back without "have you measured again?".
- `web/src/screens/judgeLayout.render.test.ts` (2 new): no natural-voice line in v2; ppm shown as mg/L on Home, the
  pond card, the diary and the guidance.

## Tests changed

- `web/src/screens/judgeLayout.render.test.ts`, test 8: was "the progress: Step N of 7 and a seven-part bar"; now
  "no step counter and no progress bar in any mode".
- `shared/brain/turn.test.ts`: the shape test also rejects a bad `cannotMeasure` and a bad `steps`; the base turn
  gained the two new fields.
- `shared/engine/brainflow.test.ts`, `server/src/brain.turn.test.ts`, `web/src/conversation/brainv2.browser.test.ts`:
  the sample AI answers gained `cannotMeasure: null, steps: []`.
- `web/src/conversation/brainv2.browser.test.ts`: the browser's wait is now 7.5 s (was 4.5 s).

Deleted: none.

---

# Round 3 of testing fixes

Three commits: f4c3b42 (group 1: items 1, 2, 3), b8e0c3a (group 2: items 6, 7, 8, 9), 31b1a4b (group 3: items 4, 5, 10).
All 410 tests pass and the typecheck is clean. The choices made are in [DECISIONS.md](DECISIONS.md), under "Fixes from
testing (third round)".

## Live transcripts (real model `gpt-6-luna`, typed farmer answers, 6 model calls)

```text
=== Round 3, item 1: an unclear reading inside a longer sentence (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, కొన్ని చనిపోయాయి. ఇప్పుడే ఆక్సిజన్ రెండు ఎనిమిది వచ్చింది
        [AI, 2736 ms: kind="problem", pond="pond-1", symptoms=["at_edge","mortality"], readings=[{"param":"do","value":2.8,"unit":null,"time":null,"yesterday":false}], linkTe="అయ్యో, రొయ్యలు గట్టు దగ్గరకు వస్తూ కొన్ని చనిపోయాయి."]
        [code: The AI gave a number the farmer did not say, so it was dropped]
APP:    సంఖ్య స్పష్టంగా లేదు. రెండు పాయింట్ ఎనిమిది లాగా, పాయింట్‌తో చెప్పండి.
        (The number was not clear. Please say it with 'point', like 'two point eight'.)
FARMER: రెండు పాయింట్ ఎనిమిది
        [AI, 3994 ms: kind="problem", pond="pond-1", symptoms=["at_edge","mortality"], readings=[{"param":"do","value":2.8,"unit":null,"time":"early_morning","yesterday":false}], linkTe="సరే, అర్థమైంది."]
        [code: The AI gave a time of day the farmer did not say, so the reading is taken as measured now]
APP:    సరే, అర్థమైంది.
        (Okay, understood.)
APP:    ఒకటో చెరువు (తూర్పు): ఆక్సిజన్ 2.8 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 1 East: Oxygen (DO) 2.8 mg/L, measured now. Correct?)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-1","report":{"text":"ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, కొన్ని చనిపోయాయి. ఇప్పుడే ఆక్సిజన్ రెండు ఎనిమిది వచ్చింది","symptoms":["at_edge","mortality"]},"since":null,"feed":null,"tested":true,"readings":[{"param":"do","value":2.8,"unit":"mg/L","takenAt":"2026-12-11T08:05:11.239Z"}],"feedLeft":null}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict urgent
```

```text
=== Round 3, item 2: since when, from the since phrase (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.
        [AI, 2131 ms: kind="problem", symptoms=["off_feed","leftover_feed"], sinceDays=2, feedKg=25, feedLeft=true, linkTe="అయ్యో, రొయ్యలు మేత సరిగా తినడం లేదు."]
APP:    అయ్యో, రొయ్యలు మేత సరిగా తినడం లేదు.
        (Oh, the prawns aren’t eating the feed properly.)
APP:    ఏ చెరువు? ఒకటో చెరువు లేదా రెండో చెరువు?
        (Which pond? Pond 1 East or Pond 2 West?)
FARMER: రెండో చెరువు
        [AI, 2551 ms: kind="none", pond="pond-2", linkTe="సరే, అర్థమైంది."]
APP:    సరే, అర్థమైంది.
        (Okay, understood.)
APP:    ఇరవై ఐదు కేజీలు. సరేనా?
        (25 kg. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
        [past-incident lookup: incident #2, 1631 ms]
APP:    ఇదే చెరువులో నలభై రెండు రోజుల క్రితం (30 అక్టోబర్) కూడా ఇలా జరిగింది.
        (This also happened in this pond 42 days ago (30 Oct).)
APP:    అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?
        (Shall I read what the technician said then?)
FARMER: వద్దు
        [no AI call: clear_yes_no]
APP:    సరే.
        (Okay.)
APP:    ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?
        (Did you test oxygen or pH?)
FARMER: లేదు
        [no AI call: clear_yes_no]
APP:    దయచేసి ఇప్పుడే ఆక్సిజన్ కొలవండి. కొలిచాక విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.
        (Please measure oxygen now and tell me the value, or say 'later'.)
FARMER: తర్వాత
        [no AI call: intent]
APP:    ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి.
        (There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఆక్సిజన్ ఇంకా కొలవలేదు. వీలైనంత త్వరగా కొలవండి.
        (Oxygen has not been measured yet. Measure it as soon as you can.)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-2","report":{"text":"రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.","symptoms":["off_feed","leftover_feed"]},"since":{"text":"రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.","days":2},"feed":{"text":"రొయ్యలు మేత సరిగా తినడం లేదు, రెండు రోజుల నుంచి. నిన్న ఇరవై ఐదు కేజీలు వేశాను, సగం ట్రేలో మిగిలింది.","kg":25},"tested":false,"readings":[],"feedLeft":true}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict watch
```

```text
=== Round 3, item 3: daily entry, oxygen not measured (Home mic) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఒకటో చెరువులో ఈ రోజు ముప్పై కేజీలు మేత వేశాను, ఆక్సిజన్ ఇంకా కొలవలేదు
        [AI, 1750 ms: kind="daily", pond="pond-1", feedKg=30, tested=false, linkTe="సరే, మేత వేసి ఆక్సిజన్ కొలవలేదని అర్థమైంది."]
APP:    సరే, మేత వేసి ఆక్సిజన్ కొలవలేదని అర్థమైంది.
        (Okay, I understand you fed them and have not measured oxygen.)
APP:    ఒకటో చెరువు (తూర్పు): మేత 30 కేజీలు. ఇది సేవ్ చేయనా?
        (Pond 1 East: feed 30 kg. Shall I save this?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_daily → HTTP 201; payload {"pondId":"pond-1","feed":{"text":"ఒకటో చెరువులో ఈ రోజు ముప్పై కేజీలు మేత వేశాను, ఆక్సిజన్ ఇంకా కొలవలేదు","kg":30},"readings":[]}]
APP:    సేవ్ అయింది.
        (Saved.)
--- ended at step "done", outcome saved, verdict -
```

In the item 2 run the model itself gave two days, so the new `since_from_phrase` check had nothing to correct. The case
where the model says "yesterday" is covered by a test.

## Tests added (round 3)

- `shared/engine/brainflow.test.ts` (10): item 1 (with the AI; with no AI and still unclear; "later"), item 2, item 3,
  item 5 ("ఆపు" during the lookup), item 6, item 7, item 8, item 9 (the gloss).
- `web/src/screens/redesign.render.test.ts` (3): item 9 (no "not understood" on a used answer), item 4 (the two choices
  on Home, and start-new), item 10 (next steps only in the card).
- `web/src/conversation/speakLimit.test.ts` (new file, 3): item 5 (the limit grows with length and has a ceiling; a
  voice that never ends is stopped; the conversation speaks through the limit and takes "ఆపు" during a lookup).

## Tests changed (round 3)

- `web/src/screens/judgeVoice.render.test.ts`: the sample-answer guard now reads `if (blocked(text)) return;` (was
  `if (saving.current) return;`), so "ఆపు" works during a lookup.

Deleted: none.

# Round 4 of testing fixes

Commit 29d1b9b. All 498 tests pass (83 new) and both typechecks are clean. The choices are in DECISIONS.md, under
"Fixes from testing (fourth round)".

## Why the Judge sample lost its reading (item 1)

Before the fix, a live run of the sample "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8" went like this:

```
FARMER: రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8
        [AI, 2174 ms: kind="problem", pond="pond-2", symptoms=["mortality"], linkTe="అయ్యో, రొయ్యలు చనిపోతున్నాయని చెప్పారు."]
APP:    అయ్యో, రొయ్యలు చనిపోతున్నాయని చెప్పారు.
        [past-incident lookup: none, 1562 ms]
APP:    ఎప్పటి నుంచి?
        (Since when?)
```

The model left the reading out. Whenever there was an AI answer, the engine used only the AI's readings, so it asked
the next missing fact. Typed "ఆక్సిజన్ 2.8 వచ్చింది" worked only because the model did not miss it there.

The fix is in `checkTurn`: a reading the farmer named plainly that the AI left out is taken by code's own number
reader, and it is still read back. The same applies to a feed amount said with "kg". The sample text is unchanged.

The model is not consistent: in the two runs after the fix, it gave the reading itself. The case where it misses is
covered by tests: `brainflow.test.ts` (round 4, item 1), and the new `judgeSamples.flow.test.ts`, which taps every
sample with an AI answer that missed every fact.

## Item 1 in the app: tapping the sample in Judge view (dev app, real key)

```
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
TAPPED: Pond 2: prawns dying, oxygen 2.8 (urgent) — రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8
        [Judge: Kind problem; Pond 2 West; Signs mortality; Reading do 2.8, measured now (read back)]
APP:    అయ్యో, రొయ్యలు చనిపోతున్నాయని చెప్పారు.
        (I'm sorry, you said the prawns are dying.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 2.8 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 2 West: Oxygen (DO) 2.8 mg/L, measured now. Correct?)
TAPPED: Yes — అవును
APP:    హెచ్చరిక: ఆక్సిజన్ నాలుగు కంటే తక్కువ ఉంది. ఇది రొయ్యలకు ప్రమాదం.
        (Warning: oxygen is below 4 mg/L. This is dangerous for prawns.)
APP:    ఈ వివరాలు చెరువు డైరీలో సేవ్ చేయనా?
        (Shall I save these details to the pond diary?)
        [card: "Low oxygen: act now"; DO 2.8 mg/L, urgent; the three urgent steps]
```

## Live runs with the real key (typed answers, the real server and model)

These were run through the live script, which types the farmer's answers and drives the same engine as the browser.
Item 5's first run was repeated because the script's answer to "how much feed today?" was wrong, so the reading was
never saved; the second run is shown.

```
model gpt-6-luna, flow v2, demo date 2026-12-11, now 2026-12-11T10:53:37.233Z

=== Round 4, item 1: the Judge sample 'Pond 2: prawns dying, oxygen 2.8 (urgent)' (Home) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8
        [AI, 3230 ms: kind="problem", pond="pond-2", symptoms=["mortality"], readings=[{"param":"do","value":2.8,"unit":null,"time":null,"yesterday":false}], linkTe="అయ్యో, రొయ్యలు చనిపోతున్నాయి; ఆక్సిజన్ కూడా చెప్పారు."]
        [code: The AI's linking sentence failed a check, so it is not spoken]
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-2","report":{"text":"రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8","symptoms":["mortality"]},"since":null,"feed":null,"tested":true,"readings":[{"param":"do","value":2.8,"unit":"mg/L","takenAt":"2026-12-11T10:53:40.489Z"}],"feedLeft":null}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict urgent

=== Round 4, item 2: prawns dying, no reading yet (Home, typed) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి
        [AI, 2814 ms: kind="problem", pond="pond-2", symptoms=["mortality"], linkTe="రొయ్యలు చనిపోతున్నాయని అర్థమైంది."]
APP:    రొయ్యలు చనిపోతున్నాయని అర్థమైంది.
        (I understand that prawns are dying.)
APP:    దయచేసి ఇప్పుడే ఆక్సిజన్ కొలవండి. కొలిచాక విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.
        (Please measure oxygen now and tell me the value, or say 'later'.)
FARMER: ఆక్సిజన్ మూడు పాయింట్ ఒకటి
        [AI, 2061 ms: kind="none", tested=true, readings=[{"param":"do","value":3.1,"unit":null,"time":null,"yesterday":false}], linkTe="ఆక్సిజన్ విలువ చెప్పారు, అర్థమైంది."]
APP:    ఆక్సిజన్ విలువ చెప్పారు, అర్థమైంది.
        (You shared the oxygen reading; understood.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 3.1 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 2 West: Oxygen (DO) 3.1 mg/L, measured now. Correct?)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-2","report":{"text":"రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి","symptoms":["mortality"]},"since":null,"feed":null,"tested":true,"readings":[{"param":"do","value":3.1,"unit":"mg/L","takenAt":"2026-12-11T10:53:45.393Z"}],"feedLeft":null}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict urgent

=== Round 4, item 2: prawns at the edge, not measured (Home, typed) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఒకటో చెరువులో రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి
        [AI, 2068 ms: kind="problem", pond="pond-1", symptoms=["at_edge"], linkTe="రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, అర్థమైంది."]
APP:    రొయ్యలు గట్టు దగ్గరకు వస్తున్నాయి, అర్థమైంది.
        (I understand the prawns are coming near the edge.)
APP:    దయచేసి ఇప్పుడే ఆక్సిజన్ కొలవండి. కొలిచాక విలువ చెప్పండి. లేకపోతే తర్వాత అనండి.
        (Please measure oxygen now and tell me the value, or say 'later'.)
FARMER: ఇంకా కొలవలేదు
        [AI, 2184 ms: kind="none", tested=false, linkTe="సరే, ఇంకా కొలవలేదని అర్థమైంది."]
APP:    సరే, ఇంకా కొలవలేదని అర్థమైంది.
        (Okay, I understand you haven’t measured yet.)
        [past-incident lookup: incident #2, 1331 ms]
APP:    మీ మరో చెరువు, రెండో చెరువు (పడమర)లో నలభై రెండు రోజుల క్రితం (30 అక్టోబర్) కూడా ఇలా జరిగింది.
        (This also happened in your other pond, Pond 2 West, 42 days ago (30 Oct).)
APP:    అప్పుడు టెక్నీషియన్ ఏం చెప్పారో చదవమంటారా?
        (Shall I read what the technician said then?)
FARMER: వద్దు
        [no AI call: clear_yes_no]
APP:    సరే.
        (Okay.)
APP:    ఎప్పటి నుంచి?
        (Since when?)
FARMER: ఈ రోజు పొద్దున్నుంచి
        [AI, 1677 ms: kind="none", sinceDays=0, linkTe="సరే, అర్థమైంది."]
APP:    సరే, అర్థమైంది.
        (Okay, understood.)
APP:    చివరిసారి ఎంత మేత వేశారు?
        (How much feed did you give last time?)
FARMER: తెలియదు
        [no AI call: intent]
APP:    ఆక్సిజన్ కొలత లేదు, కాబట్టి అత్యవసరమో కాదో చెప్పలేను. జాగ్రత్తగా గమనించండి.
        (There is no oxygen reading, so I cannot say whether it is urgent. Keep a close watch.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఆక్సిజన్ ఇంకా కొలవలేదు. వీలైనంత త్వరగా కొలవండి.
        (Oxygen has not been measured yet. Measure it as soon as you can.)
APP:    రొయ్యలను, నీటి రంగును గమనించి నోట్ చేయండి.
        (Watch the prawns and the water colour, and note what you see.)
APP:    అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌ను సంప్రదించండి.
        (Contact a qualified aquaculture technician.)
APP:    ఈ వివరాలు చెరువు డైరీలో సేవ్ చేయనా?
        (Shall I save these details to the pond diary?)
FARMER: కాదు
        [no AI call: clear_yes_no]
APP:    సరే, సేవ్ చేయలేదు.
        (Okay, not saved.)
--- ended at step "done", outcome not_saved, verdict watch

(demo clock moved one day; follow-ups due: pond-2, pond-2)

=== Round 4, item 3a: follow-up, oxygen 5.2, then 'ఇంకేమీ లేదు' (typed) (mode: followup) ===
APP:    రెండో చెరువు: నిన్న (11 డిసెంబర్) మీరు చెప్పారు: రొయ్యలు చనిపోతున్నాయి
        (Pond 2 West: yesterday (11 Dec) you reported: Prawns dying)
APP:    ఇప్పుడు రొయ్యలు మేత బాగా తింటున్నాయా?
        (Are the prawns eating well now?)
FARMER: ఇంకా సరిగా తినడం లేదు, ఆక్సిజన్ ఐదు పాయింట్ రెండు వచ్చింది
        [AI, 2333 ms: kind="problem", symptoms=["off_feed"], tested=true, readings=[{"param":"do","value":5.2,"unit":null,"time":null,"yesterday":false}], linkTe="ఇంకా సరిగా తినడం లేదని, ఆక్సిజన్ కొలిచారని అర్థమైంది."]
APP:    మేత ఇంకా మెరుగుపడలేదు.
        (Feeding has not improved yet.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 5.2 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 2 West: Oxygen (DO) 5.2 mg/L, measured now. Correct?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సరే, నమోదు చేశాను.
        (Okay, noted.)
APP:    ఇంకా ఏమైనా కొలత ఉందా?
        (Any other reading?)
FARMER: ఇంకేమీ లేదు
        [no AI call: clear_yes_no]
APP:    కొలతలు:
        (What was measured:)
APP:    ఆక్సిజన్: 5.2 mg/L
        (Oxygen (DO): 5.2 mg/L)
APP:    ఆక్సిజన్ నాలుగు కంటే తక్కువ లేదు.
        (Oxygen is not below 4 mg/L.)
APP:    ఇప్పుడు చేయాల్సినవి:
        (What to check or do next:)
APP:    ఈ రాత్రి, తెల్లవారుజామున ఆక్సిజన్ మళ్ళీ కొలవండి.
        (Measure oxygen again tonight and early in the morning.)
APP:    రొయ్యలను, నీటి రంగును గమనించి నోట్ చేయండి.
        (Watch the prawns and the water colour, and note what you see.)
APP:    అర్హత ఉన్న ఆక్వా టెక్నీషియన్‌ను సంప్రదించండి.
        (Contact a qualified aquaculture technician.)
APP:    ఈ ఫాలో-అప్ డైరీలో సేవ్ చేయనా?
        (Shall I save this follow-up to the diary?)
FARMER: కాదు
        [no AI call: clear_yes_no]
APP:    సరే, సేవ్ చేయలేదు.
        (Okay, not saved.)
--- ended at step "done", outcome not_saved, verdict -

=== Round 4, item 3b: follow-up, oxygen 3.2 (typed) (mode: followup) ===
APP:    రెండో చెరువు: నిన్న (11 డిసెంబర్) మీరు చెప్పారు: రొయ్యలు చనిపోతున్నాయి
        (Pond 2 West: yesterday (11 Dec) you reported: Prawns dying)
APP:    ఇప్పుడు రొయ్యలు మేత బాగా తింటున్నాయా?
        (Are the prawns eating well now?)
FARMER: ఇంకా సరిగా తినడం లేదు
        [AI, 1980 ms: kind="problem", symptoms=["off_feed"], linkTe="అయ్యో, మేత సరిగా తినడం లేదు."]
APP:    మేత ఇంకా మెరుగుపడలేదు.
        (Feeding has not improved yet.)
APP:    కొత్తగా ఆక్సిజన్ లేదా పీహెచ్ కొలిచారా?
        (Have you measured oxygen or pH again?)
FARMER: ఆక్సిజన్ మూడు పాయింట్ రెండు
        [AI, 1756 ms: kind="daily", pond="pond-2", tested=true, readings=[{"param":"do","value":3.2,"unit":null,"time":null,"yesterday":false}], linkTe="సరే, ఆక్సిజన్ కొలిచినది అర్థమైంది."]
APP:    సరే, ఆక్సిజన్ కొలిచినది అర్థమైంది.
        (Okay, I understand you measured oxygen.)
APP:    రెండో చెరువు (పడమర): ఆక్సిజన్ 3.2 mg/L, ఇప్పుడే కొలిచారు. సరేనా?
        (Pond 2 West: Oxygen (DO) 3.2 mg/L, measured now. Correct?)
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
APP:    ఈ ఫాలో-అప్ డైరీలో సేవ్ చేయనా?
        (Shall I save this follow-up to the diary?)
FARMER: అవును
        [no AI call: clear_yes_no]
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_followup → HTTP 201; payload {"pondId":"pond-2","concernId":3,"feedingImproved":false,"readings":[{"param":"do","value":3.2,"unit":"mg/L","takenAt":"2026-12-12T10:53:58.849Z"}]}]
APP:    సేవ్ అయింది. సమస్య ఇంకా తెరిచే ఉంది. రేపు మళ్ళీ అడుగుతాను.
        (Saved. The concern stays open; I will ask again tomorrow.)
--- ended at step "done", outcome saved, verdict urgent

=== Round 4, item 4: a greeting at the Home mic (typed) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: నమస్కారం, నువ్వు ఏం చేయగలవు?
        [AI, 1940 ms: kind="none", linkTe="నమస్కారం, అర్థమైంది."]
APP:    నేను చెరువులో సమస్యను నోట్ చేయగలను, ఈ రోజు వివరాలు సేవ్ చేయగలను, లేదా మీ చెరువుల గురించి ప్రశ్నలకు జవాబు చెప్పగలను.
        (I can note a problem at a pond, save today's entry, or answer questions about your ponds.)
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఆపు
        [no AI call: intent]
APP:    సరే, ఆపేశాను. ఏమీ సేవ్ చేయలేదు.
        (Okay, stopped. Nothing was saved.)
--- ended at step "done", outcome cancelled, verdict -
=== Round 4, item 5, first: a daily entry saves oxygen 3.2 for Pond 1 (typed) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఒకటో చెరువులో ఇప్పుడే ఆక్సిజన్ మూడు పాయింట్ రెండు వచ్చింది
        [AI, 2140 ms: kind="daily", pond="pond-1", tested=true, readings=[{"param":"do","value":3.2,"unit":null,"time":null,"yesterday":false}], linkTe="సరే, ఆక్సిజన్ కొలిచినట్టు అర్థమైంది."]
APP:    సరే, ఆక్సిజన్ కొలిచినట్టు అర్థమైంది.
        (Okay, I understand you measured oxygen.)
APP:    ఈ రోజు ఎంత మేత వేశారు?
        (How much feed did you give today?)
FARMER: తర్వాత
        [no AI call: intent]
APP:    ఒకటో చెరువు (తూర్పు): ఆక్సిజన్ 3.2 mg/L, ఇప్పుడే కొలిచారు. ఇది సేవ్ చేయనా?
        (Pond 1 East: Oxygen (DO) 3.2 mg/L, measured now. Shall I save this?)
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
APP:    సేవ్ చేస్తున్నాను.
        (Saving.)
        [saved: save_daily → HTTP 201; payload {"pondId":"pond-1","feed":null,"readings":[{"param":"do","value":3.2,"unit":"mg/L","takenAt":"2026-12-11T10:54:23.519Z"}]}]
APP:    సేవ్ అయింది.
        (Saved.)
--- ended at step "done", outcome saved, verdict urgent

=== Round 4, item 5: a report on the same pond (typed) (mode: home) ===
APP:    చెప్పండి. చెరువులో సమస్య, ఈ రోజు వివరాలు, లేదా ఏదైనా ప్రశ్న.
        (Go ahead: a problem at a pond, today's entry, or any question.)
FARMER: ఒకటో చెరువులో రొయ్యలు మేత సరిగా తినడం లేదు
        [AI, 1809 ms: kind="problem", pond="pond-1", symptoms=["off_feed"], linkTe="మేత సరిగా తినడం లేదని అర్థమైంది."]
APP:    ఈ రోజు ఆక్సిజన్ రికార్డులో ఉంది: 3.2 mg/L.
        (Today's oxygen is already in the records: 3.2 mg/L (today).)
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
        [saved: save_session → HTTP 201; payload {"pondId":"pond-1","report":{"text":"ఒకటో చెరువులో రొయ్యలు మేత సరిగా తినడం లేదు","symptoms":["off_feed"]},"since":null,"feed":null,"tested":null,"readings":[],"feedLeft":null}]
APP:    సేవ్ అయింది. ఈ సమస్య గురించి రేపు మళ్ళీ అడుగుతాను.
        (Saved. I will check on this concern with you tomorrow.)
APP:    టెక్నీషియన్‌కు చూపించడానికి సారాంశం సిద్ధంగా ఉంది.
        (A summary for your technician is ready below.)
--- ended at step "done", outcome saved, verdict urgent
```

## Tests added (83)

- `shared/engine/brainflow.test.ts`, 5 tests:
  - item 1: the sample with an AI answer that misses the reading; the AI's own reading is not doubled; an unclear
    reading and a kg number are still not taken as readings;
  - item 2: oxygen asked first, then urgent, or "not measured" and "later";
  - item 3: urgent in the follow-up (said with the answer, and through the unit question); the three ways of saying no;
  - item 4: greetings and "what can you do?"; a greeting with a report in it, and a real question;
  - item 5: today's record line before the warning.
- New `web/src/conversation/judgeSamples.flow.test.ts`, 78 tests: one per sample at each step in each flow, each run
  with no AI answer and with an AI answer that missed every fact, plus one check that no sample is left without a case.

## Tests changed (2)

Both changed because of item 2.

- "today's records": the second check now expects the oxygen question first (prawns at the edge, no reading today).
- "item 4: the meter is broken": the report sign is now water colour, so the old order still reaches "did you test?".
