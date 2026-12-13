// Phone line prototype: the "Call my phone" button on the Info sheet shows only when the server has every phone
// setting (AppConfig.phoneLine), and it never carries a phone number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import type { AppConfig } from "../../../shared/types.ts";

register(new URL("../../test/tsx-loader.mjs", import.meta.url));
const { DemoSheet } = await import("./DemoControl.tsx");

const noop = () => {};
const sheet = (over: Partial<AppConfig>) =>
  renderToString(h(DemoSheet, {
    config: { speechProvider: "browser", sarvamKeySet: false, today: "2026-12-13", dayOffset: 0, recorder: false, ...over },
    sarvamDown: false, busy: false, onPrevDay: noop, onNextDay: noop, onResetDemo: noop, onClose: noop,
  }));

test("Info sheet: 'Call my phone' only when the phone line is set up on the server", () => {
  assert.doesNotMatch(sheet({}), /Call my phone/);
  assert.doesNotMatch(sheet({ phoneLine: false }), /Call my phone/);
  const on = sheet({ phoneLine: true });
  assert.match(on, /Call my phone/);
  assert.match(on, /href="\/phone\/summary"/);
  assert.doesNotMatch(on, /\+?\d{10}/, "no phone number in the page");
});
