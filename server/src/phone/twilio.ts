// Twilio only carries the call: this file builds TwiML, checks Twilio's signature, and starts an outbound call.
// Everything the farmer says is understood by our own engine (call.ts). Nothing secret is ever logged.
//
// Checked against Twilio's docs (December 2026):
// - <Say> lists Telugu (te-IN) voices, all Google: te-IN-Standard-A..D, and te-IN-Chirp3-HD-* (public beta).
//   https://www.twilio.com/docs/voice/twiml/say/text-speech
// - <Gather>: input, language, speechTimeout ("auto"), action, method, actionOnEmptyResult (default false: with
//   nothing heard the call goes on to the next verb; true: the action URL is called anyway). Speech is posted as
//   SpeechResult. https://www.twilio.com/docs/voice/twiml/gather
// - X-Twilio-Signature: the full URL Twilio requested, then each POST parameter sorted by name, name and value
//   appended with no separator, HMAC-SHA1 keyed with the auth token, base64. https://www.twilio.com/docs/usage/security
// - Outbound call: POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Calls.json with To, From, Url,
//   Method. https://www.twilio.com/docs/voice/api/call-resource

import { createHmac, timingSafeEqual } from "node:crypto";

export interface PhoneConfig {
  accountSid: string;
  authToken: string;
  fromNumber: string;
  /** The public tunnel address Twilio reaches this server at, with no trailing slash. */
  publicUrl: string;
  /** The one number calls may go to (and the only caller an inbound call is taken from). */
  allowedTo: string;
}

/** The voice <Say> uses on the call. A Standard voice: Twilio labels the Chirp3-HD voices public beta. */
export const TELUGU_VOICE = "Google.te-IN-Standard-A";
export const TELUGU = "te-IN";

/** All five settings, or null: then every /phone route answers 503 and nothing else changes. */
export function phoneConfigFrom(env: NodeJS.ProcessEnv): PhoneConfig | null {
  const get = (k: string) => env[k]?.trim() || "";
  const c = {
    accountSid: get("TWILIO_ACCOUNT_SID"),
    authToken: get("TWILIO_AUTH_TOKEN"),
    fromNumber: get("TWILIO_FROM_NUMBER"),
    publicUrl: get("PHONE_PUBLIC_URL").replace(/\/+$/, ""),
    allowedTo: phoneNumber(get("PHONE_ALLOWED_TO")),
  };
  if (!c.accountSid || !c.authToken || !c.fromNumber || !c.publicUrl || !c.allowedTo) return null;
  if (!/^https?:\/\//i.test(c.publicUrl)) return null;
  return c;
}

/** A phone number with spaces, dashes, dots and brackets taken out ("+91 98765-43210" → "+919876543210"). */
export function phoneNumber(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/[\s\-().]/g, "") : "";
}

// ---------- signature ----------

/** Twilio's signature for a form POST to `url` with these parameters. */
export function twilioSignature(authToken: string, url: string, params: Record<string, unknown>): string {
  let data = url;
  for (const key of Object.keys(params).sort()) {
    const v = params[key];
    for (const one of Array.isArray(v) ? v : [v]) data += key + (one === undefined || one === null ? "" : String(one));
  }
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
}

export function validSignature(authToken: string, url: string, params: Record<string, unknown>, header: unknown): boolean {
  if (typeof header !== "string" || !header) return false;
  const want = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ---------- TwiML ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export const say = (text: string) => `<Say voice="${TELUGU_VOICE}" language="${TELUGU}">${esc(text)}</Say>`;

/** Speak, then listen for Telugu speech. The lines are said before the Gather, so a read-back is always heard in full. */
export function gatherTwiml(lines: string[], action: string, goodbye: string): string {
  return twiml(
    lines.map(say).join("") +
      `<Gather input="speech" language="${TELUGU}" speechTimeout="auto" action="${esc(action)}" method="POST" actionOnEmptyResult="true"></Gather>` +
      // reached only if Twilio does not call the action URL: end the call cleanly
      say(goodbye) +
      "<Hangup/>",
  );
}

export function hangupTwiml(lines: string[]): string {
  return twiml(lines.map(say).join("") + "<Hangup/>");
}

const twiml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;

// ---------- outbound call ----------

export class TwilioError extends Error {}

/** Start a call to `to`; Twilio then fetches TwiML from PHONE_PUBLIC_URL/phone/voice. */
export async function startCall(c: PhoneConfig, to: string, fetchImpl: typeof fetch = fetch): Promise<{ sid: string; status: string }> {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.accountSid)}/Calls.json`;
  const body = new URLSearchParams({ To: to, From: c.fromNumber, Url: `${c.publicUrl}/phone/voice`, Method: "POST" });
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        authorization: "Basic " + Buffer.from(`${c.accountSid}:${c.authToken}`).toString("base64"),
        "content-type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new TwilioError("Twilio could not be reached");
  }
  // the status only: Twilio's error body is never passed on or logged
  if (!res.ok) throw new TwilioError(`Twilio refused the call (${res.status})`);
  const json = (await res.json().catch(() => ({}))) as { sid?: unknown; status?: unknown };
  return { sid: typeof json.sid === "string" ? json.sid : "", status: typeof json.status === "string" ? json.status : "" };
}
