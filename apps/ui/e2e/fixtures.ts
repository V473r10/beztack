/**
 * Canned API data for the mobile layout audit. Everything here is invented:
 * no real emails, ids or provider products.
 */

const NOW = "2026-11-01T12:00:00.000Z";
/** Later than any day this runs: a date that passes changes what the pages say. */
const RENEWAL = "2099-12-01T12:00:00.000Z";

export const adminUser = {
  id: "user_admin",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  image: null,
  role: "admin",
  banned: false,
  banReason: null,
  banExpires: null,
  twoFactorEnabled: false,
  createdAt: NOW,
  updatedAt: NOW,
};

/** The same person without the App role that makes them an App admin. */
export const subscriberUser = { ...adminUser, role: "user" };

export const session = {
  id: "session_1",
  userId: adminUser.id,
  token: "e2e-session-token",
  expiresAt: RENEWAL,
  ipAddress: "127.0.0.1",
  userAgent: "playwright",
  activeOrganizationId: "org_1",
  createdAt: NOW,
  updatedAt: NOW,
};

const LONG_USER_EMAIL = "someone.with.a.rather.long.address@subdomain.example.com";

export const organization = {
  id: "org_1",
  name: "Ada's workspace",
  slug: "ada",
  logo: null,
  metadata: null,
  createdAt: NOW,
  members: [
    {
      id: "member_1",
      organizationId: "org_1",
      userId: adminUser.id,
      role: "owner",
      createdAt: NOW,
      user: { id: adminUser.id, name: adminUser.name, email: adminUser.email, image: null },
    },
    {
      id: "member_2",
      organizationId: "org_1",
      userId: "user_long_email",
      role: "member",
      createdAt: NOW,
      user: { id: "user_long_email", name: "", email: LONG_USER_EMAIL, image: null },
    },
  ],
  invitations: [],
  teams: [],
};

/** An invitation the signed-in person received, as `GET /api/invitations/me` returns it. */
export const receivedInvitation = {
  id: "invitation_1",
  organizationId: "org_2",
  email: adminUser.email,
  role: "admin",
  status: "pending",
  expiresAt: RENEWAL,
  inviterId: "user_2",
  createdAt: NOW,
  organization: {
    id: "org_2",
    name: "Analytical Engine Research Cooperative",
    slug: "engine",
    logo: null,
  },
};

/**
 * Invitations the organization sent, as `list-invitations` returns them: one still open, with an
 * address wider than a phone, and one whose date passed before anyone answered it.
 */
export const sentInvitations = [
  {
    id: "invitation_sent_1",
    organizationId: organization.id,
    email: "another.person.with.a.very.long.address@department.example.com",
    role: "admin",
    status: "pending",
    expiresAt: RENEWAL,
    inviterId: adminUser.id,
    createdAt: NOW,
  },
  {
    id: "invitation_sent_2",
    organizationId: organization.id,
    email: "late@example.com",
    role: "member",
    status: "pending",
    expiresAt: "2026-01-15T12:00:00.000Z",
    inviterId: adminUser.id,
    createdAt: "2026-01-08T12:00:00.000Z",
  },
];

export const PENDING_INVITATION_ID = "invitation_preview_pending";
export const EXPIRED_INVITATION_ID = "invitation_preview_expired";

/** `GET /api/invitations/:id`, the public preview: no email address. */
export const pendingInvitationPreview = {
  id: PENDING_INVITATION_ID,
  role: "admin",
  status: "pending",
  expiresAt: RENEWAL,
  organization: { name: "Analytical Engine Research Cooperative of Manchester", logo: null },
};

export const expiredInvitationPreview = {
  ...pendingInvitationPreview,
  id: EXPIRED_INVITATION_ID,
  expiresAt: "2026-01-15T12:00:00.000Z",
};

/** As many as better-auth generates. */
export const backupCodes = Array.from({ length: 10 }, (_, index) => `aBcD${index}-XyZw${index}`);

export const users = [
  adminUser,
  {
    ...adminUser,
    id: "user_2",
    name: "Grace Hopper",
    email: "grace@example.com",
    role: "user",
  },
  {
    ...adminUser,
    id: "user_3",
    name: "A Person With A Remarkably Long Display Name",
    email: LONG_USER_EMAIL,
    role: "user",
    banned: true,
    banReason: "Spam",
  },
];

export const membershipStatus = {
  success: true,
  data: {
    userId: adminUser.id,
    tier: "pro",
    hasActiveSubscription: true,
    benefits: [],
    expiresAt: RENEWAL,
    organizationId: organization.id,
    isAppAdmin: true,
    organizationRole: "owner",
    canManageBilling: true,
    billingCadence: "monthly",
    paymentCapabilities: { cadenceChange: true },
  },
};

/** The same App admin while an Admin tier override is active, so its banner shows. */
export const membershipStatusWithOverride = {
  ...membershipStatus,
  data: {
    ...membershipStatus.data,
    adminTierOverride: {
      target: { type: "organization", id: organization.id },
      tier: "ultimate",
      billingCadence: "yearly",
      realSubscriptionsUnchanged: true,
    },
  },
};

type TierFixture = {
  id: string;
  name: string;
  monthly: number;
  yearly: number;
  features: string[];
  limits: Record<string, number>;
};

const TIERS: TierFixture[] = [
  {
    id: "basic",
    name: "Basic",
    monthly: 900,
    yearly: 9000,
    features: ["email_support", "basic_analytics"],
    limits: { users: 3, projects: 5 },
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 2900,
    yearly: 29_000,
    features: ["email_support", "advanced_analytics", "priority_support"],
    limits: { users: 10, projects: 25 },
  },
  {
    id: "ultimate",
    name: "Ultimate",
    monthly: 9900,
    yearly: 99_000,
    features: ["email_support", "advanced_analytics", "priority_support", "custom_integrations"],
    limits: { users: 50, projects: 100 },
  },
];

export const products = {
  provider: "polar",
  products: TIERS.flatMap((tier, index) =>
    (["month", "year"] as const).map((interval) => ({
      id: `prod_${tier.id}_${interval}`,
      name: `${tier.name} - ${interval === "month" ? "Monthly" : "Yearly"}`,
      description: `${tier.name} plan`,
      price: { amount: interval === "month" ? tier.monthly : tier.yearly, currency: "USD" },
      interval,
      intervalCount: 1,
      metadata: {
        tier: tier.id,
        planId: tier.id,
        displayOrder: index + 1,
        features: tier.features,
        limits: tier.limits,
      },
    })),
  ),
};

type Cadence = "monthly" | "yearly";

function previewPlan(tierId: string, cadence: Cadence) {
  const amount = TIERS.find((tier) => tier.id === tierId)?.[cadence] ?? 0;
  return {
    id: `polar_${tierId}_${cadence === "monthly" ? "month" : "year"}`,
    canonicalTierId: tierId,
    billingCadence: cadence,
    price: { amount, currency: "USD" },
  };
}

/** What Pro has left to use, mid-period. */
const UPGRADE_CREDIT = 1450;

/**
 * `POST /api/subscriptions/plan-change/preview`: a change from Pro, billed monthly, mid-period. Only
 * Ultimate is an Upgrade, paid today; anything else waits for the renewal.
 */
export function planChangePreview(tierId: string, cadence: Cadence) {
  const targetPlan = previewPlan(tierId, cadence);
  const isUpgrade = tierId === "ultimate";
  const credit = isUpgrade ? UPGRADE_CREDIT : 0;
  const { amount } = targetPlan.price;
  return {
    kind: "plan-change-preview",
    direction: isUpgrade ? "upgrade" : tierId === "pro" ? "cadence_change" : "downgrade",
    currentPlan: previewPlan("pro", "monthly"),
    targetPlan,
    effectiveAt: RENEWAL,
    effectiveTiming: isUpgrade ? "after_first_payment" : "next_renewal",
    currentPeriod: { daysRemaining: 15, totalDays: 30 },
    firstPayment: { amount: amount - credit, credit, currency: "USD", fullAmount: amount },
  };
}

/** The same request from an App admin: an Admin tier override, with nothing to pay. */
export function adminTierOverridePreview(tierId: string, cadence: Cadence) {
  return {
    kind: "admin-tier-override-preview",
    targetPlan: previewPlan(tierId, cadence),
    effectiveTiming: "immediately",
    paymentDue: null,
  };
}

export const subscription = {
  id: "sub_1",
  status: "active",
  productId: "prod_pro_month",
  productName: "Pro - Monthly",
  customerId: "cus_1",
  customerEmail: adminUser.email,
  currentPeriodStart: NOW,
  currentPeriodEnd: RENEWAL,
  cancelAtPeriodEnd: false,
  createdAt: NOW,
};

/** `GET /api/subscriptions/:id`: the same Subscription with what it charges, in minor units. */
export const subscriptionReceipt = {
  ...subscription,
  metadata: {
    billingAmount: 2900,
    billingCurrency: "USD",
    billingInterval: "month",
    billingFrequency: 1,
    paymentMethodId: "credit_card",
  },
};

/** `GET /api/subscriptions/plan-change/pending`: a Downgrade from Pro to Basic at renewal. */
export const pendingDowngrade = {
  id: "ppc_pending",
  direction: "downgrade",
  effectiveAt: RENEWAL,
  subscriptionId: subscription.id,
  targetPlan: {
    id: "polar_basic_month",
    tierId: "basic",
    billingCadence: "monthly",
    price: { amount: 900, currency: "USD" },
  },
};

export const metrics = {
  metrics: [
    { label: "CPU", value: 12, unit: "%", status: "good" },
    { label: "Memory", value: 48, unit: "%", status: "good" },
    { label: "Disk", value: 71, unit: "%", status: "warning" },
  ],
  systemInfo: { node: "v22" },
  timestamp: NOW,
};

const basicMonthlyPlan = {
  id: "polar_basic_month",
  provider: "polar",
  providerPlanId: "prod_basic_month",
  canonicalTierId: "basic",
  displayName: "Basic",
  description: "For growing teams",
  features: ["basic_dashboard", "export_data"],
  limits: { users: 5 },
  permissions: [],
  price: 900,
  currency: "USD",
  interval: "month",
  intervalCount: 1,
  displayOrder: 1,
  highlighted: false,
  soon: false,
  visible: true,
  status: "active",
  createdAt: NOW,
  updatedAt: NOW,
};

export const syncStatus = {
  provider: "polar",
  tiers: [
    { id: "free", name: "Free" },
    { id: "basic", name: "Basic" },
    { id: "pro", name: "Pro" },
    { id: "ultimate", name: "Ultimate" },
  ],
  plans: [
    {
      localPlan: basicMonthlyPlan,
      remoteProduct: {
        id: "prod_basic_month",
        name: "Basic - Monthly",
        type: "plan",
        price: { amount: 900, currency: "USD" },
        interval: "month",
        intervalCount: 1,
      },
      syncStatus: "synced",
      diffs: [],
      saleBlocker: null,
      remoteTier: null,
    },
    {
      localPlan: {
        ...basicMonthlyPlan,
        id: "polar_free_month",
        providerPlanId: null,
        canonicalTierId: "free",
        displayName: "Free",
        price: 0,
        displayOrder: 0,
      },
      remoteProduct: null,
      syncStatus: "local-only",
      diffs: [],
      saleBlocker: null,
      remoteTier: null,
    },
    {
      localPlan: {
        ...basicMonthlyPlan,
        id: "imported_ultimate",
        providerPlanId: "prod_ultimate_month",
        canonicalTierId: "custom",
        displayName: "Ultimate",
        price: 9000,
      },
      remoteProduct: {
        id: "prod_ultimate_month",
        name: "Ultimate - Monthly",
        type: "plan",
        price: { amount: 9900, currency: "USD" },
        interval: "month",
        intervalCount: 1,
      },
      syncStatus: "out-of-sync",
      diffs: [{ field: "price", localValue: 9000, remoteValue: 9900 }],
      saleBlocker: "tier_grants_nothing",
      remoteTier: null,
    },
    {
      localPlan: null,
      remoteProduct: {
        id: "prod_pro_month",
        name: "Pro - Monthly",
        type: "plan",
        price: { amount: 2900, currency: "USD" },
        interval: "month",
        intervalCount: 1,
      },
      syncStatus: "remote-only",
      diffs: [],
      saleBlocker: "not_imported",
      remoteTier: null,
    },
  ],
};

export const failedPlanChanges = {
  total: 1,
  failedPlanChanges: [
    {
      id: "ppc_1",
      subscriptionId: "sub_1",
      direction: "downgrade",
      membershipTarget: { type: "organization", id: organization.id },
      membershipTargetName: organization.name,
      acceptedByEmail: adminUser.email,
      retriedByEmail: null,
      retriedAt: null,
      reason: "Provider rejected the plan change: the subscription is no longer active.",
      activationAttempts: 3,
      effectiveAt: RENEWAL,
      createdAt: NOW,
      failedAt: NOW,
      targetPlanSnapshot: {
        canonicalTierId: "basic",
        billingCadence: "monthly",
        paymentProvider: "polar",
        price: { amount: 900, currency: "USD" },
      },
    },
  ],
};

const GIB = 1024 ** 3;

/** `GET /api/files/storage`: some Files stored, so the storage row shows a size and a bar. */
export function storageUsage(owner: "user" | "organization") {
  return {
    owner: { type: owner, id: owner === "user" ? adminUser.id : organization.id },
    usedBytes: 37.4 * GIB,
    quotaBytes: 100 * GIB,
    contributions: [{ source: "tier", tierId: "pro", bytes: 100 * GIB }],
  };
}
