import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Server } from "node:http";
import { FETCH_BLOCKED_PORTS, listenForTest } from "./test-visitor.ts";

/** A stand-in for app.listen that hands out the given ports in order, the way the OS might. */
function fakeApp(ports: number[]) {
  const closed: number[] = [];
  const app = {
    listen(_port: number, _host: string): Server {
      const port = ports.shift()!;
      const s = Object.assign(new EventEmitter(), {
        address: () => ({ port, address: "127.0.0.1", family: "IPv4" }),
        close: (cb?: () => void) => (closed.push(port), cb?.(), s),
      });
      queueMicrotask(() => s.emit("listening"));
      return s as unknown as Server;
    },
  };
  return { app, closed };
}

test("listenForTest skips a port that fetch blocks (the 'bad port' flake) and closes it", async () => {
  const { app, closed } = fakeApp([6000, 10080, 51234]);
  const { base } = await listenForTest(app);
  assert.equal(base, "http://127.0.0.1:51234");
  assert.deepEqual(closed, [6000, 10080]);
});

test("listenForTest gives up after a few blocked ports instead of looping", async () => {
  const { app } = fakeApp([6000, 6665, 6666]);
  await assert.rejects(listenForTest(app, 3), /no fetch-allowed port after 3 tries/);
});

test("the blocked list includes the ports Node's fetch refused in CI and on Windows", () => {
  for (const p of [1, 22, 25, 6000, 6665, 6669, 10080]) assert.ok(FETCH_BLOCKED_PORTS.has(p), String(p));
  for (const p of [3000, 8080, 51234]) assert.ok(!FETCH_BLOCKED_PORTS.has(p), String(p));
});

test("fetch really refuses a blocked port, so the list matters", async () => {
  await assert.rejects(fetch("http://127.0.0.1:6000/"), (e: Error) => /bad port/i.test(String((e as { cause?: unknown }).cause ?? e)));
});
