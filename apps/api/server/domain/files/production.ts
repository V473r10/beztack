import { hasOrganizationRoleAtLeast } from "@beztack/auth";
import { send } from "@beztack/email";
import { db, member, organization, user } from "@beztack/db";
import { eq } from "drizzle-orm";
import declaration from "@/file-kinds";
import { env } from "@/env";
import { getStorageQuota, getStorageQuotaChange } from "@/server/utils/storage-quota";
import { getAppAdminEmails, organizationAccess } from "../organization-access";
import type { FileOwner, OperatorNotice, OverageNotice } from "./contract";
import { createFiles } from "./implementation";
import { createDatabaseFileRegistry } from "./internal/database-registry";
import { overageNoticeEmail } from "./internal/overage-email";

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Beztack's operators are the App admins on `APP_ADMIN_EMAILS`. */
async function emailOperators(notice: OperatorNotice): Promise<void> {
  const operators = getAppAdminEmails();
  if (operators.length === 0) {
    throw new Error(`Files: no APP_ADMIN_EMAILS to notify: ${notice.subject}`);
  }
  const result = await send({
    to: operators,
    subject: notice.subject,
    html: `<pre style="font-family: monospace">${escapeHtml(notice.text)}</pre>`,
  });
  if (!result.success) {
    throw new Error(`Files: could not email the operator: ${result.error}`);
  }
}

/** An organization's Billing managers, with their emails. */
async function billingManagers(organizationId: string) {
  const members = await db
    .select({ userId: member.userId, email: user.email })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, organizationId));
  const managers: typeof members = [];
  for (const candidate of members) {
    if (await organizationAccess.isBillingManager({ userId: candidate.userId, organizationId })) {
      managers.push(candidate);
    }
  }
  return managers;
}

/**
 * Who stands for a File owner when no signed-in user asks (a job or a
 * billing event): a user owner itself, an organization's first Billing
 * manager. Resolving an organization's Membership may search the Payment
 * provider by this user's email.
 */
async function quotaActor(owner: FileOwner): Promise<string> {
  if (owner.type === "user") {
    return owner.id;
  }
  return (await billingManagers(owner.id))[0]?.userId ?? "";
}

/** Email an overage notice to the user, or to an organization's Billing managers. */
async function emailOwner(notice: OverageNotice): Promise<void> {
  const { owner } = notice.overage;
  let ownerName: string;
  let recipients: string[];
  if (owner.type === "user") {
    const [row] = await db
      .select({ name: user.name, email: user.email })
      .from(user)
      .where(eq(user.id, owner.id));
    ownerName = row?.name || "Tu cuenta";
    recipients = row ? [row.email] : [];
  } else {
    const [row] = await db
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, owner.id));
    ownerName = row?.name || "Tu organización";
    recipients = (await billingManagers(owner.id)).map((manager) => manager.email);
  }
  if (recipients.length === 0) {
    throw new Error(`Files: nobody to notify about the overage of ${owner.type} ${owner.id}`);
  }
  const email = overageNoticeEmail(notice, { ownerName, appUrl: env.APP_URL });
  const result = await send({ to: recipients, subject: email.subject, html: email.html });
  if (!result.success) {
    throw new Error(`Files: could not email the overage notice: ${result.error}`);
  }
}

/** The API's Files, on the real File registry and this project's `file-kinds.ts`. */
export const files = createFiles({
  declaration,
  registry: createDatabaseFileRegistry(db),
  async storageQuota({ owner, actorUserId }) {
    return (await getStorageQuota({ owner, actorUserId: actorUserId ?? (await quotaActor(owner)) }))
      .bytes;
  },
  async storageQuotaChange({ owner, change }) {
    const { before, after } = await getStorageQuotaChange(
      { owner, actorUserId: await quotaActor(owner) },
      change,
    );
    return { before: before.bytes, after: after.bytes };
  },
  async graceDays(owner) {
    return (await getStorageQuota({ owner, actorUserId: await quotaActor(owner) })).graceDays;
  },
  notifyOwner: emailOwner,
  // No Storage allowance source exists yet: seat tiers come with seat billing.
  async isMember(userId, organizationId) {
    return (await organizationAccess.findMembership(userId, organizationId)) !== null;
  },
  async isOrganizationAdmin(userId, organizationId) {
    const membership = await organizationAccess.findMembership(userId, organizationId);
    return membership !== null && hasOrganizationRoleAtLeast(membership.role, "admin");
  },
  storageAlarmBytes: env.FILES_STORAGE_ALARM_BYTES,
  notifyOperator: emailOperators,
});
