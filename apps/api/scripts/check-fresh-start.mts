/**
 * Checks that a fresh project starts: `pnpm dev` with the values of
 * `.env.example` and only what the README asks to set, on a migrated database.
 *
 *   DATABASE_URL=postgresql://... pnpm exec tsx scripts/check-fresh-start.mts
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

const START_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_MS = 500;

const apiDirectory = resolve(import.meta.dirname, "..");

type Answer = { status: number; body: string };

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer().once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => done(typeof address === "object" && address ? address.port : 0));
    });
  });
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("Set DATABASE_URL to a migrated throwaway database");
}

const port = await freePort();
const origin = `http://localhost:${port}`;
const example = parseEnv(await readFile(resolve(apiDirectory, ".env.example"), "utf8"));

let log = "";
// These win over a local .env, whose credentials this check must not use.
const api = spawn("pnpm", ["dev", "--port", String(port)], {
  cwd: apiDirectory,
  detached: true,
  env: {
    ...process.env,
    ...example,
    DATABASE_URL: databaseUrl,
    DEFAULT_CURRENCY: "USD",
    DEFAULT_LOCALE: "en-US",
  },
});
api.stdout.on("data", (chunk) => (log += chunk));
api.stderr.on("data", (chunk) => (log += chunk));

async function request(path: string, init?: RequestInit): Promise<Answer> {
  const response = await fetch(`${origin}${path}`, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { status: response.status, body: JSON.stringify(await response.json()) };
}

/** Until the API answers anything but Nitro's 503 while it builds. */
async function waitForApi(): Promise<Answer> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  let last = "no answer";
  while (Date.now() < deadline && api.exitCode === null) {
    try {
      const answer = await request("/api/health");
      if (answer.status !== 503) {
        return answer;
      }
      last = answer.body;
    } catch (error) {
      last = String(error);
    }
    await new Promise((done) => setTimeout(done, RETRY_MS));
  }
  throw new Error(`The API did not start: ${last}`);
}

function expectAnswer(what: string, answer: Answer, status: number, text: string): void {
  if (answer.status !== status || !answer.body.includes(text)) {
    throw new Error(
      `${what}: expected ${status} with "${text}", got ${answer.status} ${answer.body}`,
    );
  }
  console.log(`ok - ${what}`);
}

try {
  expectAnswer("the API answers", await waitForApi(), 200, '"database":"up"');
  expectAnswer(
    "plans come from the catalog without a Payment provider",
    await request("/api/subscriptions/products"),
    200,
    '"source":"catalog"',
  );
  expectAnswer(
    "a payment webhook is refused, naming what is missing",
    await request("/api/subscriptions/webhooks", { method: "POST", body: "{}" }),
    503,
    "POLAR_ACCESS_TOKEN",
  );
  expectAnswer(
    "a magic link is refused, naming what is missing",
    await request("/api/auth/sign-in/magic-link", {
      method: "POST",
      headers: { "content-type": "application/json", origin: example.APP_URL ?? "" },
      body: JSON.stringify({ email: "visitor@example.test" }),
    }),
    503,
    "RESEND_API_KEY",
  );
} catch (error) {
  console.error(log);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (api.pid && api.exitCode === null) {
    process.kill(-api.pid, "SIGTERM");
  }
}
