// Live testing, fix 4: with the mic set to English, a demo-data step's hand-written meaning is spoken; a medicine
// step's never is. In the farmer's view nothing changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { spokenEnglish } from "./englishSpeaker.ts";
import type { Line } from "../../../shared/speech/lines.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { Meaning } = await import("../screens/Conversation.tsx");

const step = (speak: boolean, en = "Step 1, in your words (see Telugu)."): Line => ({ id: "incident_step", te: "“రాత్రంతా ఏరేటర్లు నడపండి”", en, parts: [], meaning: { en: "Run the aerators all night", speak } });

test("fix 4: the English voice speaks a sample step's meaning in place of '(see Telugu)'", () => {
  assert.equal(spokenEnglish(step(true)), "Step 1, in your words: Run the aerators all night.");
  assert.equal(spokenEnglish(step(true, "Yesterday (10 Dec): the technician's advice, in your words (see Telugu).")), "Yesterday (10 Dec): the technician's advice, in your words: Run the aerators all night.");
});

test("fix 4: a medicine step's meaning is never spoken", () => {
  const med: Line = { ...step(false, "Step 3, a medicine step in your words (see Telugu). Confirm again with your technician."), meaning: { en: "Spray 2 litres of medicine per acre", speak: false } };
  assert.ok(!spokenEnglish(med).includes("Spray"));
  assert.ok(!spokenEnglish(med).includes("litres"));
});

test("fix 4: the meaning is shown with its label, as English (hidden outside Judge view)", () => {
  const html = renderToString(h(Meaning, { en: "Run the aerators all night" })).replace(/<!-- -->/g, "");
  assert.match(html, /^<span class="en meaning"><span class="meaning-label">English meaning, for judges:<\/span> Run the aerators all night<\/span>$/);
});
