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
