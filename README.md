# AquaRakshak 2.0 · ఆక్వా రక్షక్

This continues the [Round 2 prototype](https://github.com/bharatvamsi34/aquarakshak) for the finale.

**A Telugu voice companion for a shrimp pond: tell it anything, and it asks only what is missing.**

AquaRakshak is for small Vannamei shrimp farmers in coastal Andhra Pradesh. The farmer taps one mic and talks:
a problem at a pond, today's feed and oxygen, a question about the ponds, or what the technician said on the phone.
The app works out which of these it is, takes what the farmer already said, asks one question at a time for what is
missing, reads every number back, and saves only after a clear "yes". When oxygen is low it says so at once.

It is **decision support, not diagnosis**. It never names a disease and never suggests a medicine or a dose.

> Scaler × Wispr "India Runs on Voice", finale build. The data on screen is **sample data**.

## Who it is for, and why voice

From interviews with seven farmers in Eluru district: one farmer saw the water change colour and the prawns go
off-feed, did not know what to check first, delayed the water test and the technician call, and lost the crop in two
months. Farmers keep no written records, answer technicians from memory, can't read lab reports unaided, and forget
the steps a technician gives over the phone.

They speak everyday coastal Telugu mixed with English farm words (feed, oxygen, DO, pH, check tray). Typing, forms
and logins don't work at a pond edge with wet hands, so **the main task is done by speaking**.

## Run it

```bash
docker compose up --build
```

Open **http://localhost:8080**. Health check: http://localhost:8080/health. Use **Chrome** (desktop or Android) for
voice, and allow the microphone on the first tap.

**Without keys** (no `.env` at all) the app runs fully. It understands the farmer with its own keyword parser and
speaks with the device's Telugu voice or its recorded clips. This is what CI checks on every push
([.github/workflows/ci.yml](.github/workflows/ci.yml)): a clean checkout with no `.env`, `docker compose up --build`,
the main screen, and a saved reading surviving a container restart.

**With keys**, copy [.env.example](.env.example) to `.env` and set either or both:

- `OPENAI_API_KEY` turns on the AI brain (below).
- `SARVAM_API_KEY` turns on Sarvam listening and speaking through the server.

Keys are read only by the server. The browser never sees them, and they are never logged.

<details><summary>Without Docker (Node 24.21 or newer; see <code>.nvmrc</code>)</summary>

```bash
npm ci
npm run build
npm start            # http://localhost:8080   (PORT=8090 npm start to use another port)
npm test             # all automated tests
npm run typecheck
```

With a key, set it in the shell before `npm start` (for example `OPENAI_API_KEY=... npm start`). Older Node versions
cannot run the TypeScript server directly: use Docker instead.
</details>

**If something gets in the way**

- *Docker says it can't connect*: start Docker Desktop first, then run the command again.
- *Port 8080 is busy*: change the left side of `"8080:8080"` in `docker-compose.yml` (e.g. `"8090:8080"`).
- *The mic is blocked on a phone opened via your laptop's IP address*: browsers allow the microphone only on
  `localhost` or HTTPS. Use the laptop's Chrome or a hosted HTTPS link ([Docs/deploy.md](Docs/deploy.md)). Until
  the mic works, the app offers sample phrases to tap.
- *No sound*: check the volume and that the tab isn't muted.

## The app: two tabs and the Home mic

The bottom bar has two tabs.

- **Home (హోమ్).** A big mic ("Tap and speak") that takes anything. Under it are shortcuts:
  - **Report a problem**;
  - **Ask about my ponds**;
  - **What the technician said**.

  Below the shortcuts are today's **checklist** (the technician's steps) and **Needs attention** (ponds with a
  follow-up due). A conversation left unfinished is kept, paused, across tabs and reloads, and Home offers to go back
  to it or start a new one.
- **చెరువులు / Ponds.** One card per pond: crop day, last oxygen and its state, last feed. Tap a pond to open its diary
  (every report, reading, follow-up and technician step, with dates), and to ask about that pond.

**The Home mic.** With the AI brain on, the farmer can say anything and the app takes it to the right flow:

- a problem becomes a report;
- feed or a reading becomes today's entry;
- a question becomes an answer from the records;
- the technician's advice goes to After the call, word for word.

A greeting or "what can you do?" gets one fixed line ("I can note a problem at a pond, save today's entry, or answer
questions about your ponds") and the opening question again. With no key, anything said at the Home mic is taken as
a problem report, as in Round 2.

Every flow speaks first, then listens, and never listens while it speaks. A **pause** button stops both.

## The four flows

1. **Report a problem.** The app goes through a checklist and asks only what the farmer has not already said:
   - pond (confirmed only when unclear);
   - one line of that pond's history;
   - since when;
   - feed, and feed left in the tray (feeding problems only);
   - water tested;
   - oxygen reading.

   When prawns are dying or at the pond edge and there is no oxygen reading yet, oxygen is asked first. Then come the
   verdict, what to check next, and "shall I save?".
2. **Today's entry.** Pond, today's feed and today's oxygen. Everything is read back once and saved on a clear yes.
   No problem is opened.
3. **Ask about my ponds.** "What was the last oxygen in Pond 2?", "how has oxygen gone this week?", "compare the
   ponds". The AI picks the kind of question and the records; **code computes the answer and speaks the values** from
   the saved records:
   - latest;
   - trend (up to 7 readings: first and last, up/down/about the same, the lowest);
   - compare;
   - records.
4. **What the technician said (After the call).** The farmer repeats the technician's advice. It is saved exactly as
   said, as *"Farmer's recollection of the technician's advice, not verified"*. Medicine wording is flagged and never
   becomes a checklist step.

Two more conversations come from these:

- the **next-day follow-up** for an open problem ("are they eating well now?", any new reading, "did the advice
  help?"). A concern closes only when feeding has improved and a confirmed oxygen reading is 4 or more. "Improved"
  with no oxygen reading is saved, but the concern stays open and under Needs attention for the next day;
- the **checklist**, which walks through the technician's steps.

## The three verdict levels

The verdict is decided by code from two verified rules (below), never by the AI. It is spoken as soon as it is known.
Low oxygen alone decides urgent; pH never makes a case urgent.

| Verdict | When | What the app does |
|---|---|---|
| **Urgent** | A confirmed oxygen reading below 4 mg/L, or one already saved today | The warning at once: check aeration, measure again, call a qualified technician, with the MPEDA source. Then straight to "shall I save?". If the reading came from today's records, the app first says "today's oxygen is already in the records" with the value. |
| **Watch** | A problem report with oxygen 4 or more, or with no reading; or a confirmed pH outside 7.5 to 8.3 | "Keep a close watch", what to check next, and when to call the technician. A pH outside the range also gets "pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm with your technician." (in today's entry: "pH alone does not make this urgent, but keep a close watch."). |
| **Nothing urgent by the oxygen rule** | Today's entry with oxygen 4 or more, and no pH outside the range | That line only. A daily entry with no reading is just saved, with no verdict. A pH within the range adds "pH is within MPEDA's range, 7.5 to 8.3." |

No line ever says "healthy", "safe" or "normal". A fuzz test checks every line the app can say.

## The AI brain, and how it is kept safe

With `OPENAI_API_KEY` set (model `gpt-6-luna` by default), the AI reads every answer the farmer gives. It also gets
the conversation so far and that pond's records, and returns strict JSON: the kind of message, pond, symptoms,
readings with their time of day, feed, and yes or no. It may also return one short linking sentence ("Oh, the
prawns are coming to the edge").

**The rule: the model understands; code decides and speaks anything risky.**

- **The AI never writes a number, a medicine, a dose or a disease name.** Every number spoken comes from code,
  from the farmer's own words or the saved records. Questions are answered by code from the records the AI points at.
- **Every fact the AI returns is checked in code** against the farmer's words (`shared/brain/turn.ts`):
  - the pond must be one of this farmer's ponds;
  - a reading must be a number our own reader finds in what was said;
  - a number that can be read two ways ("రెండు ఎనిమిది", "two eight") is asked again;
  - a time later than now becomes "measured now".

  If the AI misses a reading or a feed amount the farmer said plainly, code's own reader takes it. Anything that
  fails a check is dropped and asked.
- **Every number is read back** (2.8 → "రెండు పాయింట్ ఎనిమిది") **and needs a clear yes.** A weak "హా" never confirms.
  Nothing is saved without a clear yes or a tap.
- **The linking sentence is checked:** at most 14 words, no question, no number, no pond, no medicine and no verdict
  word. If it fails, it is not spoken.
- **The technician's words are stored exactly as said**, and medicine wording is never carried to another pond.
- **Only this visitor's pond records go to OpenAI.** No names and no other visitor's data. Technician steps are sent
  only as "(a step)".
- **Limits:**
  - 4 seconds on the server (4.5 in the browser), after which the keyword parser takes the answer;
  - per-visitor and per-IP limits;
  - a daily cap (`BRAIN_DAILY_CAP`, 2,000 calls).
- **With no key, the app behaves exactly as it does without the brain:** the keyword parser, the Round 2 flow, no
  model calls.

In **Judge view** a panel shows "What the AI found" after code's checks, and each rule code applied.

### The `BRAIN_FLOW` setting

| `OPENAI_API_KEY` | `BRAIN_FLOW` | What runs |
|---|---|---|
| not set | anything | The Round 2 flow with the keyword parser. The setting does nothing. |
| set | unset, `v2` or anything else | **Brain v2** (this README): the AI reads every answer, and the app asks only what is missing. |
| set | `v1` | The earlier brain: the same Round 2 flow, with the AI only helping to read each answer. |

The follow-up, After the call and the checklist run on the same checked engine in every case. With brain v2 on, the
follow-up also gives the urgent warning at once when a low reading is confirmed.

## For judges: English view and sample responses

The app opens in Telugu, as a farmer would use it. Tap **Judge view (English labels)** in the top right to show English
large with the Telugu small underneath.

The typing box says "Type here", and after "not understood" or "not heard" the app adds "Type your answer, or tap a
sample response below."

- **English mic (Judge view only).** In Judge view the mic and the voice are English by default, and the screen shows
  English only, with no Telugu line under it. A small switch under the Home mic chooses Telugu instead, to demo
  Telugu speech with English labels; the Telugu line then shows under the English again. English
  sends the recording to Sarvam as Indian English through the same server route (`/api/speech/stt?lang=en-IN`), or
  to the browser's English recognition without a Sarvam key. Everything after that is the same: the same brain, the
  same checks, every number read back, nothing saved without a clear yes ("uh huh", "maybe" or "I think so" never
  confirm), impossible values refused, medicine and disease questions refused. If English speech-to-text fails or
  times out, the app gives the same "please say it again" line as in Telugu and opens the typing box. Outside Judge
  view the mic is always Telugu.
- **English replies (Judge view, mic set to English).** The app speaks each line's English instead of its Telugu:
  the device's English voice first (Indian English if there is one), then Sarvam's English voice
  (`SARVAM_TTS_SPEAKER_EN`, default `simran_en_customer`), then the usual Telugu voice as a last resort. The screen
  shows English only. Only code's own English is spoken: a line the AI reworded is
  spoken as the fixed line it replaced, and the AI's English linking sentence passes the same checks as the Telugu one
  (no number, pond, medicine, dose, disease or verdict) or "Okay, I understand." is used. With the mic set to Telugu,
  nothing changes.

- **Sample responses at every step** of every conversation: the main flow, the follow-up and After the call, as well as
  Home, today's entry, questions and the checklist. Each sample shows the Telugu phrase with its English meaning, and
  its label says where it leads. For example, "Pond 2: prawns dying, oxygen 2.8 (urgent)" leads to the urgent
  warning. Tapping one answers the step exactly as speech would, and it is labelled as tapped, not spoken.
  The microphone stays on. A test taps every sample in every flow and checks that it reaches the outcome its label
  promises.
- When the app cannot understand what it heard, the retry message adds **"Type your answer, or tap a sample response
  below."**
- A question about anything other than the ponds gets "I can only help with prawn ponds for now." (the Telugu line is
  unchanged).

The next-day follow-up appears under **Needs attention** on the day after a problem is reported. (The demo date
control is hidden from the **Info** sheet ("About this app"), which lists the live and planned rules and has **Reset demo** at the bottom; the date code and the follow-up logic behind it are unchanged.)

## Safety rules

- **Two verified rules only**, both from [MPEDA Better Management Practices](https://mpeda.gov.in/?page_id=728):
  - **Dissolved oxygen 4 to 6 ppm** recommended, with aeration advised below 4 ppm at night and early morning. Oxygen
    is always taken in mg/L (the same as ppm); the unit is said in the read-back. Below 4 is **urgent**.
  - **pH 7.5 to 8.3** optimum. A pH is accepted wherever an oxygen reading is, with the same read-back and clear
    yes. Outside the range is **watch**, never urgent: "pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm
    with your technician." The app never suggests lime, molasses or any other treatment, medicine or dose for it.
  The card shows each rule with its source, the way oxygen is shown.
- Every other parameter says **"reference not yet configured"**. No invented thresholds. [Docs/RULES.md](Docs/RULES.md)
  lists MPEDA's other water values, planned but not in the app, and when a rule is added.
- **No disease names, no medicines, no doses.** A question about a medicine, antibiotic, drug, dose, treatment or a
  disease name, in English or Telugu, gets one fixed refusal, decided by code before the AI is called, in Ask about my
  ponds and everywhere else: *"I can't suggest medicines or doses. Please ask your technician. I can only help with
  your ponds' records."* Only saving what the technician said is exempt: those words are stored as said.
- **Numbers are never guessed.** "రెండు ఎనిమిది" ("two eight") is unclear, so the app asks again; 2.8 is never
  stored as 28. Impossible values (pH above 14, DO 28, negatives) are rejected. The server checks everything again
  before saving.
- **Nothing is saved without a clear yes** (or a tap).

## What works without keys, and what needs one

| Feature | No key | Key set |
|---|---|---|
| Home, Ponds, diary, the four flows, follow-up, checklist, technician summary | ✅ the keyword parser | ✅ the AI brain (`OPENAI_API_KEY`) |
| Home mic takes anything; greetings; daily entry and questions by voice | — (taken as a report) | ✅ `OPENAI_API_KEY` |
| Ask about my ponds | — | ✅ `OPENAI_API_KEY` |
| Listening (Telugu speech-to-text) | ✅ Chrome's built-in recognition (`te-IN`, needs internet) | ✅ Sarvam `saaras:v4` (`SARVAM_API_KEY`) |
| Speaking Telugu | ✅ the device's Telugu voice, else the recorded clips, else on-screen text | ✅ the same, plus Sarvam `bulbul:v4-flash` for lines with no clip |

If Sarvam fails or reaches a limit, listening switches to Chrome's recognition and speaking to the device voice or
the recorded clips, with no error screen. Sarvam is tried again later.

## Protecting the paid services

The live link is public, so every Sarvam and OpenAI call goes through the server, which checks limits per visitor ID,
per IP address and per day for the whole server:

- Sarvam: 15 a minute and 150 a day per visitor, 30 and 300 per IP, `SARVAM_DAILY_CAP` (500) in all. Audio is at
  most 30 s and 1 MB, and spoken text at most 200 characters.
- AI brain: the same per-visitor and per-IP windows, and `BRAIN_DAILY_CAP` (2,000) in all.

When a limit is reached the server answers 429 and the app quietly falls back, exactly as when the service fails.

## Demo sessions (not a login)

The first time a browser opens the app, it makes a random **anonymous visitor ID**, keeps it in local storage, and
sends it with every request. The server keeps everything per visitor ID: ponds, diary, readings, follow-ups,
technician steps, **Reset demo** and the **demo date**. The ID is not an account and names no one. A new visitor gets
the sample farm. Data is deleted after 7 days without a visit; at most 2,000 demo farms are kept.

## Environment variables

All optional. See [.env.example](.env.example).

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | empty | Turns on the AI brain (server only; never sent to the browser or logged). |
| `OPENAI_MODEL` | `gpt-6-luna` | The model the AI brain uses. |
| `BRAIN_FLOW` | `v2` | With a key: `v1` brings back the earlier brain. With no key it does nothing. |
| `BRAIN_DAILY_CAP` | `2000` | Most AI brain calls per IST day for the whole server. `0` turns the brain off. |
| `BRAIN_NATURAL_VOICE` | on | `off` stops the earlier brain rewording a few plain questions. |
| `SARVAM_API_KEY` | empty | Turns on Sarvam listening and speaking (through the server). |
| `SPEECH_PROVIDER` | `sarvam` if a key is set, else `browser` | Set `browser` to force browser speech. |
| `SARVAM_TTS_MODEL` / `SARVAM_TTS_SPEAKER` | `bulbul:v4-flash` / `kavitha_te_conversation` | Sarvam voice. |
| `SARVAM_DAILY_CAP` | `500` | Most Sarvam requests per IST day for the whole server. `0` turns Sarvam off. |
| `TRUST_PROXY` | `0` (`1` on Render) | Proxies in front of the server, so per-IP limits see the visitor's address. |
| `PORT` | `8080` | HTTP port. |
| `DATA_DIR` | `/data` in Docker, `./data` locally | Where the SQLite file lives. |

## Architecture

- **One Node 24 + TypeScript service** (`server/`): an Express JSON API plus the built web app. It runs `.ts`
  directly (Node's type stripping). SQLite through Node's built-in `node:sqlite`, on a Docker volume.
- **React + TypeScript web app** (`web/`), mobile-first.
- **The conversation engines are code** and decide everything the farmer hears:
  - `shared/engine/brainflow.ts`: brain v2 (Home, Report, Today's entry, Ask);
  - `shared/engine/conversation.ts`: the keyword flow, the follow-up, After the call and the checklist.
- **The AI's answers are checked** in `shared/brain/`. The one oxygen rule is in `shared/safety.ts`.
- **Every spoken line** is Telugu with an English gloss on screen (`shared/speech/`). A device with a Telugu voice
  speaks it; a laptop with none plays 166 recorded clips, joined without gaps.

```
shared/   engines, number and word readers, checks on the AI's answers, spoken lines, the safety rule
server/   API, SQLite, sample data, validation, technician summary, Sarvam proxy, AI brain endpoints
web/      React screens, speech, Judge view
spikes/   M0 Telugu speech test runner and results, the AI model trial
```

## How it was tested

- **498 automated tests** (`npm test`), with a clean typecheck. They cover:
  - every check on the AI's answers, with a fake model;
  - each flow with and without an AI answer;
  - every Judge sample response in every flow;
  - urgent, watch and nothing-urgent, the weak yes, 2.8 vs 28;
  - nothing saved without a clear yes, the medicine rules, the technician's exact words;
  - no-key behaviour, the spend caps, the key never in a response or a log;
  - a fuzz test of 2,000 random conversations.
- **Live checks with the real model**, typed. Each round of fixes was run with the real key, by typing the farmer's
  Telugu into the real app and into a script that drives the same server. The transcripts are in
  [BRAIN_V2_REPORT.md](BRAIN_V2_REPORT.md) and [BRAIN_V2_TESTFIXES.md](BRAIN_V2_TESTFIXES.md). Every choice made along
  the way is in [DECISIONS.md](DECISIONS.md).
- **Round 2 field work, before the AI brain:**
  - the M0 82-scenario Telugu speech test on Android and Windows Chrome
    ([spikes/m0-speech/RESULTS.md](spikes/m0-speech/RESULTS.md));
  - live tests on Android with Sarvam;
  - twelve farmers in Eluru district using the Round 2 app on their own phones.

## Known limitations

- **The live checks of this version were typed, not spoken.** The browser pane used for testing blocks the
  microphone. Speech recognition itself did not change from Round 2.
- **Voice has not yet been tested by farmers on this version.** The farmer trials were of the Round 2 app. Accents,
  noise and the model's understanding of real spoken answers still need a field check.
- **One test fails now and then with "bad port".** Server tests start on a random free port, and Node's `fetch` refuses
  a few port numbers. When the random port is one of them, a test fails with `fetch failed: bad port`. Running the tests
  again passes. It is a test-harness issue, not an app bug.
- The AI model's answers vary from run to run. That is why every fact it gives is checked in code, and why code's own
  reader takes over when it misses one.
- New brain v2 lines have no recorded clips. A laptop with no Telugu voice shows them on screen, or speaks them through
  Sarvam when its key is set.
- Chrome's built-in recognition sends audio to Google and needs internet. Brave and Firefox cannot use it; with a
  Sarvam key, listening goes through Sarvam instead.
- One demo farm per browser, no login, no sync between devices. Dates use a demo clock.
- Uploading or transcribing the technician's call recording is out of scope.

## Built by voice with Wispr Flow and Claude Code

Built by BV, solo. Round 2: 27 to 30 Nov 2026. AquaRakshak 2.0 and the AI brain: December 2026.

- **Spoken, not typed:** instructions to the coding agent were dictated with [Wispr Flow](https://wisprflow.ai):
  plans, approvals, test reports, corrections.
- **Claude Code wrote the code**, one approved stage at a time, with small commits and a written record of every
  decision.
- The product itself is the same idea for farmers: the work is done by speaking.
