import { hasOrganizationRoleAtLeast } from "@beztack/auth";
import { send } from "@beztack/email";
import { db } from "@beztack/db";
import declaration from "@/file-kinds";
import { env } from "@/env";
import { getStorageQuota } from "@/server/utils/storage-quota";
import { getAppAdminEmails, organizationAccess } from "../organization-access";
import type { OperatorNotice } from "./contract";
import { createFiles } from "./implementation";
import { createDatabaseFileRegistry } from "./internal/database-registry";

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

/** The API's Files, on the real File registry and this project's `file-kinds.ts`. */
export const files = createFiles({
  declaration,
  registry: createDatabaseFileRegistry(db),
  async storageQuota({ owner, actorUserId }) {
    return (await getStorageQuota({ owner, actorUserId })).bytes;
  },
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
