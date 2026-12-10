# Brain v2: plan

Branch `brain-v2`, never pushed to main. One commit per stage, every test passing at each commit.
`DECISIONS.md` records every choice made while you sleep.

## The shape of the change, in one paragraph

Today `shared/engine/conversation.ts` is a fixed question list, and the AI is called in three places: it
labels one answer, finds a past incident, and points at records for a question. Brain v2 adds a **second
engine**, `shared/engine/brainflow.ts`, used only when the server has an AI key. On every farmer answer it
gets a checked set of facts from one AI call and keeps a checklist of what is still missing. Code still
decides everything: what is missing, what to ask next, every read-back, every yes, the verdict and the save.
**With no key the app runs the existing engine, unchanged**, so "with no AI key the app behaves exactly as
today" holds by construction, and the existing engine tests keep guarding it.

## What never changes, and where code enforces it

| Rule | Enforced by |
|---|---|
| The AI never writes a number, medicine, dose or disease name | The AI returns facts as data, never sentences with values. Every spoken number comes from code's line builders (`lines.ts`). The linking sentence is checked (no digits, no number words, no pond names, no medicine or disease words, Telugu only, at most 2 sentences / 20 words); any failure means the fixed line is used. |
| Every number is read back | Each reading and feed amount gets a read-back and confirm step in code, as today. |
| Nothing is saved without a clear yes; a weak yes never confirms | The existing `combineYesNo` and strong-yes steps are reused unchanged. The model's yes alone never confirms. |
| A fact must come from the farmer's words | Code checks each fact the AI returns: the number appears in the farmer's words (`scanNumbers`), the pond is one of this visitor's ponds, and a time of day must match a Telugu time word the farmer actually said. A failed fact is dropped and the keyword parser decides. |
| Technician's words stored exactly; medicine wording never carried to another pond | After the call keeps its current engine and storage. Recall reuses `recallIncident` as is, including the same-pond rule for medicine. |
| Only this visitor's pond records go to OpenAI | Records are built on the server from the visitor's own database, never from the browser. Only after the pond is known is that pond's history sent; before that, only the pond list (numbers and sides). |
| No key: exactly as today | The app picks the engine from `config.brainKeySet`. The old engine is not edited. |

## Stages

**Stage 0: branch and baseline.** Create `brain-v2`, add `DECISIONS.md`, run the full test suite.

**Stage 1: the UI bugs, which do not depend on the brain (items 10–16).** These apply with and without a key.
- 10: every flow speaks its opening line first, then listens. `listenFirst` goes away, including on the Home mic and Report a problem.
- 11: one status machine in `useConversation`: idle → speaking → listening → thinking → saving. The mic never opens while the voice plays; a guard refuses `listen()` while `speaker` is busy.
- 12: a pause button beside the mic. Pause stops the voice and the mic, and drops any result that comes back while paused. Resume repeats the current question (`repeat`) and listens.
- 13: Report a problem and Ask about my ponds each get their own title, opening line and colour tag in the conversation head.
- 14: What the technician said gets a back button, and Start no longer overlaps the yellow note.
- 15: Judge view sample answers go behind one "Sample answers" button that opens a bottom sheet.
- 16: an unfinished conversation is kept in `localStorage` (per visitor, cleared on save, cancel or Reset demo). After a reload it opens paused; Resume repeats the question.

**Stage 2: the turn contract (shared and server).**
- `shared/brain/turn.ts`: the strict JSON schema, the shape check and the fact checks above, plus the linking-sentence check (reusing the reword checks; it must be a statement, not a question).
- The AI returns:
  - `kind`: problem, daily entry, question, technician advice or none
  - `pond`, `symptoms`, `since` (days or words), `feedKg`, `feedLeft`
  - `readings[]`, each with param, value, unit and `timeOfDay`
  - `tested`, `yesNo`
  - for questions: `question { kind: latest | trend | compare, param, pondIds, recordIds }`
  - `link_te` / `link_en`
- `POST /api/brain/turn`: the server adds the pond list and, once the pond is known, that pond's recent records (readings, feeds, concerns, technician steps as stored). It uses one model call with a **4 s limit**, the existing daily cap, the per-visitor limit, and no logging of the farmer's words.

**Stage 3: the brain engine (`brainflow.ts`), deterministic and tested offline with fake AI answers.**
- 1/2: facts merge into a slot checklist: pond, what happened, since when, feed, leftover feed, tested, readings. The next question is the first missing slot, skipping anything the farmer said or the records show (for example, today's feed already in the diary).
- 2: a pond clearly named by the farmer (passes the check and our own pond parser agrees, or the AI and the parser agree) is taken without "do you mean pond 2?". It is confirmed only when unclear: the parser and AI disagree, or the pond came only from the screen.
- 8: oxygen is always recorded in mg/L, with no unit question; the read-back says "mg/L".
- 9: a time of day the farmer said ("ఈ రోజు ఉదయం", "this morning") sets `takenAt` to a fixed clock time on the demo day (written in DECISIONS.md), and the read-back says it.
- 4: three levels, decided by code from confirmed readings only:
  - **Urgent** (confirmed DO below 4) is spoken immediately after the confirming yes, before any other question.
  - **Watch**: a problem was reported, and oxygen is 4 or more or there is no reading.
  - **Nothing urgent** ("oxygen is fine, nothing urgent by the oxygen rule"): a normal entry with oxygen 4 or more.
  - Never "healthy" (a sweep test bans the word in both languages).
- 5: after the pond is known, one line from code: "this also happened in this pond 42 days ago. Shall I read what the technician said then?" The full `recallIncident` is read only on a clear yes.
- 3: the linking sentence goes before the next question; if it fails any check, it is dropped silently.
- AI failure or timeout: facts come from the existing keyword parser, and the same checklist runs. The conversation never stops because the AI did.

**Stage 4: the open mic, daily entry and answers to questions.**
- 7: the Home mic starts an open turn; the AI's `kind` picks the flow:
  - problem → brainflow emergency
  - daily entry → the new daily flow: read back once, save on a clear yes
  - question → ask
  - technician advice → After the call, with that utterance as its first step (stored exactly as said)
  - unclear → "is this a problem, today's entry, or a question?" with three buttons
  - No key: the Home mic is the report flow, as today.
- 6: questions are answered first, then the records are shown. Code resolves the record ids (this visitor's, this pond's, same param) and computes the result:
  - latest value
  - trend: first and last value with the days between ("ఆక్సిజన్ ఏడు రోజుల్లో ఐదు పాయింట్ రెండు నుంచి రెండు పాయింట్ ఎనిమిదికి తగ్గింది")
  - compare: the latest value on two ponds
  - Each is spoken as a fixed Telugu sentence, digit by digit as today. Medicine questions keep today's rules.

**Stage 5: web wiring and live checks.**
- `useConversation` picks the engine, calls `/api/brain/turn` with a "thinking" state for up to 4 s, and speaks the linking sentence and then the question.
- The Judge panel shows the facts the AI found, which checks dropped what, and why code asked what it asked.
- The old natural-voice rewording is not used in brain v2 (the linking sentence replaces it).
- Live runs with the real key, cost kept low (see risks).

**Stage 6: report.** The status of all 16 items; every test changed, deleted or added; four live transcripts
(urgent, watch, daily entry, trend question); and a list of every entry point, path and ending for the flow diagram.

## Engine tests: what changes and why

- **The old engine's tests do not change**: `conversation.test.ts`, `m0replay.test.ts`, `fieldtest.test.ts`,
  `aftercall.test.ts`, `safety.sweep.test.ts`, `shared/brain/*.test.ts` and `server/src/*.test.ts`. They guard
  the no-key app, which must not change. The old engine's stage-one and stage-two brain code stays in place
  and stays tested; it is not used once brain v2 is on (recorded in DECISIONS.md, so nothing is deleted while you sleep).
- **New engine tests**:
  - `brainflow.test.ts`: the checklist, no repeated questions, pond confirmed only when unclear, mg/L with no unit question, time of day, immediate urgent warning, the three verdicts, short history then recall on a clear yes, parser fallback.
  - `turn.test.ts`: shape and fact checks, invented numbers, times and ponds dropped, linking-sentence checks.
  - `answers.test.ts`: latest, trend and compare computed by code.
  - `daily.test.ts`.
  - `safety.sweep` gains a second fuzz over brainflow: 2,000 random conversations with random AI answers never save anything unconfirmed, never speak a number that was not read back, and never say "healthy".
- **Web tests that change (display and wiring only)**:
  - `interrupt.browser.test.ts`: `listenFirst` is gone (item 10), and pause is added.
  - `brain.browser.test.ts`: the status is "thinking" and the endpoint is `/api/brain/turn` when the key is set; the no-key tests stay as they are.
  - `reword.browser.test.ts`: natural voice is not used with brain v2; its tests stay for the old path, and new ones cover the linking sentence.
  - The `judgeLayout`/`judgeVoice` render tests change for the Sample answers sheet.
  - The `screens` render tests change for the new Report and Ask heads and the After the call back button.

  Each change will be listed with before and after in the report.

## Risks

1. **New Telugu fixed sentences** (verdicts, the one-line history, trend answers, the open-mic choice, the daily entry
   read-back) are written by me. They are short and plain, but a native speaker should read them. None has a
   recorded clip; they use the device voice or Sarvam, as the memory lines do today.
2. **Latency**: one AI call per answer, up to 4 s. Plain yes and no answers at confirm steps skip the AI (as today),
   so read-backs stay fast.
3. **The model mislabels the open mic** (for example, technician advice taken as a problem). This is mitigated by
   code checks: our own medicine and technician words push towards After the call, and when the parser and the AI
   disagree, the farmer is asked with three buttons.
4. **Time of day**: a fixed clock per word (for example, morning = 6:00) is an approximation. It is stated in the read-back so the farmer can say no.
5. **Saved conversation in the browser** (item 16) holds the farmer's words on the device. It is per visitor and cleared on save, cancel and Reset demo.
6. **Scope**: this is a large change for one night. If time runs short, the order above puts the safety-critical
   engine and its tests first; anything unfinished is reported as partly done, never left half-wired on the branch.
7. **Cost**: live checks use typed input against the running server. I'll cap them at about 150 model calls in
   total (`BRAIN_DAILY_CAP` set for the run). The four transcripts need about 40 calls.

## Three choices I need from you before I start

1. **The UI polish pass is still uncommitted on main.** Recommended: make it the first commit on `brain-v2`
   (Stage 1 builds on that conversation screen), and leave main untouched.
2. **Items 4, 8 and 9 (verdict wording, no unit question, time of day) apply only with a key**, so the no-key app
   stays exactly as today. The UI bugs (10–16) apply in both modes.
3. **After an urgent warning**, the app still asks the remaining missing items (each skippable), then "shall I save?".
   The alternative is to go straight to saving.
