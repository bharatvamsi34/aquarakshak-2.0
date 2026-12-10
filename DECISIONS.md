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
- **Time limit: 4 seconds** on the server, with `fast` (no reasoning) on.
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
