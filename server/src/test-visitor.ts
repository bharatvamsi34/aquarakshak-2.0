// Test helper: API requests as one anonymous demo visitor (the browser sends this header on every call).
export const TEST_VISITOR = "0123456789abcdef0123456789abcdef";

export function vfetch(url: string, init: RequestInit = {}, visitor = TEST_VISITOR): Promise<Response> {
  return fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), "x-visitor-id": visitor } });
}

// Ports the fetch standard blocks ("bad ports"). Node's fetch refuses them with "fetch failed: bad port",
// and the OS sometimes hands one out for listen(0) (Windows' dynamic range can start low), which made
// server tests fail at random. https://fetch.spec.whatwg.org/#port-blocking
export const FETCH_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110,
  111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061,
  6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

type Listener = { listen(port: number, host: string): import("node:http").Server };

/** Start a test server on a free local port that fetch will accept; returns the server and its base URL. */
export async function listenForTest(app: Listener, tries = 20): Promise<{ server: import("node:http").Server; base: string }> {
  for (let i = 0; i < tries; i++) {
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", () => resolve());
      server.once("error", reject);
    });
    const { port } = server.address() as import("node:net").AddressInfo;
    if (!FETCH_BLOCKED_PORTS.has(port)) return { server, base: `http://127.0.0.1:${port}` };
    await new Promise((r) => server.close(r));
  }
  throw new Error(`no fetch-allowed port after ${tries} tries`);
}
