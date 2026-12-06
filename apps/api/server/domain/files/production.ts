import { db } from "@beztack/db";
import declaration from "@/file-kinds";
import { getStorageQuota } from "@/server/utils/storage-quota";
import { organizationAccess } from "../organization-access";
import { createFiles } from "./implementation";
import { createDatabaseFileRegistry } from "./internal/database-registry";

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
});
