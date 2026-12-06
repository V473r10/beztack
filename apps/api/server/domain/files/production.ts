import { db } from "@beztack/db";
import declaration from "@/file-kinds";
import { organizationAccess } from "../organization-access";
import { createFiles } from "./implementation";
import { createDatabaseFileRegistry } from "./internal/database-registry";

/** The API's Files, on the real File registry and this project's `file-kinds.ts`. */
export const files = createFiles({
  declaration,
  registry: createDatabaseFileRegistry(db),
  async isMember(userId, organizationId) {
    return (await organizationAccess.findMembership(userId, organizationId)) !== null;
  },
});
