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

