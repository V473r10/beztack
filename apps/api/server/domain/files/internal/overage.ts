/**
 * Storage overage (ADR 0010): starting and ending overages against the
 * Storage quota, the grace allowance, notices, read-only, and day 180. The
 * Files module builds it once and hands its methods out through the contract.
 */
import {
  type ContributionChange,
  type FileOwner,
  type Files,
  FilesError,
  type OverageCause,
  type OverageNotice,
  type OverageNoticeKind,
  type OverageStep,
  type QuotaChangePreview,
  type StorageOverage,
} from "../contract";
import {
  fileOwnerOf,
  type FileRegistry,
  type LockedOwner,
  type OverageRecord,
  ownerKey,
} from "./registry";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A tier's grace period when the Pricing catalog sets none. */
export const DEFAULT_GRACE_DAYS = 30;

/** The grace days a File owner may use up per rolling 12 months (ADR 0010). */
export const GRACE_ALLOWANCE_DAYS = 30;

const ALLOWANCE_WINDOW_MS = 365 * DAY_MS;

/** How long after an overage starts Beztack trashes the newest Files. */
export const TRASH_AFTER_DAYS = 180;

/** How long before the grace period ends its notice goes out. */
export const GRACE_ENDING_NOTICE_DAYS = 3;

/** The notices before day 180, most urgent last. */
const TRASH_NOTICES: ReadonlyArray<{ kind: OverageNoticeKind; days: number }> = [
  { kind: "trash_in_30_days", days: 30 },
  { kind: "trash_in_7_days", days: 7 },
  { kind: "trash_in_1_day", days: 1 },
];

/**
 * How long before trashing the 1-day notice must have gone out: a daily job
 * that missed days sends it first and trashes on a later run.
 */
export const LAST_NOTICE_LEAD_MS = 12 * 60 * 60 * 1000;

export type OverageDependencies = {
  registry: FileRegistry;
  /** The File owner's Storage quota in bytes, `null` when unlimited. */
  storageQuota: (input: { owner: FileOwner; actorUserId: string | null }) => Promise<number | null>;
  /** The quota before and after a change in contributions. */
  storageQuotaChange: (input: {
    owner: FileOwner;
    change: ContributionChange;
  }) => Promise<{ before: number | null; after: number | null }>;
  graceDays: (owner: FileOwner) => Promise<number>;
  notifyOwner: (notice: OverageNotice) => Promise<void>;
  now: () => Date;
  newId: () => string;
};

/** The Files methods about overages, and what the rest of the module needs of them. */
export type Overages = {
  methods: Pick<
    Files,
    | "recalculateOverage"
    | "recalculateAllOverages"
    | "storageOverage"
    | "previewQuotaChange"
    | "stepOverages"
  >;
  /** Recalculate against the quota, then send the notices that made due. */
  recalculateAndNotify(
    owner: FileOwner,
    quota: number | null,
    cause: OverageCause,
  ): Promise<{ overage: OverageRecord | null; ended: boolean; notices: number }>;
  /** Under the owner's lock: start, keep or end its overage. */
  recalculate(
    owner: FileOwner,
    quota: number | null,
    cause: OverageCause,
  ): Promise<{ overage: OverageRecord | null; ended: boolean }>;
  /** Refuse a change to the owner's Files while its overage makes them read-only. */
  requireWritable(owner: FileOwner): Promise<void>;
};

export function createOverages({
  registry,
  storageQuota,
  storageQuotaChange,
  graceDays,
  notifyOwner,
  now,
  newId,
}: OverageDependencies): Overages {
  function toOverage(record: OverageRecord): StorageOverage {
    return {
      owner: fileOwnerOf(record),
      startedAt: record.startedAt,
      readOnlyAt: record.readOnlyAt,
      trashAt: record.trashAt,
      consumesAllowance: record.consumesAllowance,
      phase: now() >= record.readOnlyAt ? "read_only" : "grace",
    };
  }

  /**
   * The grace left in the owner's allowance: 30 days per rolling 12 months,
   * less the grace each earlier overage that drew from it actually used.
   */
  async function graceLeftMs(locked: LockedOwner, at: Date): Promise<number> {
    const windowStart = new Date(at.getTime() - ALLOWANCE_WINDOW_MS);
    let used = 0;
    for (const past of await locked.overagesWithGraceAfter(windowStart)) {
      if (!past.consumesAllowance) {
        continue;
      }
      const from = Math.max(past.startedAt.getTime(), windowStart.getTime());
      const to = Math.min((past.endedAt ?? at).getTime(), past.readOnlyAt.getTime());
      used += Math.max(0, to - from);
    }
    return Math.max(0, GRACE_ALLOWANCE_DAYS * DAY_MS - used);
  }

  type Recalculation = { overage: OverageRecord | null; ended: boolean };

  /** Under the owner's lock: start, keep or end its overage. */
  async function recalculate(
    owner: FileOwner,
    quota: number | null,
    cause: OverageCause,
  ): Promise<Recalculation> {
    // Read before the lock: a tier's grace days come from outside the registry.
    const tierGraceMs = Math.max(0, await graceDays(owner)) * DAY_MS;
    return await registry.withLockedOwner(ownerKey(owner), async (locked) => {
      const active = await locked.activeOverage();
      const over = quota !== null && (await locked.countedBytes()) > quota;
      const at = now();
      if (!over) {
        if (active) {
          await locked.updateOverage(active.id, { endedAt: at });
        }
        return { overage: null, ended: active !== null };
      }
      if (active) {
        return { overage: active, ended: false };
      }
      // A catalog edit is Beztack's doing: its grace does not use the allowance.
      const consumesAllowance = cause !== "catalog_edit";
      const graceMs = consumesAllowance
        ? Math.min(tierGraceMs, await graceLeftMs(locked, at))
        : tierGraceMs;
      const overage: OverageRecord = {
        id: newId(),
        ownerType: owner.type,
        ownerId: owner.id,
        startedAt: at,
        readOnlyAt: new Date(at.getTime() + graceMs),
        trashAt: new Date(at.getTime() + TRASH_AFTER_DAYS * DAY_MS),
        consumesAllowance,
        endedAt: null,
        notices: {},
      };
      await locked.addOverage(overage);
      return { overage, ended: false };
    });
  }

  /** The notices due at `at` not yet claimed, and the overtaken ones to claim unsent. */
  function dueNotices(overage: OverageRecord, at: Date) {
    const send: OverageNoticeKind[] = [];
    const skip: OverageNoticeKind[] = [];
    const time = at.getTime();
    if (!overage.notices.started) {
      send.push("started");
    }
    const graceEndsAt = overage.readOnlyAt.getTime();
    const noticeLead = GRACE_ENDING_NOTICE_DAYS * DAY_MS;
    // A grace period this short is announced by the start notice alone.
    if (
      !overage.notices.grace_ending &&
      graceEndsAt - overage.startedAt.getTime() > noticeLead &&
      time >= graceEndsAt - noticeLead &&
      time < graceEndsAt
    ) {
      send.push("grace_ending");
    }
    const due = TRASH_NOTICES.filter(
      ({ kind, days }) =>
        !overage.notices[kind] && time >= overage.trashAt.getTime() - days * DAY_MS,
    );
    const latest = due.at(-1);
    if (latest) {
      // A job that missed days sends only the most urgent one.
      send.push(latest.kind);
      skip.push(...due.slice(0, -1).map(({ kind }) => kind));
    }
    return { send, skip };
  }

  /**
   * Send the overage's due notices, each once: claimed under the owner's
   * lock first, and released again if sending fails, so a later step retries.
   */
  async function deliverNotices(owner: FileOwner, quota: number): Promise<number> {
    const claimed = await registry.withLockedOwner(ownerKey(owner), async (locked) => {
      const overage = await locked.activeOverage();
      if (!overage) {
        return null;
      }
      const at = now();
      const { send, skip } = dueNotices(overage, at);
      if (send.length === 0 && skip.length === 0) {
        return null;
      }
      const notices = { ...overage.notices };
      for (const kind of [...skip, ...send]) {
        notices[kind] = at;
      }
      await locked.updateOverage(overage.id, { notices });
      return { overage: { ...overage, notices }, send, usedBytes: await locked.countedBytes() };
    });
    if (!claimed) {
      return 0;
    }
    let sent = 0;
    for (const kind of claimed.send) {
      try {
        await notifyOwner({
          kind,
          overage: toOverage(claimed.overage),
          usedBytes: claimed.usedBytes,
          quotaBytes: quota,
        });
        sent += 1;
      } catch (error) {
        await registry.withLockedOwner(ownerKey(owner), async (locked) => {
          const overage = await locked.activeOverage();
          if (overage) {
            const notices = { ...overage.notices };
            delete notices[kind];
            await locked.updateOverage(overage.id, { notices });
          }
        });
        throw error;
      }
    }
    return sent;
  }

  /** Recalculate against the quota, then send the notices that made due. */
  async function recalculateAndNotify(
    owner: FileOwner,
    quota: number | null,
    cause: OverageCause,
  ): Promise<Recalculation & { notices: number }> {
    const result = await recalculate(owner, quota, cause);
    const notices = result.overage && quota !== null ? await deliverNotices(owner, quota) : 0;
    return { ...result, notices };
  }

  /** The owner's quota when no signed-in user asks: a job or a billing event. */
  async function ownerQuota(owner: FileOwner): Promise<number | null> {
    return await storageQuota({ owner, actorUserId: null });
  }

  /** Refuse a change to the owner's Files while its overage makes them read-only. */
  async function requireWritable(owner: FileOwner): Promise<void> {
    const overage = await registry.findActiveOverage(ownerKey(owner));
    if (overage && now() >= overage.readOnlyAt) {
      throw new FilesError(
        "storage_read_only",
        "These files are read-only because storage is over its quota. Purge files from the trash or upgrade to change them again.",
      );
    }
  }

  /**
   * Day 180: trash the owner's newest Files until it is back under its
   * quota. They stop counting and keep their Attachments, so restoring one
   * puts it back where it was.
   */
  async function trashNewest(owner: FileOwner, quota: number): Promise<number> {
    return await registry.withLockedOwner(ownerKey(owner), async (locked) => {
      let usedBytes = await locked.countedBytes();
      let trashed = 0;
      const at = now();
      for (const candidate of await locked.countedFilesNewestFirst()) {
        if (usedBytes <= quota) {
          break;
        }
        const file = await locked.lockFile(candidate.id);
        if (!file || file.trashedBy === "beztack") {
          continue;
        }
        // An owner-trashed File keeps its time, so restoring it still finds
        // the Attachments removed then.
        await locked.updateFile(file.id, {
          state: "trashed",
          trashedAt: file.state === "trashed" ? file.trashedAt : at,
          trashedBy: "beztack",
        });
        usedBytes -= file.size;
        trashed += 1;
      }
      return trashed;
    });
  }

  const methods: Overages["methods"] = {
    async recalculateOverage({ owner, cause = "entitlements" }) {
      // Billing events reach every owner: one storing nothing needs no quota.
      if (
        !(await registry.findActiveOverage(ownerKey(owner))) &&
        (await registry.sumStoredBytes(ownerKey(owner))) === 0
      ) {
        return null;
      }
      const { overage } = await recalculateAndNotify(owner, await ownerQuota(owner), cause);
      return overage ? toOverage(overage) : null;
    },

    async recalculateAllOverages({ cause }) {
      const result = { started: 0, ended: 0 };
      for (const key of await registry.findOwners()) {
        const owner = fileOwnerOf(key);
        const before = await registry.findActiveOverage(key);
        const after = await recalculateAndNotify(owner, await ownerQuota(owner), cause);
        result.started += !before && after.overage ? 1 : 0;
        result.ended += after.ended ? 1 : 0;
      }
      return result;
    },

    async storageOverage(owner) {
      const overage = await registry.findActiveOverage(ownerKey(owner));
      return overage ? toOverage(overage) : null;
    },

    async previewQuotaChange({ change }) {
      const owners =
        change.owners?.map(ownerKey) ??
        (await registry.findOwners()).map(({ ownerType, ownerId }) => ({ ownerType, ownerId }));
      const preview: QuotaChangePreview = { owners: [], excessBytes: 0 };
      for (const key of owners) {
        const usedBytes = await registry.sumStoredBytes(key);
        if (usedBytes === 0) {
          continue;
        }
        const owner = fileOwnerOf(key);
        const { before, after } = await storageQuotaChange({ owner, change });
        const excessBefore = before === null ? 0 : Math.max(0, usedBytes - before);
        if (after === null || usedBytes - after <= excessBefore) {
          continue;
        }
        const excessBytes = usedBytes - after;
        preview.owners.push({ owner, usedBytes, quotaBytes: after, excessBytes });
        preview.excessBytes += excessBytes;
      }
      return preview;
    },

    async stepOverages() {
      const step: OverageStep = { started: 0, ended: 0, notices: 0, trashedFiles: 0 };
      const failures: unknown[] = [];
      // Every owner storing Files, not only those in an overage: a Membership
      // that lapses on its date sends no billing event, and only this step
      // notices that its quota dropped.
      for (const key of await registry.findOwners()) {
        const owner = fileOwnerOf(key);
        // One owner failing never holds up the others.
        try {
          const quota = await ownerQuota(owner);
          const before = await registry.findActiveOverage(key);
          const result = await recalculateAndNotify(owner, quota, "entitlements");
          step.started += !before && result.overage ? 1 : 0;
          step.ended += result.ended ? 1 : 0;
          step.notices += result.notices;
          const overage = result.overage;
          const lastNotice = overage?.notices.trash_in_1_day;
          if (
            !(overage && quota !== null && lastNotice) ||
            now() < overage.trashAt ||
            now().getTime() - lastNotice.getTime() < LAST_NOTICE_LEAD_MS
          ) {
            continue;
          }
          step.trashedFiles += await trashNewest(owner, quota);
          const after = await recalculate(owner, quota, "entitlements");
          step.ended += after.ended ? 1 : 0;
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length > 0) {
        throw new AggregateError(failures, `Files: ${failures.length} overage step(s) failed`);
      }
      return step;
    },
  };

  return { methods, recalculate, recalculateAndNotify, requireWritable };
}
