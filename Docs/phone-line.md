# Phone line (prototype, branch `phone-line`)

A farmer talks to AquaRakshak on an ordinary phone call. Twilio only carries the call. Our engine does all the
work: it understands the farmer, reads back every number, applies the rules and gives the warnings. It is the same
`start`/`step` the web app's Home mic uses, with brain v2 when `OPENAI_API_KEY` is set, and the keyword parser
otherwise or when the model fails.

All the safety rules stay:

- The AI never writes a number, a medicine, a dose or a disease.
- Every number is read back.
- Nothing is saved without a clear yes.
- A medicine request is refused by code and never sent to the model.

## Settings (environment only)

| Variable | What it is |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account SID |
| `TWILIO_AUTH_TOKEN` | Twilio auth token: signs the webhooks and authenticates the REST call. Never logged. |
| `TWILIO_FROM_NUMBER` | Your Twilio number (or a verified caller ID) |
| `PHONE_PUBLIC_URL` | The public https address of your tunnel to this server, with no trailing slash |
| `PHONE_ALLOWED_TO` | The one number the server will call, and the only caller it answers |

Optional: `PHONE_SKIP_SIGNATURE=1` turns off the `X-Twilio-Signature` check on the `/phone` routes, for a Twilio
trial whose webhooks fail the check. The default is strict, and a warning is logged at start when the flag is on.

If any of the five is missing, every `/phone` route answers 503 and the rest of the app is unchanged.

## Routes

- `POST /phone/call`: calls `PHONE_ALLOWED_TO` and nobody else, at most once a minute and 20 times a day. This is
  what the "Call my phone" button on the Info sheet uses.
- `POST /phone/voice` (Twilio, signed): a Telugu greeting, the engine's opening question, then
  `<Gather input="speech" language="te-IN" speechTimeout="auto" action="…/phone/turn" actionOnEmptyResult="true">`.
- `POST /phone/turn` (Twilio, signed): `SpeechResult` goes to the engine, with one conversation per `CallSid`, on
  the phone line's own demo farm (the seeded sample ponds). The reply is spoken and the app listens again. If
  nothing was heard, it asks once more and then ends the call. When the conversation ends, it says goodbye and
  hangs up.
- `POST /phone/status` (Twilio, signed, optional): a status callback that marks the call ended.
- `GET /phone/summary`: the technician's page. Each call shows its time, pond, signs, readings, urgency label and
  whether it was saved. Urgent calls are listed first with "Call back first". The list is kept in memory and
  cleared on restart; the saved records stay.

The voice is `<Say voice="Google.te-IN-Standard-A" language="te-IN">`. Twilio's text-to-speech page lists Telugu
Google voices, so no Sarvam audio is needed. Every Twilio request is checked against `X-Twilio-Signature`, using
`PHONE_PUBLIC_URL` plus the path Twilio requested.

## Twilio trial limits

- Twilio waits 5 seconds for each reply. On a call, brain v2's turn call gets at most 3.5 seconds before the
  keyword parser takes over. A past-incident or records lookup in the same reply gets only what is left of 4
  seconds, and is skipped if less than 0.3 seconds remain.
- Each call is allowed at most 10 hops. Each reply is one TwiML document with one `<Gather>` and no `<Redirect>`.
  Each answer from the farmer is still one hop, so a full emergency report (about 11 answers) can go past 10 hops
  on a trial account.
