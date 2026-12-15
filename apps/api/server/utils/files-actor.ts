import type { FilesActor } from "@/server/domain/files";

/** The signed-in caller as Files sees them: their user and Active organization. */
export function toFilesActor(auth: {
  user: { id: string };
  session: { activeOrganizationId?: string | null };
}): FilesActor {
  return { userId: auth.user.id, activeOrganizationId: auth.session.activeOrganizationId ?? null };
}
