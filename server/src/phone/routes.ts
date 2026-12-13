// The phone line (prototype). Twilio carries the call; the engine does everything else (call.ts).
// With any of the five settings missing, every route here answers 503 and the rest of the app is unchanged.
//
//   POST /phone/call     start an outbound call to PHONE_ALLOWED_TO only
//   POST /phone/voice    the call starts (outbound or inbound): greeting, then listen      (Twilio, signed)
//   POST /phone/turn     one thing the farmer said: the engine's reply, then listen again  (Twilio, signed)
//   POST /phone/status   Twilio says the call ended                                        (Twilio, signed)
//   GET  /phone/summary  the technician's page: one row per call

import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { HttpError } from "../errors.ts";
import { CallLines, PHONE_TE } from "./call.ts";
import { callParams, gatherTwiml, hangupTwiml, phoneNumber, startCall, TwilioError, validSignature, type PhoneConfig } from "./twilio.ts";

/** At most one outbound call this often, and this many a day, whoever presses the button. */
export const CALL_GAP_MS = 60_000;
export const CALLS_PER_DAY = 20;

export interface PhoneDeps {
  phone: PhoneConfig | null;
  lines: CallLines;
  fetchImpl?: typeof fetch;
  realNow: () => number;
}

export function phoneRouter(d: PhoneDeps): Router {
  const r = express.Router();
  const form = express.urlencoded({ extended: false, limit: "20kb" });

  r.use((req, _res, next) => {
    if (d.phone) return next();
    // read and discard any body first, then a clean 503 (as the /api fallback does)
    let sent = false;
    const fail = () => {
      if (!sent) (sent = true), next(new HttpError(503, "phone line: settings not set"));
    };
    req.resume();
    req.on("end", fail);
    if (req.readableEnded) fail();
  });
  const cfg = () => d.phone as PhoneConfig;

  /** Only Twilio, signing with our auth token, may drive a call. The URL is the public one Twilio requested. */
  const signed = (req: Request, _res: Response, next: NextFunction) => {
    // PHONE_SKIP_SIGNATURE=1 (Twilio trial only): not checked; a warning was logged at start
    if (cfg().skipSignature) return next();
    const url = cfg().publicUrl + req.originalUrl;
    if (!validSignature(cfg().authToken, url, (req.body ?? {}) as Record<string, unknown>, req.get("x-twilio-signature"))) {
      return next(new HttpError(403, "bad Twilio signature"));
    }
    next();
  };
  const xml = (res: Response, body: string) => res.type("text/xml").send(body);
  const action = () => `${cfg().publicUrl}/phone/turn`;
  const field = (req: Request, k: string) => {
    const v = (req.body as Record<string, unknown> | undefined)?.[k];
    return typeof v === "string" ? v : "";
  };

  // ---- start a call ----
  let lastCall = 0;
  let today = "";
  let callsToday = 0;
  r.post("/call", express.json({ limit: "2kb" }), async (req, res) => {
    const c = cfg();
    const asked = (req.body as { to?: unknown } | undefined)?.to;
    // the only number this server will ever call
    if (asked !== undefined && phoneNumber(asked) !== c.allowedTo) throw new HttpError(403, "that number is not allowed");
    const now = d.realNow();
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== today) (today = day), (callsToday = 0);
    if (now - lastCall < CALL_GAP_MS) throw new HttpError(429, "a call was just started; wait a minute");
    if (callsToday >= CALLS_PER_DAY) throw new HttpError(429, "the day's calls are used up");
    lastCall = now;
    callsToday += 1;
    // exactly what we send, numbers in full; never the SID, the token or the whole request
    const p = callParams(c, c.allowedTo);
    console.log(`[phone] starting a call: To=${p.To} From=${p.From} Url=${p.Url}`);
    try {
      const call = await startCall(c, c.allowedTo, d.fetchImpl);
      res.status(201).json({ ok: true, sid: call.sid, status: call.status });
    } catch (err) {
      const message = err instanceof TwilioError ? err.message : "Twilio failed";
      console.error(`[phone] ${message}`);
      // shown under the "Call my phone" button
      throw new HttpError(502, message);
    }
  });

  // ---- Twilio's webhooks ----
  /** The farmer's number: the one called (outbound), or the caller (inbound). Only the allowed number is served. */
  const farmerOk = (req: Request) => {
    const outbound = field(req, "Direction").startsWith("outbound");
    return phoneNumber(outbound ? field(req, "To") : field(req, "From")) === cfg().allowedTo;
  };

  r.post("/voice", form, signed, (req, res) => {
    const sid = field(req, "CallSid");
    if (!sid) throw new HttpError(400, "CallSid is required");
    if (!farmerOk(req)) return xml(res, hangupTwiml([PHONE_TE.notAllowed]));
    const out = d.lines.begin(sid);
    xml(res, out.end ? hangupTwiml(out.lines) : gatherTwiml(out.lines, action(), PHONE_TE.goodbye));
  });

  r.post("/turn", form, signed, async (req, res) => {
    const sid = field(req, "CallSid");
    if (!sid) throw new HttpError(400, "CallSid is required");
    if (!farmerOk(req)) return xml(res, hangupTwiml([PHONE_TE.notAllowed]));
    const out = await d.lines.turn(sid, field(req, "SpeechResult"));
    xml(res, out.end ? hangupTwiml(out.lines) : gatherTwiml(out.lines, action(), PHONE_TE.goodbye));
  });

  // optional: point the number's (or the call's) status callback here, so a hang-up ends the conversation at once
  r.post("/status", form, signed, (req, res) => {
    const sid = field(req, "CallSid");
    if (sid && ["completed", "busy", "failed", "no-answer", "canceled"].includes(field(req, "CallStatus"))) d.lines.hangup(sid);
    res.status(204).end();
  });

  // ---- the technician's page ----
  r.get("/summary", (_req, res) => {
    res.type("html").set("cache-control", "no-store").send(summaryPage(d.lines));
  });

  return r;
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const istTime = (ms: number) =>
  new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });

export function summaryPage(lines: CallLines): string {
  const rows = lines.summaries();
  const body = rows.length
    ? rows
        .map(
          (c) => `<tr class="${c.urgent ? "urgent" : ""}">
  <td>${escHtml(istTime(c.startedAt))}${c.ended ? "" : " <small>(on the call)</small>"}</td>
  <td>${escHtml(c.pond ?? "not known")}</td>
  <td>${c.signs.length ? c.signs.map(escHtml).join("<br>") : "none told"}</td>
  <td>${c.readings.length ? c.readings.map(escHtml).join("<br>") : "none confirmed"}</td>
  <td>${escHtml(c.urgency)}${c.urgent ? `<br><strong class="first">Call back first</strong>` : ""}</td>
  <td>${c.saved ? "Saved" : "Not saved"}</td>
</tr>`,
        )
        .join("\n")
    : `<tr><td colspan="6">No calls yet.</td></tr>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>AquaRakshak phone calls</title>
<style>
body{font:15px/1.45 system-ui,sans-serif;margin:16px;color:#1d2a2a}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #d5dede;padding:8px;text-align:left;vertical-align:top}
th{background:#eef4f4}tr.urgent td{background:#fdecea}.first{color:#a3201b}p.note{color:#556;font-size:13px}
</style></head><body>
<h1>Phone calls</h1>
<p class="note">Facts as told by the farmer on the call; readings only after the farmer confirmed each read-back. Urgent calls are listed first. No diagnosis. Kept in memory: a server restart clears this list (saved records stay in the app).</p>
<table><thead><tr><th>Time (IST)</th><th>Pond</th><th>Signs</th><th>Readings</th><th>Urgency</th><th>Saved</th></tr></thead>
<tbody>
${body}
</tbody></table>
</body></html>`;
}
