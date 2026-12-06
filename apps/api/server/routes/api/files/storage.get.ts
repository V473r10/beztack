import { createError, defineEventHandler, getQuery } from "h3";
import { z } from "zod";
import { files } from "@/server/domain/files";
import { organizationAccess } from "@/server/domain/organization-access";
import { requireAuth } from "@/server/utils/membership";
import { toOrganizationAccessActor } from "@/server/utils/organization-access";
import { organizationRequiredError } from "@/server/utils/organization-required";
import { getStorageQuota } from "@/server/utils/storage-quota";

const querySchema = z.object({ owner: z.enum(["user", "organization"]) });

/**
 * The current File owner's storage usage against its Storage quota:
 * `?owner=user` for the caller's personal Files, `?owner=organization` for
 * the Active organization's, which only its Billing manager (or an App
 * admin) may read. `quotaBytes` is `null` when the quota is unlimited.
 */
export default defineEventHandler(async (event) => {
  const auth = await requireAuth(event);

  const query = querySchema.safeParse(getQuery(event));
  if (!query.success) {
    throw createError({
      statusCode: 400,
      statusMessage: "owner must be user or organization",
    });
  }

  let owner: { type: "user" | "organization"; id: string };
  if (query.data.owner === "user") {
    owner = { type: "user", id: auth.user.id };
  } else {
    const organizationId = auth.session.activeOrganizationId;
    if (!organizationId) {
      throw organizationRequiredError();
    }
    if (
      !(await organizationAccess.canManageBilling(toOrganizationAccessActor(auth), organizationId))
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: "Only a Billing manager can see the organization's storage.",
      });
    }
    owner = { type: "organization", id: organizationId };
  }

  const [quota, usedBytes] = await Promise.all([
    getStorageQuota({ owner, actorUserId: auth.user.id }),
    files.storageUsed(owner),
  ]);

  return {
    owner,
    usedBytes,
    quotaBytes: quota.bytes,
    contributions: quota.contributions,
  };
});
