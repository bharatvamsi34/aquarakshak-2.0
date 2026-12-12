// Long text is spoken one sentence at a time, in order (finale, item 4). Browsers cut a long utterance off partway
// (Chrome stops after about 15 seconds), and the server voice refuses text over MAX_TTS_CHARS, so a long summary was
// heard only in part. Every voice (Telugu and English; the device voice and the server voice) speaks these pieces.

import { MAX_TTS_CHARS } from "../../../shared/speech/limits.ts";

/** The longest piece spoken in one go: short enough for any browser voice, and for the server voice. */
export const MAX_PIECE = Math.min(160, MAX_TTS_CHARS);

/**
 * The text as pieces to speak, in order. Text up to MAX_PIECE is spoken whole, as before. Longer text is spoken
 * as its sentences: a sentence ends at . ? ! । or ; followed by a space ("2.8" is not split). A
 * sentence longer than MAX_PIECE is split at its commas, and a piece with no comma at word gaps; nothing is lost.
 */
export function sentences(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  if (t.length <= MAX_PIECE) return [t];
  const out: string[] = [];
  for (const s of t.split(/(?<=[.?!।;])\s+/)) {
    if (s.length <= MAX_PIECE) {
      out.push(s);
      continue;
    }
    out.push(...pack(s.split(/(?<=,)\s+/), " ").flatMap((p) => (p.length <= MAX_PIECE ? [p] : pack(p.split(" "), " "))));
  }
  return out.filter(Boolean);
}

/** Join the pieces back together, in order, into runs no longer than MAX_PIECE (a single longer piece stays whole). */
function pack(pieces: string[], sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const p of pieces) {
    if (cur && cur.length + sep.length + p.length > MAX_PIECE) {
      out.push(cur);
      cur = p;
    } else cur = cur ? cur + sep + p : p;
  }
  if (cur) out.push(cur);
  return out;
}
