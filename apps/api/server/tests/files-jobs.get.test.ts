import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { H3Event } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s".repeat(32);

const mocks = vi.hoisted(() => ({
  checkStorageAlarm: vi.fn(),
  purgeExpiredTrash: vi.fn(),
  reconcile: vi.fn(),
  removeOrphanedFiles: vi.fn(),
  stepOverages: vi.fn(),
  sweepStaging: vi.fn(),
}));

vi.mock("@/server/domain/files", () => ({ files: mocks }));

type Handler = (event: H3Event) => Promise<unknown>;

const JOBS = [
  { route: "sweep", secret: "FILES_SWEEP_CRON_SECRET", job: mocks.sweepStaging },
  { route: "reconcile", secret: "FILES_RECONCILE_CRON_SECRET", job: mocks.reconcile },
  { route: "cleanup", secret: "FILES_CLEANUP_CRON_SECRET", job: mocks.purgeExpiredTrash },
  { route: "overages", secret: "FILES_OVERAGES_CRON_SECRET", job: mocks.stepOverages },
] as const;

async function handler(route: string) {
  return (await import(`../routes/api/files/jobs/${route}.get.ts`)).default as Handler;
}

/** A request as Vercel Cron sends it: GET, the secret as a bearer token. */
function cronEvent(secret?: string): H3Event {
  const req = new IncomingMessage(new Socket());
  req.method = "GET";
  req.headers = secret ? { authorization: `Bearer ${secret}` } : {};
  return new H3Event(req, new ServerResponse(req));
}

async function statusOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return (error as { statusCode?: number }).statusCode;
  }
  throw new Error("expected a refusal");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sweepStaging.mockResolvedValue({ deletedObjects: 1, removedUploads: 2 });
  mocks.checkStorageAlarm.mockResolvedValue({
    totalBytes: 10,
    thresholdBytes: null,
    notified: false,
  });
  mocks.reconcile.mockResolvedValue({ deletedObjects: [], missingFiles: [] });
  mocks.purgeExpiredTrash.mockResolvedValue({ purgedFiles: 3 });
  mocks.removeOrphanedFiles.mockResolvedValue({ removedFiles: 4 });
  mocks.stepOverages.mockResolvedValue({ started: 0, ended: 1, notices: 2, trashedFiles: 3 });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(JOBS)("the Files $route job", ({ route, secret, job }) => {
  it("refuses a call without the cron credential, and runs nothing", async () => {
    vi.stubEnv(secret, SECRET);
    const run = await handler(route);

    expect(await statusOf(run(cronEvent()))).toBe(401);
    expect(await statusOf(run(cronEvent("x".repeat(32))))).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  it("is disabled while its secret is unset", async () => {
    vi.stubEnv(secret, "");
    const run = await handler(route);

    expect(await statusOf(run(cronEvent(SECRET)))).toBe(503);
    expect(job).not.toHaveBeenCalled();
  });

  it("runs with the cron credential", async () => {
    vi.stubEnv(secret, SECRET);
    const run = await handler(route);

    await run(cronEvent(SECRET));

    expect(job).toHaveBeenCalledOnce();
  });
});

describe("the hourly sweep", () => {
  it("also checks the storage alarm, and answers what both did", async () => {
    vi.stubEnv("FILES_SWEEP_CRON_SECRET", SECRET);
    const run = await handler("sweep");

    expect(await run(cronEvent(SECRET))).toEqual({
      sweep: { deletedObjects: 1, removedUploads: 2 },
      storageAlarm: { totalBytes: 10, thresholdBytes: null, notified: false },
    });
  });
});

describe("the daily cleanup", () => {
  it("purges expired trash and removes Orphaned Files, and answers what both did", async () => {
    vi.stubEnv("FILES_CLEANUP_CRON_SECRET", SECRET);
    const run = await handler("cleanup");

    expect(await run(cronEvent(SECRET))).toEqual({
      trash: { purgedFiles: 3 },
      orphans: { removedFiles: 4 },
    });
    expect(mocks.removeOrphanedFiles).toHaveBeenCalledOnce();
  });
});

describe("the daily overage step", () => {
  it("answers what it did", async () => {
    vi.stubEnv("FILES_OVERAGES_CRON_SECRET", SECRET);
    const run = await handler("overages");

    expect(await run(cronEvent(SECRET))).toEqual({
      started: 0,
      ended: 1,
      notices: 2,
      trashedFiles: 3,
    });
  });
});
