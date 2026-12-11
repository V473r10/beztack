import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
  // Subscription cache (denormalized, updated by webhooks)
  subscriptionTier: text("subscription_tier"),
  subscriptionStatus: text("subscription_status"),
  subscriptionId: text("subscription_id"),
  subscriptionValidUntil: timestamp("subscription_valid_until", { withTimezone: true }),
  /** `monthly | yearly`; the Billing cadence of the cached Membership. */
  subscriptionBillingCadence: text("subscription_billing_cadence"),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  impersonatedBy: text("impersonated_by"),
  activeOrganizationId: text("active_organization_id"),
  activeTeamId: text("active_team_id"),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const twoFactor = pgTable("two_factor", {
  id: text("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  verified: boolean("verified").default(true),
  failedVerificationCount: integer("failed_verification_count").default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

export const team = pgTable("team", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  memberCount: integer("member_count").default(0).notNull(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const teamMember = pgTable("team_member", {
  id: text("id").primaryKey(),
  teamId: text("team_id")
    .notNull()
    .references(() => team.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  membershipKey: text("membership_key").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }),
});

export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").unique(),
  logo: text("logo"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  metadata: text("metadata"),
  // Subscription cache (denormalized, updated by webhooks)
  subscriptionTier: text("subscription_tier"),
  subscriptionStatus: text("subscription_status"),
  subscriptionId: text("subscription_id"),
  subscriptionValidUntil: timestamp("subscription_valid_until", { withTimezone: true }),
  /** `monthly | yearly`; the Billing cadence of the cached Membership. */
  subscriptionBillingCadence: text("subscription_billing_cadence"),
  paymentCustomerId: text("payment_customer_id"),
  usageMetrics: text("usage_metrics"),
  // Role required to manage billing (default: "owner")
  billingManagedByRole: text("billing_managed_by_role").default("owner"),
});

export const member = pgTable("member", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  role: text("role").default("member").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const invitation = pgTable("invitation", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  teamId: text("team_id"),
  status: text("status").default("pending").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  inviterId: text("inviter_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

// =============================================================================
// Payment Tables (provider-agnostic)
// =============================================================================

export const plan = pgTable(
  "plan",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    providerPlanId: text("provider_plan_id"),
    canonicalTierId: text("canonical_tier_id").notNull(),
    displayName: text("display_name").notNull(),
    description: text("description"),
    features: jsonb("features").$type<string[]>(),
    limits: jsonb("limits").$type<Record<string, number>>(),
    permissions: jsonb("permissions").$type<string[]>(),
    /** Integer amount in the minor unit of `currency` (`900` + `USD` is US$ 9.00). See ADR 0007. */
    price: integer("price").notNull(),
    /** Uppercase ISO 4217 code. */
    currency: text("currency").notNull(),
    interval: text("interval"),
    intervalCount: integer("interval_count").default(1),
    displayOrder: integer("display_order"),
    highlighted: boolean("highlighted").default(false),
    /** Shown on the pricing page as "coming soon", but not purchasable. */
    soon: boolean("soon").default(false).notNull(),
    visible: boolean("visible").default(true),
    status: text("status").default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("plan_provider_idx").on(table.provider),
    index("plan_tier_idx").on(table.canonicalTierId),
    index("plan_status_idx").on(table.status),
  ],
);

export const subscription = pgTable(
  "subscription",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    providerSubscriptionId: text("provider_subscription_id"),
    userId: text("user_id").references(() => user.id),
    organizationId: text("organization_id").references(() => organization.id),
    planId: text("plan_id").references(() => plan.id),
    status: text("status").notNull(),
    externalReference: text("external_reference"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("subscription_provider_idx").on(table.provider),
    index("subscription_user_idx").on(table.userId),
    index("subscription_org_idx").on(table.organizationId),
    index("subscription_plan_idx").on(table.planId),
    index("subscription_status_idx").on(table.status),
  ],
);

export const payment = pgTable(
  "payment",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    providerPaymentId: text("provider_payment_id"),
    userId: text("user_id").references(() => user.id),
    subscriptionId: text("subscription_id").references(() => subscription.id),
    status: text("status").notNull(),
    // Integer minor units of `currency` (ADR 0007).
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("payment_provider_idx").on(table.provider),
    index("payment_user_idx").on(table.userId),
    index("payment_subscription_idx").on(table.subscriptionId),
    index("payment_status_idx").on(table.status),
  ],
);

export const adminTierOverride = pgTable(
  "admin_tier_override",
  {
    id: serial("id").primaryKey(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    tier: text("tier").notNull(),
    billingCadence: text("billing_cadence"),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => user.id),
    sourceAction: text("source_action"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("admin_tier_override_target_uidx").on(table.targetType, table.targetId),
    index("admin_tier_override_actor_idx").on(table.actorUserId),
  ],
);

export const adminTierOverrideAudit = pgTable(
  "admin_tier_override_audit",
  {
    id: serial("id").primaryKey(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    tier: text("tier").notNull(),
    billingCadence: text("billing_cadence"),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => user.id),
    sourceAction: text("source_action"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("admin_tier_override_audit_target_idx").on(table.targetType, table.targetId),
    index("admin_tier_override_audit_actor_idx").on(table.actorUserId),
  ],
);

export const pendingPlanChange = pgTable(
  "pending_plan_change",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscription.id),
    direction: text("direction").notNull(),
    membershipTargetType: text("membership_target_type").notNull(),
    membershipTargetId: text("membership_target_id").notNull(),
    targetPlanSnapshot: jsonb("target_plan_snapshot")
      .$type<{
        id: string;
        paymentProvider: string;
        providerPlanId: string | null;
        canonicalTierId: string;
        tierRank: number;
        billingCadence: string;
        price: {
          amount: number;
          currency: string;
        };
      }>()
      .notNull(),
    providerConfirmedPlanChangeId: text("provider_confirmed_plan_change_id").notNull(),
    effectiveAt: timestamp("effective_at", { withTimezone: true }),
    /** `pending | activated | canceled | failed`. Rows are never deleted. */
    status: text("status").default("pending").notNull(),
    /** Null when reconciled from provider evidence instead of accepted in Beztack. */
    acceptedByUserId: text("accepted_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Null when the system canceled it (replacement or renewal evidence). */
    canceledByUserId: text("canceled_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Cancel reason, or the last activation error while `pending`/`failed`. */
    reason: text("reason"),
    /** The App admin who last retried it after it failed; null if never retried. */
    retriedByUserId: text("retried_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    retriedAt: timestamp("retried_at", { withTimezone: true }),
    activationAttempts: integer("activation_attempts").default(0).notNull(),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // One `pending` row per Subscription; history rows are unconstrained.
    uniqueIndex("pending_plan_change_subscription_pending_uidx")
      .on(table.subscriptionId)
      .where(sql`${table.status} = 'pending'`),
    index("pending_plan_change_subscription_idx").on(table.subscriptionId),
    index("pending_plan_change_status_idx").on(table.status),
    index("pending_plan_change_effective_at_idx").on(table.effectiveAt),
  ],
);

export const webhookLog = pgTable(
  "webhook_log",
  {
    id: serial("id").primaryKey(),
    provider: text("provider").notNull(),
    eventType: text("event_type"),
    resourceId: text("resource_id"),
    eventKey: text("event_key"),
    rawPayload: jsonb("raw_payload"),
    status: text("status"),
    errorMessage: text("error_message"),
    processedAt: timestamp("processed_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [
    index("webhook_log_provider_idx").on(table.provider),
    index("webhook_log_event_type_idx").on(table.eventType),
    index("webhook_log_status_idx").on(table.status),
    uniqueIndex("webhook_log_event_key_idx").on(table.eventKey),
  ],
);

// ---------------------------------------------------------------------------
// Files (docs/adr/0008, docs/adr/0009). The File owner's id is plain text with
// no foreign key: deleting an owner trashes its Files through Better Auth's
// `beforeDelete` hooks instead of cascading. The Uploader is plain text too,
// so it can be replaced by a pseudonym when the user is deleted.
// ---------------------------------------------------------------------------

/** One row per signed upload link: the `uploading` rows of the File registry. */
export const fileUpload = pgTable(
  "file_upload",
  {
    /** The upload id. The browser writes only to `staging/<id>`. */
    id: text("id").primaryKey(),
    /** `organization | user`, fixed when the link was signed. */
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    uploaderId: text("uploader_id").notNull(),
    kind: text("kind").notNull(),
    storageLocation: text("storage_location").notNull(),
    /** The declared size, reserved until the upload settles or expires. */
    size: bigint("size", { mode: "number" }).notNull(),
    contentType: text("content_type").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** `uploading | completed | refused`. */
    status: text("status").default("uploading").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("file_upload_owner_kind_idx")
      .on(table.ownerType, table.ownerId, table.kind)
      .where(sql`${table.status} = 'uploading'`),
    index("file_upload_expires_at_idx")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'uploading'`),
  ],
);

/** The File registry: every File Beztack stores. */
export const file = pgTable(
  "file",
  {
    id: text("id").primaryKey(),
    /** The upload it came from. Unique: an upload completes once. */
    uploadId: text("upload_id").notNull(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    uploaderId: text("uploader_id").notNull(),
    kind: text("kind").notNull(),
    storageLocation: text("storage_location").notNull(),
    /** Under the File owner's prefix. Never given to a browser to write. */
    key: text("key").notNull(),
    /** The stored size: for an inspected File, of the bytes Beztack wrote. */
    size: bigint("size", { mode: "number" }).notNull(),
    /** Detected from the bytes for an inspected File; declared otherwise. */
    contentType: text("content_type").notNull(),
    /** SHA-256 of the stored bytes, hex. Null when promotion did not inspect. */
    hash: text("hash"),
    /** `pending | attached | trashed | purged`. */
    state: text("state").default("pending").notNull(),
    /** When the File went to the trash; null unless it is trashed. */
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    /** `owner | beztack`: who trashed it; null unless it is trashed. */
    trashedBy: text("trashed_by"),
    /**
     * When the File last became pending: at completion, or when restored
     * without Attachments. Orphan cleanup counts its 24 hours from here.
     */
    pendingSince: timestamp("pending_since", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("file_from_upload_uidx").on(table.uploadId),
    uniqueIndex("file_storage_key_uidx").on(table.storageLocation, table.key),
    index("file_owner_kind_state_idx").on(table.ownerType, table.ownerId, table.kind, table.state),
    // The daily cleanup's two scans: Orphaned Files and expired trash.
    index("file_pending_since_idx")
      .on(table.pendingSince)
      .where(sql`${table.state} = 'pending'`),
    index("file_trashed_at_idx")
      .on(table.trashedAt)
      .where(sql`${table.state} = 'trashed'`),
  ],
);

/**
 * Attachments: named links from a record of the Derived project to a File
 * (docs/adr/0008). The record is named by its declared type and id only.
 * A removed Attachment keeps its row with `removed_at`, so restoring the File
 * it trashed puts it back.
 */
export const fileAttachment = pgTable(
  "file_attachment",
  {
    id: text("id").primaryKey(),
    fileId: text("file_id")
      .notNull()
      .references(() => file.id, { onDelete: "cascade" }),
    recordType: text("record_type").notNull(),
    recordId: text("record_id").notNull(),
    /** Where on the record the File goes, such as `photo`. */
    slot: text("slot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("file_attachment_live_uidx")
      .on(table.fileId, table.recordType, table.recordId, table.slot)
      .where(sql`${table.removedAt} is null`),
    index("file_attachment_record_idx")
      .on(table.recordType, table.recordId)
      .where(sql`${table.removedAt} is null`),
  ],
);

/**
 * The storage alarm's state: one row, raised while the total bytes stored are
 * over the threshold, so the operator is notified once per crossing.
 */
export const fileStorageAlarm = pgTable("file_storage_alarm", {
  /** Always `total`: there is one alarm. */
  id: text("id").primaryKey(),
  /** When the current crossing was notified; `null` while under the threshold. */
  raisedAt: timestamp("raised_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

/**
 * Storage overages (docs/adr/0010): one row per overage of a File owner, in
 * force while `ended_at` is null. Ended rows stay: the grace a File owner used
 * in the last 12 months is read from them.
 */
export const fileStorageOverage = pgTable(
  "file_storage_overage",
  {
    id: text("id").primaryKey(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** The end of the grace period: Files are read-only from here. */
    readOnlyAt: timestamp("read_only_at", { withTimezone: true }).notNull(),
    /** Day 180: Beztack trashes the newest Files if still over. */
    trashAt: timestamp("trash_at", { withTimezone: true }).notNull(),
    /** False when a Pricing catalog edit caused it: its grace is not drawn from the allowance. */
    consumesAllowance: boolean("consumes_allowance").notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** When each notice was claimed, by kind, as ISO timestamps. */
    notices: jsonb("notices").$type<Record<string, string>>().default({}).notNull(),
  },
  (table) => [
    // One overage in force per File owner.
    uniqueIndex("file_storage_overage_active_uidx")
      .on(table.ownerType, table.ownerId)
      .where(sql`${table.endedAt} is null`),
    index("file_storage_overage_owner_idx").on(table.ownerType, table.ownerId, table.readOnlyAt),
  ],
);

// Export schema object for Better Auth drizzle adapter
export const schema = {
  user,
  session,
  account,
  verification,
  twoFactor,
  team,
  teamMember,
  organization,
  member,
  invitation,
  plan,
  subscription,
  payment,
  adminTierOverride,
  adminTierOverrideAudit,
  pendingPlanChange,
  webhookLog,
  fileUpload,
  file,
  fileAttachment,
  fileStorageAlarm,
  fileStorageOverage,
};
