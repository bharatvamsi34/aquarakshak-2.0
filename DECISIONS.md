# Brain v2: decisions

Choices made while building brain v2. In each case I took the safest option.
The plan is in BRAIN_V2_PLAN.md.

## Your choices (11 Dec)

1. The UI polish pass is the first commit on `brain-v2`. Main is untouched.
2. Items 4, 8 and 9 (verdict wording, no unit question, time of day) apply only when there is a key and brain v2 is on.
   The UI bugs (10–16) apply in every mode.
3. After an urgent warning, the app goes straight to "shall I save?". The remaining missing items are not asked.
4. A server setting chooses between the old flow and brain v2 while the key is set.
   `BRAIN_FLOW=v2` (the default) or `BRAIN_FLOW=v1`. With no key, the setting does nothing: the old flow runs.

## Decisions made while building

### Stage 1: the UI bugs
- **Item 10:** the `listenFirst` option is ignored everywhere (kept in the types so nothing else breaks).
  Every flow, including the big mic on Home and Report a problem, speaks its opening line and then listens.
- **Item 11:** the hook counts how many speak calls are playing. An automatic listen never starts while that count
  is above zero. A mic tap is a deliberate barge-in: it stops the voice first, then listens.
- **Item 12:**
  - Pause stops the voice and the mic. A listening session that was open is ignored, and lines that arrive while
    paused are shown but not spoken.
  - A save that was already confirmed still finishes, silently: stopping it could lose a confirmed record.
  - A tap, a typed answer or an edit while paused is the farmer acting on purpose, so it ends the pause and is
    answered. Only speech is ignored.
  - A mic tap while paused resumes.
- **Item 13:**
  - Each flow gets a title tag in the conversation head: Report amber, Ask violet, the others teal.
  - The opening lines were already different (Report: "ఏం జరిగిందో చెప్పండి", which has a recorded clip;
    Ask: the "ask about your ponds' records" intro). I kept both rather than replace a recorded line.
- **Item 14:**
  - What the technician said gets a Back button to Home.
  - Start is no longer sticky (it overlapped the yellow note). It sits after the note, and the page leaves room
    above the bottom bar.
- **Item 15:** in Judge view, one "Sample answers (n)" button opens a bottom sheet. Choosing an answer closes the sheet.
- **Item 16:**
  - An unfinished conversation is kept in local storage per visitor (it never leaves the device). It is brought
    back only if it was started on the same demo date and is not finished or mid-save.
  - It comes back paused on Home; the mic or Resume repeats the question.
  - It is forgotten on finish, on "Back to Home" and on Reset demo.

### Stage 2: the turn contract
- **One call, `POST /api/brain/turn`.** It sends the farmer's words, the last 10 lines of the conversation, what the
  app still needs, and the pond list. Once the pond is known, it also sends that one pond's last 12 readings, 5 feed
  entries and 5 problems.
  - At the Home mic and in Ask, the farmer may ask about any pond, so this visitor's records on every pond go by id.
    Technician steps go only as "(a step)" or "(a medicine step)", never their words.
- **Time limit: 4 seconds** (raised to 7 after testing, see below) on the server, with `fast` (no reasoning) on.
  - A failure, a wrong shape or a timeout means the keyword parser decides; nothing is spoken from the model.
- **The model returns only data.** Every number must be one our own number reader finds in the farmer's words.
  - A time of day must be a time word the farmer said, and not later than now.
  - A "since when" must be a said number or a day word.
- **Time of day saved at a fixed clock (India time):** early morning 05:00, morning 07:00, afternoon 13:00,
  evening 18:00, night 21:00. "Yesterday" moves it back one day.
- **The linking sentence must only acknowledge.**
  - Telugu (plus a few farm English words), at most 14 words and 2 sentences.
  - No question mark, no number or number word, no pond side, no medicine word.
  - No verdict word (healthy, safe, fine, danger, urgent, normal, and their Telugu).
  - Any failure: it is not spoken. The fixed question still is.
- **Question records:** when the model names a reading and ponds, code fetches every reading of that kind on those
  ponds itself. The model's record ids are used only for the other questions, and only if they are this visitor's.
- **`BRAIN_FLOW=v1`** turns the route off (503) and `/api/config` reports `brainFlow: "v1"`. With no key it is null.

### Stages 3 and 4: the brain v2 engine (`shared/engine/brainflow.ts`)
Stages 3 and 4 are one commit: the daily entry, the Home mic and the answers live in the same engine.
- **The old engine is untouched in behaviour.** Brain v2 runs only Home, Report, Daily and Ask.
  - After the call, the checklist and the follow-up still run in the old engine, with or without the key.
  - The old types gained optional fields only.
- **The checklist order (a report):** pond → (one-line history) → since when → feed → feed left in the tray (only if
  the problem is about feeding) → water tested → oxygen reading → verdict → what to do next → "shall I save?".
  - Every item is asked at most once; an answer that does not give it keeps the farmer's words (or "not known").
- **The pond is "clear"** when our own pond reader finds it in the farmer's words. It is confirmed when only the
  AI found it, when it comes from the screen the farmer started on, or when the farmer has only one pond.
- **Every number is read back** (feed, each reading) and needs a clear yes. "హా" or "ఆ" is a weak yes and never
  confirms, as before. "సరే" and "ఓకే" are clear yeses in the existing reader; I kept that.
- **A number the AI gave but code cannot find in the words is dropped.** If our own reader finds a number that can
  be read two ways ("రెండు ఎనిమిది"), the app asks again even if the AI gave one.
- **The verdict:**
  - Urgent is said the moment a reading below 4 mg/L is confirmed (or today's record shows one). Then straight to
    "shall I save?". Read-backs still waiting are dropped, not saved: they were never confirmed.
  - Watch is said the moment oxygen 4 or more is confirmed in a problem report. With no reading, it is said at the end.
  - "Nothing urgent by the oxygen rule" is used only for a daily entry with oxygen 4 or more. No line says "healthy".
    The fuzz test checks every line.
- **Records count as "already shown"** (not asked again) only when they are fresh:
  - feed logged on the demo date;
  - an oxygen reading from the last 3 hours.
  - An older reading is not used for the verdict: oxygen changes during the day, so asking is safer.
- **The one-line history** uses the existing past-incident lookup (one more model call, only when the farmer has a
  past incident with technician steps).
  - It says "this also happened in this pond 42 days ago" and asks.
  - The full recall (the technician's words) only on a clear yes.
  - Skipped on the urgent path.
- **The daily entry:**
  - Asks for the pond, the feed today and today's oxygen (each once). It reads everything back once, then saves
    on a clear yes.
  - A "no, 25 kg" correction is read back again. A plain "no" saves nothing.
  - The verdict is said with the yes, before "saving".
  - It is saved to the feed log (demo date) and readings only: no problem is opened.
- **The Home mic:**
  - With the AI, it becomes a problem, a daily entry, a question or the technician's words.
  - With no AI answer it is a problem report, as before.
  - The technician's words go to After the call and are read back exactly as said.
  - A medicine question is refused, unless it asks about the records (Ask) or repeats the technician.
- **Answers to questions:**
  - Latest: the newest reading.
  - Trend: up to the 7 latest readings. It gives the first and last values, then "went up", "went down" or
    "about the same" (a change under 0.2), then the lowest.
  - Compare: the latest on each pond.
  - Records: the old record read-out, with its medicine rule.
- **The time of day** is read by code from the words when the AI did not answer, too, so it works with the parser.

### Stage 5: the browser
- **One AI call per answer**, except when code settles it at once: nothing said; "repeat", "stop" or "later"; or a
  plain clear yes or no with nothing else in it. A medicine word is still sent: at the Home mic it may be the
  technician's words.
- **"Thinking":** the existing "Understanding what you said…" status shows while the call runs. The browser gives up
  after 4.5 seconds (the server's limit is 4), and the keyword parser reads the answer.
- **Natural voice (stage three rewording) is off in brain v2.** The linking sentence takes its place, so there is one
  AI call per answer, not two. In v1 it is unchanged.
- **The Home mic opens the "home" conversation only with brain v2 on.** Its title tag follows what the conversation
  became (Report, Today's entry, Ask, What the technician said).
- **Judge view shows "What the AI found"** after code's checks, and each rule code applied.

### Fixes from the live runs (real model)
- The linking sentence is not spoken before asking again ("please say yes clearly", "not understood"), nor after
  a bare yes or no. Live, "okay, I understand" was said right before "please say yes clearly".
- A bare "హా" and a bare "అంతే" (that's all) are settled by code with no AI call.
- An optional question ("shall I read what the technician said?", "was feed left in the tray?") answered with
  something else is not "not understood". What was said is taken in, and the question counts as declined, never
  as a yes. Live, a farmer answered the history question with the feed amount.
- At "how much feed?", words about something else (the tray, a reading) are not saved as the feed.
- The linking sentence of a first answer is kept when that reply only starts the history lookup.

## Fixes from testing (second round)

### Group 1: serious
- **"The number was not clear" only for split digits.** Our number reader says "unclear" in two cases: two bare
  digits side by side ("రెండు ఎనిమిది": 2.8 or 28), and several numbers in one answer. Only the first is asked
  again now. Several numbers ("two days", "25 kg") belong to different facts: the AI's checked facts are used, and
  the keyword reader takes no number from such an answer (it never guesses which number is which).
- **Time limit raised to 7 seconds** (the browser waits 7.5). "Understanding what you said…" stays on screen for
  the whole call.
- **Every fact from every turn.** Since when, the tray, "not tested yet", a new sign, and "cannot measure" are
  taken in at any step. Numbers said while answering an optional question (the history, the tray) are read back
  next. At a read-back or "shall I save?", new numbers are not taken: the farmer is answering a yes/no about
  something else, and a number there could be a correction, which is handled as before.
- **Volunteered "not tested yet"** skips both "did you test?" and "please measure now": the farmer has already said
  it, and the no-reading verdict ("keep a close watch") follows. When the farmer answers "no" to "did you test?",
  "please measure now" is still said, as before.
- **"Cannot measure"** (no meter, the meter is broken) is found by the AI (a new `cannotMeasure` field) or by a
  fixed word list in code. The reading is skipped and the no-reading verdict follows.
- The AI answer gained two fields now (`cannotMeasure`, and `steps` for group 3) so the schema changes once.

### Group 2: what the app says
- **A comparison concludes**: "‹param› is lower in ‹pond›" (or "lowest", with three or more ponds), or "the value
  is the same in every pond". It is a fact about the numbers, never a verdict. If any oxygen value shown is below 4
  (decided by `safety.ts`), the existing warning line follows. mg/L and ppm are compared as the same number.
- **A daily entry with no reading** is just saved: no verdict line at all.
- **Linking sentence, grounded.** The model is told to repeat only what the farmer said in their latest words. Code
  then checks topics: each group of words (feed, tray, oxygen, measuring, death, edge, colour, smell, when, and so
  on) that the sentence touches must also be in the farmer's words, or in a number code checked against them (feed,
  since, a reading). Facts the AI alone vouches for (a sign, the tray, tested) do not count, which is the stricter
  choice. A sentence that fails is dropped and the fixed question is still asked.
- **One acknowledgement at a time.** The linking sentence, "సరే.", "సరే, నమోదు చేశాను." and the closing "సరే." of
  Ask count as acknowledgements. When two come in a row, the second is dropped.
- **"Your other pond"**: a past incident in a different pond is said as "మీ మరో చెరువు, ‹name›లో …".
- **The spoken forms of no** (వద్దు, ఒద్దు, వద్దండి, వద్దులే, అక్కర్లేదు, అవసరం లేదు, వొద్దు, and Latin spellings) are a
  clear no in the shared yes/no reader, so this applies with or without a key. A no never saves anything, so this
  is safe. The weak-yes rule is unchanged.

### Group 3: the follow-up and the technician's advice
- **The follow-up check-in and After the call, with brain v2 on**, still run the old engine, unchanged without a
  key. Each answer now gets the same AI call (`mode: followup` or `technician`), except a plain yes or no.
- **Follow-up.** A reading said along the way (with the feeding answer, or with "did the advice help?") is read back
  in place of "have you measured oxygen or pH again?". "Not measured" or "the meter is broken" skips that question.
  Feeding in the farmer's own words is still read by code first ("బాగా తింటున్నాయి"). Then a sign of not eating
  from the AI counts as "not better", then the AI's yes or no. A weak yes still never confirms a number.
- **The technician's advice in steps.** The AI returns each instruction as an exact piece of the farmer's words.
  Code accepts the split only if every piece is found in the words, in order and without overlap (trimming spaces
  and punctuation at the ends). Anything else keeps the whole advice as one step, as before, with a note in Judge
  view. One piece is not a split. Each piece is read back and saved on its own ("I heard 3 steps. I will read each
  one back and save it."), and only a piece naming a medicine, a quantity or a dose gets the medicine flag. After
  the last piece the app asks "did the technician say anything else?", as before.
- If the farmer says "no" to one piece, the old "say that step again" follows, and the remaining pieces wait until
  it is saved. "That's all" at that point ends After the call, and the remaining pieces are not saved: nothing is
  saved without a clear yes.

### Group 4: the screen
- **Judge panel, brain v2.** The natural-voice line is not shown, because natural voice is off in v2. The old
  "AI understood" line is filled only by the old per-step call. In v2 it is left out, and "What the AI found"
  shows the facts instead, so "nothing it could use" never appears beside found facts.
- **ppm shown as mg/L.** An oxygen reading saved as ppm is shown and spoken as mg/L (the same number). This covers
  Home, the pond card, the diary, the guidance card and the answers to questions. The reading saved in the database
  is not changed. MPEDA's own wording ("4 ppm (ppm = mg/L)", "4–6 ppm") is kept, because it quotes the cited source.
  Read-backs in the old flow (no key), where the farmer chose ppm, are unchanged.
- **No step counter and no progress bar** in any mode. The flow's title tag and the pond stay at the top.

### From the live runs of this round
- The follow-up read a reading back with the old line ("measured now (7:00 am)"), which ignored the time of day the
  farmer gave. A reading said along the way is now read back with the brain v2 line ("this morning").

## Fixes from testing (third round)

### Group 1: an unclear reading in a longer sentence, "since when", the daily entry
- **An unclear reading keeps everything else (item 1).** When a reading is said as two bare digits ("ఆక్సిజన్ రెండు
  ఎనిమిది"), the pond, the signs, the farmer's words and every other fact in the sentence are kept. The AI's own
  value for that reading is dropped (code never guesses 2.8 or 28). The app holds a "reading to say again" and asks for it
  with the existing "say it with point" line before anything else: before the pond question, the history line and every
  other question. A bare number said next ("రెండు పాయింట్ ఎనిమిది") is taken as that same reading (oxygen, if oxygen
  was named) and read back as usual; nothing is saved without a clear yes. If it is unclear again, the same line is said
  once more (not twice in one reply). "Later", a skip or a plain no drops the reading and moves on. Since the farmer said
  a reading was taken, "did you test?" is not asked. On a read-back ("no, రెండు ఎనిమిది") the old "not clear" retry is
  kept, as nothing else is lost there.
- **"Since when" from the since phrase (item 2).** Code splits the sentence at punctuation and reads "since" from the part
  carrying నుంచి / నుండి (and their joined spellings, "since"). Only when no part has one does it fall back to the whole
  sentence, as before. When the AI's value differs from the phrase's, the phrase wins (new Judge note
  `since_from_phrase`). With no "since" from the AI, code takes the phrase itself. This reader is shared, so the no-key
  flow's "since when" answer also reads the phrase first: a bug fix, not a change of behaviour for any sentence without
  both a since phrase and another day word.
- **The daily entry does not ask for oxygen already said to be not measured (item 3).** "ఆక్సిజన్ ఇంకా కొలవలేదు" (or
  the AI's tested = no with no reading) marks the reading as asked. A new word list (`NOT_MEASURED`) covers the spoken
  forms, so it works with no AI answer too. In a problem report the same words set "tested: no".

### Group 2: answers, the question flow, the follow-up, Judge tags
- **Latest and trend answers warn on low oxygen (item 6).** The existing low-oxygen warning line is added when the
  newest oxygen value answered (for each pond answered) is below 4 mg/L, decided by `doStatus` in safety.ts, as the
  comparison does. A trend whose newest value is fine gets no warning even if an older value was low: the "lowest was"
  line already says that one, and the warning is about now.
- **No linking sentence in the question flow (item 7).** A question, at the Home mic or in Ask about my ponds, is
  answered with code's fixed answer lines straight away.
- **The follow-up speaks one acknowledgement (item 8).** When code's reply already acknowledges what was said ("Feeding
  has improved", "Okay", "Okay, noted"), the AI's linking sentence is not spoken. Code's line is kept because it is
  the fixed, checked one.
- **Judge tags (item 9).** The keyword gloss names the steering words: ఆపు is "stop", మళ్ళీ చెప్పండి "repeat, please",
  తర్వాత "later / skip", అంతే "that's all". An answer whose keyword gloss is "not understood by the app" but which
  the app went on to use (the AI read it, or the app moved on) is tagged "used by the app". It keeps "not understood"
  only when the app's reply asks again (not understood, not heard, unclear number, impossible value, need a clear yes,
  medicine refused).

### Group 3: a paused conversation, speech that never ends, the next steps shown once
- **Paused conversation on Home (item 4).** The paused note now has two buttons: "Continue it" (the mic, as before) and
  "Start a new one". Starting a new one stops the paused one's voice and microphone, clears its copy kept for a page
  reload, and opens a new conversation the way the mic does. Nothing from the paused one is sent to the server: a save
  happens only after a clear yes inside a conversation. A one-line note under the buttons says so. The big mic still
  continues the paused one.
- **Speech never stays on "speaking" (item 5).** Every reply is spoken with a time limit for its length: 6 seconds to
  start, plus 120 ms per spoken Telugu character (slower than every voice in use), at most 90 seconds. At the limit the
  voice is stopped and the conversation goes on as if it had finished: the lines are already on screen, and a reply that
  asks something goes on to listening. One limit covers both "never started" and "never finished", because the voices
  give no reliable start signal. "ఆపు": the mic tap already interrupts speaking, and typed or sample "ఆపు" was already
  taken while speaking or while the AI reads an answer. The one gap was the past-incident and records lookups, when taps
  waited: "ఆపు" (typed or tapped) is now taken then too, and stops the conversation with nothing saved. A save already
  confirmed is never interrupted.
- **Next steps shown once (item 10).** When the guidance card shows (at "shall I save?" and after), its "What to check
  or do next" heading and steps are drawn only in the card, not also as chat lines. They are still spoken. Before the
  card shows (for example in a follow-up that has no card), the lines stay in the chat. In an urgent reply the warning
  line itself stays in the chat; its steps are in the card, in the urgent colour.

## Fixes from testing (fourth round)

- **Why the Judge sample lost its reading (item 1).** The sample "రెండో చెరువులో రొయ్యలు చనిపోతున్నాయి, ఆక్సిజన్ 2.8" was
  sent to the AI like any spoken answer. The live model returned the kind, the pond and the sign, and left the reading
  out; the engine used only the AI's readings when there was an AI answer, so there was no reading and the next missing
  fact ("since when?") was asked. Typed "ఆక్సిజన్ 2.8 వచ్చింది" alone worked because the model did not miss it there.
  The fix is in the check of every AI answer (`checkTurn`), not in the sample: a reading the farmer named plainly (a
  reading word with one clear number after it, as code's own reader finds it) that the AI left out is taken by code. It
  is still read back before anything else. The Judge trace says so ("The AI missed a reading the farmer named, so code's
  own number reader took it"). The AI's own reading for that parameter is kept when it gave one, and a reading said as
  two bare digits ("రెండు ఎనిమిది") is never taken. The same holds for a feed amount said with "kg" in one part of the
  sentence ("ముప్పై కేజీల మేత వేశాను"): taken by code when the AI leaves it out, and read back. Neither is done for a
  question. With no AI answer, a daily entry's "N kg" said at the first answer is now taken too.
- **Every sample, tapped (item 1).** A new test taps every sample answer at its step in every flow it is offered in
  (Home, report, daily, ask, follow-up, after the call, checklist), twice: with no AI answer, and with an AI answer that
  missed every fact. It checks the outcome the label promises, and fails if a sample is added without a case. Two
  outcomes differ with no AI answer, by the existing design: at the Home mic everything is a report, and questions need
  the AI.
- **Oxygen first for dying or at the edge (item 2).** When the report has prawns dying or at the edge and there is no
  oxygen reading (none said, none confirmed, none in today's records, and the farmer did not say it was not measured),
  the first question is the existing "please measure oxygen now and tell me the value, or say later" line. It comes
  before the one-line history, since when and feed, because the reading decides the urgent path. "Did you test?" is then
  not asked. A reading is read back; "not measured" or "later" goes on to the history line and the rest as before. The
  other signs keep the old order.
- **Follow-up, urgent at once (item 3).** In the follow-up, as soon as oxygen below 4 is confirmed (said with an answer,
  or after "yes, I measured" and the unit), the urgent warning lines are spoken and the next question is "shall I save
  this follow-up?". "Any other reading?" is not asked, and readings still waiting to be read back are dropped, as in the
  report. At "any other reading?", "ఇంకేమీ లేదు", "ఇంకేం లేదు" (and "ఇంకేమి లేదు", "ఇంకా ఏమీ లేదు") and "అంతే" are a no;
  they are also "that's all" in questions. This changes only brain v2 (a key is set); with no key the follow-up is as
  before.
- **Greetings at the Home mic (item 4).** A greeting (నమస్కారం, నమస్తే, హలో, hello…) or a question about the app (ఏం
  చేయగలవు, మీరు ఎవరు, what can you do…), with no pond, sign or number in it, gets one fixed line: "I can note a
  problem at a pond, save today's entry, or answer questions about your ponds", then the opening question again. No
  linking sentence, no "which pond?". The AI's "nothing to note" with nothing told counts too. A greeting with a report
  in it is the report, and a real question about the ponds is answered.
- **Urgent from today's saved reading (item 5).** When the verdict is urgent because of an oxygen reading already saved
  in the last three hours, the existing "today's oxygen is already in the records" line with its value is said first,
  then the warning. It was computed before, but dropped on the urgent path.

## Final fix: when a follow-up closes a concern

- **The rule, in one place** (`followupCloses` in `shared/engine/guidance.ts`): a concern closes only when feeding has
  improved **and** a confirmed oxygen reading is 4 mg/L or more, with none below 4. The conversation (what is said)
  and the server (what is saved) both use it, so they cannot disagree.
- **Improved, but oxygen not measured:** the follow-up is saved, the concern stays open, and the app says "Saved.
  Oxygen was not measured, so the concern stays open. I will check again tomorrow." The concern stays under Needs
  attention, so Home does not show "all clear", and it is asked about again the next day.
- A pH reading alone does not close a concern: only oxygen has a verified reference.
- The new line has no recorded clip, like the other new lines: a laptop with no Telugu voice shows it on screen.
