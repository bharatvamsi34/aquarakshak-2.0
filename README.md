# AquaRakshak 2.0 · ఆక్వా రక్షక్

This continues the [Round 2 prototype](https://github.com/bharatvamsi34/aquarakshak) for the finale.

**The first 10 minutes of a pond emergency, by voice, in Telugu.**

AquaRakshak is a Telugu voice companion for small Vannamei shrimp farmers in coastal Andhra Pradesh.
When prawns go off-feed or the water changes colour, the farmer taps one button and talks. The app
confirms which pond, reads back that pond's recorded history, asks one question at a time, takes the
water reading digit by digit, and gives three clearly separated things: **what you reported**,
**what was measured**, **what to check or do next**. It saves to a pond diary only after a spoken
“yes”, and checks in again the next day.

It is **decision support, not diagnosis**. It never names a disease and never suggests a medicine or a dose.

> Scaler × Wispr “India Runs on Voice”, Round 2 prototype. The data on screen is **sample data**.

## Who it is for, and why voice

From interviews with seven farmers in Eluru district: one farmer saw the water change colour and
the prawns go off-feed, did not know what to check first, delayed the water test and the technician
call, and lost the crop in two months. Farmers keep no written records, answer technicians from
memory, can't read lab reports unaided, and forget the steps a technician gives over the phone.

These farmers speak everyday coastal Telugu mixed with English farm words (feed, oxygen, DO, pH,
check tray). Typing, forms and logins don't work at a pond edge with wet hands. **The main task is done
by speaking**: report, answer, read out the meter, confirm, save, follow up.

## Run it

```bash
docker compose up --build
```

Open **http://localhost:8080**. No `.env` and no keys are needed. Health check: http://localhost:8080/health

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs exactly this on every push: a clean checkout with no `.env`,
`docker compose up --build`, the main screen, and a saved reading surviving a container restart.
For a hosted HTTPS link, see [Docs/deploy.md](Docs/deploy.md).

Use **Chrome** (desktop or Android) for voice. On the first tap, allow the microphone.

**If something gets in the way**

- *Docker says it can't connect*: start Docker Desktop first, then run the command again.
- *Port 8080 is busy*: change the left side of `"8080:8080"` in `docker-compose.yml` (e.g. `"8090:8080"`) and open that port.
- *The mic is blocked on a phone opened via your laptop's IP address*: browsers allow the microphone only on
  `localhost` or HTTPS. Use the laptop's Chrome, a hosted HTTPS link ([Docs/deploy.md](Docs/deploy.md)), or demo mode.
- *No sound*: check the volume and that the tab isn't muted. Speech uses the recorded Telugu clips, which work on any laptop.

<details><summary>Without Docker (Node 24.21 or newer; see <code>.nvmrc</code>)</summary>

```bash
npm ci
npm run build
npm start            # http://localhost:8080   (PORT=8090 npm start to use another port)
npm test             # all automated tests: numbers, the DO rule, M0 replays, safety sweep, API
```

Older Node versions cannot run the TypeScript server directly: use Docker instead.
</details>

### A two-minute demo path

**Don't speak Telugu?** On the conversation screen tap **Demo mode** and tap the sample phrases in the order below.
They drive exactly the same conversation and are always marked “tapped”, never “heard”. (Demo mode also turns on
by itself when the microphone is blocked or there is no speech recognition.)

1. Tap the big mic and say: **రెండో చెరువులో రొయ్యలు మేత తినడం లేదు, నీళ్ల రంగు మారింది** (“Prawns in Pond 2 are off-feed; water colour changed.”)
2. Answer: అవును (yes) → రెండు రోజుల నుంచి (since two days) → నిన్న 24 కేజీలు (24 kg yesterday) → అవును → కాదు (no, not tested)
   → **ఆక్సిజన్ 2.8** (oxygen 2.8) → mg/L → అవును → కాదు (no more readings)
3. See the **urgent low-oxygen warning** with the MPEDA source, then say అవును to save.
4. Open **Technician summary** (share/copy). Back on Home, tap the **→** arrow on the demo date at the top to move
   one day ahead (**←** goes back, never before today). Under the mic, **Needs attention** now shows Pond 2: tap
   **Check in now**. The follow-up says "yesterday" and accepts answers like బాగా తింటున్నాయి (eating well).
5. Open the **చెరువులు / Ponds** tab: one card per pond (crop day, last DO with its MPEDA colour state, last feed).
   Tap Pond 2 to open its diary, then try **📞 After the technician call**, then **✓ Checklist** on Home.

## For judges: English view

The app opens in Telugu, as a farmer would use it. To read it in English, tap **Judge view (English labels)** in the
top right of the header. Every label then shows English large with the Telugu small underneath. The setting is
remembered in this browser.

**Voice is Telugu only, by design: this is built for Telugu-speaking farmers. Don't speak Telugu? Tap a sample
answer.** Judge view changes the labels, not the voice: the app still speaks and listens in Telugu, so English speech is
not understood. Judge view says so in a compact notice at the top of Home and of the conversation screen, and:

- **Sample answers at every step** of every conversation (the main flow, the follow-up and After the call), just above
  the question card: each shows the Telugu phrase with its English meaning. Tapping one answers the step exactly as
  demo mode does, and it is labelled as tapped, not spoken. They include a low oxygen reading (2.8), a safe reading
  (5.0), yes, no, and a medicine step in After the call (saved word for word and flagged). The microphone stays on.
- When the app cannot understand what it heard, the retry message adds **"Voice is Telugu only: tap a sample answer
  below."**

Judge view also shows three things that are otherwise hidden:

- **The seven-step flow** (Report, Recall, Ask, Measure, Guide, Save, Follow up) with the current step highlighted.
- **Safety rules active**: one line under the header; tap it to see the rules (never names a disease, never suggests a
  medicine or dose, never saves an unconfirmed reading, and the one verified rule, worded as on the warning card, with
  its MPEDA source).
- **Which rule fired and why**, on the low-oxygen warning card.

## Screens

Phone size, demo mode, sample data. Every Telugu line has its English gloss underneath.
All screens: [Docs/screenshots](Docs/screenshots/) · evidence per acceptance test: [Docs/ACCEPTANCE.md](Docs/ACCEPTANCE.md).

| Home | Report → “Pond 2?” | Recall: only recorded history |
|---|---|---|
| <img src="Docs/screenshots/01-home.jpg" width="240" alt="Home screen: big mic, ponds, badges"> | <img src="Docs/screenshots/02-report.jpg" width="240" alt="The report and the question: do you mean Pond 2?"> | <img src="Docs/screenshots/03-recall.jpg" width="240" alt="Pond 2's last feed, DO and concern, with dates"> |
| **2.8 read back digit by digit, unit asked** | **Low-oxygen warning + MPEDA source** | **Technician summary** |
| <img src="Docs/screenshots/04-reading.jpg" width="240" alt="Oxygen two point eight read back; mg/L or ppm"> | <img src="Docs/screenshots/06-guidance.jpg" width="240" alt="Reported, measured and next steps, with the MPEDA source"> | <img src="Docs/screenshots/07-technician-summary.jpg" width="240" alt="Facts-only summary to share with a technician"> |
| **Next day: follow-up** | **After the call: medicine flagged** | **Checklist by voice** |
| <img src="Docs/screenshots/09-followup.jpg" width="240" alt="Follow-up with DO 5 ppm, not below 4"> | <img src="Docs/screenshots/11-after-the-call.jpg" width="240" alt="Medicine step stored in the farmer's words and flagged"> | <img src="Docs/screenshots/13-technician-steps.jpg" width="240" alt="Technician steps: checklist and flagged medicine item"> |

## What works without keys, and what needs one

| Feature | No key | `SARVAM_API_KEY` set |
|---|---|---|
| Main screen, ponds, diary, follow-ups, summary, After the call | ✅ | ✅ |
| Listening (Telugu speech-to-text) | ✅ Chrome's built-in recognition (`te-IN`, needs internet) | ✅ Sarvam `saaras:v4`, through our server |
| Speaking Telugu | ✅ the device's Telugu voice (Android has one), else the pre-recorded clips (a laptop), else on-screen text | ✅ the same; Sarvam `bulbul:v4-flash` only for lines the clips cannot cover (the farmer's own words) on a device with no Telugu voice |
| Badge | “Browser speech” + “Sarvam: key not set” | “Sarvam” |

| Feature | No key | `OPENAI_API_KEY` set |
|---|---|---|
| Understanding the farmer's words | ✅ our keyword parser | ✅ the AI brain (`gpt-6-luna` by default), checked by code, with the parser as the fallback |
| Ask about my ponds, past-incident recall, “did that help?” | — (not shown) | ✅ the AI brain points at saved records; code reads them out |
| Badge | “AI brain: key not set” | “AI brain: gpt-6-luna” |

Keys are only ever read by the server. The browser never sees them, and they are never logged.

If Sarvam fails (credits run out, rate limit, service down), listening switches to Chrome's recognition and speaking
to the recorded clips, and the badge says "Sarvam unavailable". Sarvam is tried again after 30 seconds, then after
longer waits (up to 5 minutes) if it keeps failing; the badge clears when it works again.

## The AI brain (optional): what it does and does not do

**The rule: the model understands; the code decides and speaks anything risky.** With no `OPENAI_API_KEY` the app
behaves exactly as before. The trial that chose the model and set these limits is in
[spikes/llm-brain/RESULTS.md](spikes/llm-brain/RESULTS.md).

**What it does (stage one, now):** it reads what the farmer said in the current step and returns strict JSON: pond, symptoms,
parameter, reading, unit, and a separate yes or no. Keeping yes or no separate is what lets “కాదు, 2.6” (no, 2.6) be both a
no and a corrected reading. It helps most with mixed-language phrases our word lists miss, such as
“రెండో tank లో నీళ్ల colour మారింది”.

**What it does not do:**
- It does not compose what the app says. Every word is a fixed line or a fixed template, except five plain questions it
  may reword (stage three, below), each checked by code before it is spoken.
- It does not confirm or save anything. Readings are still read back digit by digit, and only a clear spoken yes (or a tap) saves.
  If the model hears “yes” in a weak “హా అండి”, or in words with no yes in them, it still doesn't count at a step that saves
  or fixes a number. That decision is in code (`shared/brain/understanding.ts`).
- It does not decide about oxygen. The MPEDA rule is code, as before.
- It does not name diseases, medicines or doses, and it is not used After the call, where the technician's words are kept exactly as said.
- No confidence score is asked for: the trial showed it is the same on right and wrong answers.

**Checks in code on every answer:**
- The pond must be one of this farmer's ponds.
- A reading must be a number the farmer actually said, as our own number reader finds it.
- If our reader finds a number that could be read two ways (“రెండు ఎనిమిది”), or several readings, our reader decides.
- If the model and the code hear different yes/no answers, the app asks again.
- An answer of the wrong shape is ignored.

Anything that fails a check falls back to the keyword parser for that field.

**When it is asked:** only for spoken, typed or sample answers, never for taps. A plain, clear “అవును” or “కాదు”
at a yes-or-no step goes straight on without a model call, and so do repeat, stop, later and medicine words. While the
model works the screen shows “అర్థం చేసుకుంటున్నాను… / Understanding what you said…”.

**When it fails, nobody hears about it.** No key, a timeout (6 seconds on the server, 6.5 in the browser), a limit or an error
all mean that answer is read by the keyword parser, exactly as before. With a key, a turn that goes to the model waits about
2 seconds (4.3 s at worst in the trial).

**What it is sent:** the farmer's words for this one turn, the question the app just asked, and this visitor's pond
numbers and sides, built on the server from the database. No names, no other visitors' data, nothing from the
private folder. It has its own per-visitor and per-IP limits (the same windows as Sarvam) and its own daily cap
(`BRAIN_DAILY_CAP`, 2,000 calls, about ₹22 a day at the trial's measured ₹0.011 a call).

**In Judge view** a small panel shows who read the last answer (the AI brain, the keyword parser and why, or code
alone), what the AI understood after the checks, and which code rule decided.

### Stage two: memory (the model points at records, code reads them)

**The rule: the model returns record ids, never words.** The server offers it this visitor's own records, each with
an id; it answers with ids only. Code drops any id that is not one of those, or not on the pond being asked about,
and then speaks the values from the saved records in fixed sentences. With no key none of this appears, and every
screen and step is as before.

- **Ask about my ponds** (Home, and each pond's diary). “రెండో చెరువులో చివరి ఆక్సిజన్ ఎంత?” is answered as
  “రెండో చెరువు రికార్డు: నిన్న (9 డిసెంబర్): ఆక్సిజన్ 4.8 mg/L”, read digit by digit like every other number.
  A pond named in the question wins; otherwise the pond whose screen it was asked from. A question that is not
  about the ponds gets one fixed line (“నేను మీ చెరువుల రికార్డుల గురించి మాత్రమే చెప్పగలను.”) and no answer.
- **Past-incident recall in an emergency**, after the pond is confirmed. The model picks a similar past incident
  (it sees only ids, ponds, dates and the English summaries). Code then says, in a fixed format: the pond and date,
  the technician's steps in the farmer's own stored words, whether they helped, and to confirm with the technician now.
- **“Did that help?”** at the follow-up, only when that concern has technician steps. Only a clear yes counts as yes;
  the answer is saved with the incident, so the next recall can say it.
- **Medicine wording** is only ever read from a saved technician step, only for the same pond, only in answer to a
  medicine question or in a recall, and always with “టెక్నీషియన్‌తో మళ్ళీ నిర్ధారించుకోండి”. For another pond the recall
  says there was a medicine step and to ask the technician, without the words. A medicine question on a pond with
  no such record gets the usual refusal. In an emergency the medicine refusal is unchanged.
- **Sample data:** Pond 2's sample concern is a closed past incident about six weeks before the demo date, with three
  technician steps (two done actions and one medicine step) and “helped: yes”. It is history: it is not in Needs
  attention and adds nothing to the checklist.

The new lines are not among the recorded clips, so a laptop with no Telugu voice shows them on screen (or speaks them
with Sarvam when a key is set).

### Stage three: natural voice (a few questions reworded, checked by code)

**Only these five questions may be reworded**, because they hold no number, no pond name and no medicine:
“ఎప్పటి నుంచి?” (since when), “ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?” (did you test), “ఇంకా ఏమైనా కొలత ఉందా?” (any other
reading), and at the follow-up “ఇప్పుడు రొయ్యలు మేత బాగా తింటున్నాయా?” and “కొత్తగా ఆక్సిజన్ లేదా పీహెచ్ కొలిచారా?”. The model
may acknowledge what the farmer just said in a few words, for example “అయ్యో, ఎప్పటి నుంచి?” after a report of dead prawns.

**Never reworded:** the digit read-back, every confirmation, the unit and time questions, the feed quantity question,
the warnings and safe lines, the MPEDA line, the save question, refusals, After the call, and every recall and medicine
sentence. A test holds this list (`shared/brain/reword.ts`).

**Checks in code on every rewording** (on the server, and again in the browser): at most two short sentences and 20
words; Telugu script plus a few English farm words; no digits and no number words; no pond side; no medicine or dose
words; it ends with a question mark and keeps the question's key word. A rewording that fails is retried once, then
the fixed line is used.

**It never slows the conversation.** The rewording is asked for as soon as the reply is known, while the lines before
the question are spoken. The app waits at most 1.5 seconds from that request; if it is late, the fixed line is spoken.
It is asked for with the model's fastest setting (about 1.3 to 2.2 s in our live check). A reworded line has no recorded
clip, so it is used only when the device's Telugu voice or Sarvam can speak it; otherwise the fixed line and its clip.

**The switch:** `BRAIN_NATURAL_VOICE=off` turns this off and leaves the rest of the brain on. In Judge view a panel
shows whether natural voice is on, how many questions were reworded or fixed, and why the last one was; each
reworded line is marked ✎ with the fixed line it replaced.

**Live check (10 Dec):** three runs of the main flow, 9 rewordings asked for: 4 passed every check and were spoken,
5 arrived after 1.5 seconds and the fixed line was spoken, none failed a check. The model's rewordings so far are short
(“అలానా, ఎప్పటి నుంచి?”, “సరే, ఆక్సిజన్ లేదా పీహెచ్ పరీక్ష చేశారా?”); a native speaker should judge them.

## Protecting the Sarvam credit

The live link is public and Sarvam charges per use (listening ₹0.49 a minute, speaking ₹2 per 1,000 characters
with bulbul v4 flash). Every call to Sarvam goes through the server, which checks, in order:

| Limit | Value | Why |
|---|---|---|
| Per visitor ID | 15 a minute, 150 a day | A full Pond 2 conversation is about 12 Sarvam turns; 150 is about twelve conversations. |
| Per IP address | 30 a minute, 300 a day | Higher, since farmers on one Wi-Fi or carrier can share an address. Inventing new visitor IDs does not get round it. |
| Whole server, per day | 500 (`SARVAM_DAILY_CAP`) | Counted in one SQLite statement, so it cannot be overrun by parallel requests, and kept across restarts. |
| Listening audio | 30 s, 1 MB | Read from the audio itself (WebM, Ogg, WAV, MP3), not from the browser. Sarvam's REST limit is also 30 s. |
| Speaking text | 200 characters | At most ₹0.40 a request. Longer lines are spoken from the recorded clips. |

A real farmer turn is about 5 seconds, so 500 turns cost about ₹20. The worst case is higher: about ₹123 a day if
every request were 30 s of listening, or ₹200 if every request were a full 200-character line, which is more than a
₹100 credit. Lower `SARVAM_DAILY_CAP` if the credit must last through misuse. A line already spoken
is served from a cache and costs nothing.

When any limit is reached there is no error screen: the server answers 429 with `Retry-After`, and the app
switches to browser listening, the device's Telugu voice and the recorded clips, exactly as when Sarvam fails.
It tries Sarvam again only after the server's wait (until midnight IST for the daily cap).

## Demo sessions (not a login)

Several people can try the live link at once without seeing each other's data. The first time a browser opens
the app, it makes a random 128-bit **anonymous visitor ID**, keeps it in local storage, and sends it with every
request (`X-Visitor-Id`). The server keeps everything per visitor ID: ponds, diary, readings, follow-ups,
technician summaries, After-the-call steps, **Reset demo** and the **demo clock** (the ← → arrows on the demo date).

- **This ID is a demo session marker, not a login.** It is not an account, it names no one, and it needs no
  personal data. Anyone who has the ID in their browser sees that demo farm.
- A new visitor gets the sample farm. Clearing the site's data in the browser starts a fresh one.
- Requests with a missing or malformed ID are rejected (400).
- Data is deleted after **7 days without a visit**. At most 2,000 demo farms are kept; past that, the
  longest-idle one is deleted first.
- The technician summary is shared as **plain text** (share sheet or copy), never as a link, so it reads the
  same on the technician's phone.

## Environment variables

All optional. See [.env.example](.env.example).

| Variable | Default | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | empty | Enables the Sarvam provider (server-side proxy). |
| `SPEECH_PROVIDER` | `sarvam` if a key is set, else `browser` | Set `browser` to force browser speech. |
| `SARVAM_TTS_MODEL` / `SARVAM_TTS_SPEAKER` | `bulbul:v4-flash` / `kavitha_te_conversation` | Sarvam voice. |
| `SARVAM_DAILY_CAP` | `500` | Most Sarvam requests (listening + speaking) per IST day, for the whole server. `0` turns Sarvam off. |
| `OPENAI_API_KEY` | empty | Enables the AI brain (server only; never sent to the browser or logged). |
| `OPENAI_MODEL` | `gpt-6-luna` | The model the AI brain uses. |
| `BRAIN_DAILY_CAP` | `2000` | Most AI brain calls per IST day, for the whole server. Separate from Sarvam's. `0` turns the brain off. |
| `BRAIN_NATURAL_VOICE` | on | `off` stops the AI brain rewording questions (stage three); the rest of the brain stays on. |
| `TRUST_PROXY` | `0` (`1` on Render) | Proxies in front of the server, so per-IP limits see the visitor's address. |
| `PORT` | `8080` | HTTP port. |
| `DATA_DIR` | `/data` in Docker, `./data` locally | Where the SQLite file lives (a Docker volume). |

## Architecture

- **One Node 24 + TypeScript service** (`server/`): Express JSON API plus the built web app. It runs `.ts`
  directly (Node's type stripping), so the server has no build step.
- **SQLite via Node's built-in `node:sqlite`**, so nothing native has to compile in Docker. Data lives on the
  `aquarakshak-data` volume and survives restarts.
- **React + TypeScript web app** (`web/`), mobile-first: Home, Conversation, the Ponds tab (pond list, then each pond's diary), Technician summary.
  The bottom bar has three tabs: Home, చెరువులు / Ponds and After the call. A conversation left for another tab stays
  where it was (paused) and Home's mic goes back to it.
- **The conversation is a deterministic state machine** (`shared/engine/conversation.ts`). Program logic
  alone decides step order, number parsing, units, the threshold, confirmation and saving. The optional AI brain
  only hands it labels for the farmer's words, which the engine checks before use (see “The AI brain” above).
- **Speech provider interface** (`web/src/speech/`): `browser` (Web Speech API) or `sarvam` (our server proxies
  `/api/speech/stt` and `/api/speech/tts`).
- **Every spoken line** (`shared/speech/lines.ts`) is Telugu with an English gloss on screen, and is built from
  166 clips: whole sentences, with numbers and dates as separate pieces. A device with its own Telugu voice speaks
  the whole sentence with it; a laptop with none plays the clips, preloaded and joined without gaps, with no key. See [Docs/telugu-audio.md](Docs/telugu-audio.md).
- The server re-validates everything it saves (possible ranges, units, pond) and recomputes the guidance itself.

```
shared/   engine (state machine, guidance, after-call) · nlu (numbers, words) · brain (checks on the AI's answers) · speech lines · safety rule
server/   API, SQLite, sample data, validation, technician summary, Sarvam proxy, AI brain endpoints, clip recorder
web/      React screens, browser and Sarvam speech, demo mode
spikes/   M0 Telugu speech test runner and results (82 scenarios, Android + Windows Chrome)
```

## Safety rules

- **One verified rule only.** MPEDA's Better Management Practices recommend **4 to 6 ppm** dissolved oxygen,
  with aeration advised below 4 ppm at night and early morning. Source:
  [MPEDA Better Management Practices](https://mpeda.gov.in/?page_id=728). ppm and mg/L are treated as the same.
- A **confirmed DO below 4 mg/L** shows an urgent warning in simple Telugu: check aeration, measure again,
  call a qualified aquaculture technician, with the source shown.
- Every other parameter says **“reference not yet configured”**. No invented thresholds.
- **No disease names, no medicines, no doses.** Asked, the app says it cannot and points to a technician.
- **Numbers are never guessed.** Readings are read back digit by digit (2.8 → రెండు పాయింట్ ఎనిమిది), the unit is
  asked, and pond, value, unit and time are confirmed. “రెండు ఎనిమిది” (“two eight”) is unclear, so the app asks again;
  2.8 is never stored as 28. Impossible values (pH above 14, DO 28, negatives) are rejected.
- **Nothing is saved without a clear spoken yes** (or a tap). A one-syllable “హ” never confirms a save.
- **After the call:** technician steps are saved as **“Farmer's recollection of the technician's advice, not verified”**.
  Medicine names, quantities and doses are kept in the farmer's exact words, flagged “confirm again with your
  technician”, and never become checklist steps.
- Shown on every screen: **“Guidance is demonstrative until reviewed by a qualified expert.”**

## How it was tested

- **M0 field check, before any app code:** an 82-scenario Telugu speech runner on Android Chrome and Windows Chrome
  (accents, a second speaker, fan and aerator noise, distance, failure cases, speech output).
  Results and the design rules they set: [spikes/m0-speech/RESULTS.md](spikes/m0-speech/RESULTS.md).
- **310 automated tests** (`npm test`): the M0 transcripts, 2.8 vs 28, the DO rule, the full Pond 2 flow, weak yes,
  corrections, noise fallback, medicine refusal, after-the-call classification, API validation, pond separation,
  persistence across restart, no-key behaviour, the Sarvam proxy against a fake network, the Sarvam fallback and retry, and sample answers tapped quickly while the app
  speaks or listens (one audio source at a time, no false retry, nothing saved twice), and the AI brain with a fake model
  (no key: parser; timeout: parser; a pond or a number the model invented: rejected; a weak yes: never confirms; “కాదు, 2.6”: a correction;
  a plain yes: no model call; its own daily cap; the key never in a response or a log; record ids on another pond, of
  another visitor or made up: dropped; medicine wording never for another pond; “did that help?” only on a clear yes; each check on a rewording, one retry then
  the fixed line, the 1.5-second limit, the never-reworded list, and the switch turned off).
- **Live test on Android with Sarvam** (29 Nov): the full Pond 2 flow worked by voice. Its six findings are fixed, each with
  a test (`shared/engine/fieldtest.test.ts` and the speech tests): Sarvam retried after a failure, Brave detected,
  "2va cheruvulo" read as Pond 2, durations in English, the confirmed time saved, and short sounds like "aa" never a yes.
- **Next-day follow-up on Android** (29 Nov): five more findings fixed, each with a test (`server/src/followup.fieldtest.test.ts`
  and the speaker tests): natural answers like "మేత బాగా తింటున్నాయి" understood, "I didn't understand" plus an example
  (not "I couldn't hear") when speech was heard, the demo date at the top of Home (now with ← → arrows), the device
  voice used right after a page load, and each follow-up shown under its concern in the diary with both dates.
- **Farmers** (30 Nov): twelve farmers in Eluru district used the live app on their own Android phones in Chrome.

## Known limitations

- Chrome's built-in recognition sends audio to Google and needs internet; it does not work offline.
- Brave and Firefox cannot use browser recognition. The app says so in Telugu and English and offers the buttons;
  with a Sarvam key, listening goes through Sarvam instead (not yet tried in Brave).
- On a phone the screen is kept on while the app listens or speaks (Screen Wake Lock, where the browser supports it).
  If the phone's Telugu voice fails on a sentence, that sentence plays from the recorded clips and the next sentence
  tries the phone's voice again; the voice label shows the reason.
- Windows has no Telugu voice, so the app ships **166 pre-recorded Telugu clips** (generated once with Sarvam) and
  joins them to speak. Free text that has no clip, such as the farmer's own words read back, is spoken by Sarvam when
  a key is set, and otherwise shown but not spoken on a laptop. Android Chrome uses its own Telugu voice, whose
  quality depends on the phone's Google speech engine.
- Understanding is keyword-based for this one flow: good for the phrases tested in M0, not open conversation.
  Strong accents were the weakest case. That is why the transcript is always visible and editable, and why everything is confirmed.
- One demo farm per browser (anonymous visitor ID, see Demo sessions), no login, no sync between a farmer's devices. Dates use a demo clock (the ← → arrows on the demo date).
- The Sarvam adapter is tested against a fake network and was tested live on Android Chrome (29 Nov).
- Uploading or transcribing the technician's call recording is out of scope (roadmap).

## Built by voice with Wispr Flow and Claude Code

Built by BV, solo, between 27 and 30 Nov 2026.

- **Spoken, not typed:** instructions to the coding agent were dictated with [Wispr Flow](https://wisprflow.ai):
  plans, approvals, test reports, corrections.
- **Claude Code wrote the code**, one approved milestone at a time (M0 speech check → M1 skeleton → M2 state machine →
  M3 speech and demo mode → M4 diary and summary → M5 After the call → M6 Sarvam → M7 release), with small commits.
- **Tested before it was built:** M0 was an 82-scenario Telugu speech test run by voice on a phone and a laptop;
  its recorded transcripts are now automated tests.
- The product itself is the same idea for farmers: the work is done by speaking.
