import { describe, expect, it } from "vitest";
import type { OverageNotice } from "../contract";
import { overageNoticeEmail } from "./overage-email";

const DAY_MS = 24 * 60 * 60 * 1000;
const STARTED = new Date("2026-12-06T15:00:00.000Z");
const GB = 1024 ** 3;

function notice(kind: OverageNotice["kind"], graceDays = 30): OverageNotice {
  return {
    kind,
    overage: {
      owner: { type: "organization", id: "org_1" },
      startedAt: STARTED,
      readOnlyAt: new Date(STARTED.getTime() + graceDays * DAY_MS),
      trashAt: new Date(STARTED.getTime() + 180 * DAY_MS),
      consumesAllowance: true,
      phase: graceDays > 0 ? "grace" : "read_only",
    },
    usedBytes: 12 * GB,
    quotaBytes: 10 * GB,
  };
}

const APP_URL = "https://app.example.com";

describe("an overage notice email", () => {
  it("at the start says how far over the owner is and when Files become read-only", () => {
    const email = overageNoticeEmail(notice("started"), { ownerName: "Acme", appUrl: APP_URL });

    expect(email.subject).toBe("Acme superó su límite de almacenamiento");
    expect(email.html).toContain("12 GB de 10 GB");
    expect(email.html).toContain("5 de enero de 2027");
    expect(email.html).toContain("Liberá espacio");
    expect(email.html).toContain(APP_URL);
  });

  it("at the start says so when there is no grace period left this year", () => {
    const email = overageNoticeEmail(notice("started", 0), { ownerName: "Acme", appUrl: APP_URL });

    expect(email.html).toContain("ya son de solo lectura");
  });

  it("before trashing names the day and that the newest Files go to the trash", () => {
    const email = overageNoticeEmail(notice("trash_in_7_days"), {
      ownerName: "Acme",
      appUrl: APP_URL,
    });

    expect(email.subject).toBe("En 7 días vamos a mover archivos de Acme a la papelera");
    expect(email.html).toContain("4 de junio de 2027");
    expect(email.html).toContain("más nuevos");
  });

  it("escapes the owner's name", () => {
    const email = overageNoticeEmail(notice("grace_ending"), {
      ownerName: "<b>Acme</b>",
      appUrl: APP_URL,
    });

    expect(email.html).not.toContain("<b>Acme</b>");
    expect(email.subject).toBe(
      "Los archivos de <b>Acme</b> pasan a solo lectura el 5 de enero de 2027",
    );
  });
});
