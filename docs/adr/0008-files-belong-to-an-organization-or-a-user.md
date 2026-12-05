# Files belong to an organization or a user, and records reach them through Attachments

Every File has exactly one File owner, either an organization or a user, chosen by its File kind when it is uploaded. The same rule already decides who a Subscription belongs to. Records of a Derived project never hold storage keys. They reach a File through a Beztack-owned Attachment that names the record by type and ID. The Derived project registers each record type it attaches Files to, together with an access check, through a Sync seam. Beztack records every File in a File registry with its File owner, Uploader, File kind, Storage location and lifecycle state (pending, attached, trashed, purged). Storage keys sit under the File owner's prefix (`orgs/<id>/…` or `users/<id>/…`), and the upload gateway enforces that prefix. A bug in the registry or in an access check therefore cannot reach another File owner's bytes.

The File owner sets the outer boundary and the record decides everything inside it. Organizations get team-shared content that outlives the members who uploaded it, users get personal Files such as avatars, and Beztack never needs to know what a Derived project's records are.

## Considered Options

- **Organization only.** It matches Beztack's organization-scoped access, and content survives staff turnover. We rejected it because it has nowhere to put personal Files, and a user-mode Derived project would have to invent an organization for each user.
- **Uploader only.** It fits personal Files, and deleting an account deletes its Files. We rejected it because a team could not manage shared content: when the staff member who uploaded a menu's photos leaves, nobody else can replace or delete them. The Uploader is still recorded, for audit, but it grants nothing.
- **Record only.** Permissions would follow the record a File is attached to. We rejected it as the ownership rule because Beztack cannot know a Derived project's records, and a File uploaded before its record is saved would have no owner. It survives as the Attachment layer: the record's access check decides who may change its Attachments, inside the File owner's boundary.
- **Storage keys without a registry.** Ownership would be read from the key prefix alone. It is stateless, but it rules out Storage quotas (which need a total of stored bytes per File owner), cleanup of Orphaned Files, a trash, and deletions that keep any record of what happened.

## Consequences

- Beztack makes no permission decisions of its own about a record. Each registered record type supplies two checks: who may change its Attachments and who may read it. Whoever may change a record may remove its Attachments. Whoever may read it may read the Private Files attached to it. A Pending File can be read and trashed only by its Uploader, and also trashed by an Organization admin. An Organization admin restores the trashed Files an organization owns, and a user restores their own.
- Removing a File's last Attachment trashes the File, so a mistaken replacement can be undone until the retention period ends. A File never goes back to being pending.
- A File kind owned by an organization refuses an upload when there is no Active organization, with the same `organization_required` error billing uses, so the UI reuses its "create organization" flow.
- A Pending File is a File with no Attachment. One still pending after the grace period (24 hours by default) is an Orphaned File, and Beztack removes it.
- The Storage quota is a limit per tier in the Pricing catalog, applied to the File owner's Membership. Trashed Files count toward it until they are purged, so moving Files to the trash cannot get around it.
- Deleting an organization or a user account trashes the Files it owns, and they are purged when the retention period (30 days by default) ends.
