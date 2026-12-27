/**
 * @beztack/payments — Provider-agnostic payment types
 *
 * All payment providers must implement the PaymentProviderAdapter interface.
 * Apps should only import types from this package, never from provider packages.
 */

export type PaymentProviderName = "polar" | "mercadopago";

export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "unpaid"
  | "pending"
  | "inactive"
  | "canceled"
  | "paused";

export type BillingInterval = "month" | "year" | "day" | "week";

/**
 * Product type discriminator:
 * - "product" = one-time purchase
 * - "plan" = recurring subscription
 */
export type ProductType = "product" | "plan";

/**
 * Unified Product/Plan representation
 */
export type Product = {
  id: string;
  name: string;
  description?: string;
  type: ProductType;
  price: {
    amount: number;
    currency: string;
  };
  interval: BillingInterval;
  intervalCount: number;
  metadata?: Record<string, unknown>;
};

/**
 * A Plan is a Product that represents a recurring subscription.
 */
export type Plan = Product & { type: "plan" };

/**
 * Unified Subscription representation
 */
export type Subscription = {
  id: string;
  status: SubscriptionStatus;
  productId: string;
  productName?: string;
  customerId: string;
  customerEmail?: string;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  cancelAtPeriodEnd?: boolean;
  metadata?: Record<string, unknown>;
};

/**
 * Unified Customer representation
 */
export type Customer = {
  id: string;
  email: string;
  name?: string;
  externalId?: string;
  metadata?: Record<string, unknown>;
};

/**
 * Checkout session creation options
 */
export type CreateCheckoutOptions = {
  productId: string;
  customerEmail?: string;
  customerId?: string;
  successUrl: string;
  cancelUrl?: string;
  metadata?: Record<string, unknown>;
};

/**
 * Checkout session result
 */
export type CheckoutResult = {
  id: string;
  url: string;
};

/**
 * Subscription creation options
 */
export type CreateSubscriptionOptions = {
  productId?: string;
  customerId?: string;
  customerEmail: string;
  paymentMethodId?: string;
  metadata?: Record<string, unknown>;
  backUrl?: string;
  customPlan?: {
    reason: string;
    amount: number;
    currency: string;
    interval: BillingInterval;
    intervalCount: number;
    freeTrial?: {
      frequency: number;
      frequencyType: "days" | "months";
    };
  };
};

/**
 * Subscription update options
 */
export type UpdateSubscriptionOptions = {
  /**
   * Move the Subscription to this Product: the provider charges the new
   * Product's terms from the next charge. An adapter that cannot apply it
   * throws `SubscriptionUpdateNotAppliedError` rather than returning the
   * unchanged Subscription.
   */
  productId?: string;
  cancelAtPeriodEnd?: boolean;
  status?: "pause" | "resume" | "cancel";
  prorationBehavior?: "invoice" | "prorate" | "none";
};

/**
 * Product creation options
 */
export type CreateProductOptions = {
  name: string;
  description?: string;
  type: ProductType;
  price: { amount: number; currency: string };
  interval: BillingInterval;
  intervalCount: number;
  metadata?: Record<string, unknown>;
};

/**
 * Product update options
 */
export type UpdateProductOptions = {
  name?: string;
  description?: string;
  price?: { amount: number; currency: string };
  interval?: BillingInterval;
  intervalCount?: number;
  metadata?: Record<string, unknown>;
  status?: "active" | "inactive";
};

/**
 * List subscriptions options
 */
export type ListSubscriptionsOptions = {
  customerId?: string;
  customerEmail?: string;
  status?: SubscriptionStatus;
  limit?: number;
  offset?: number;
};

/**
 * Webhook event types (unified across providers)
 */
export type WebhookEventType =
  | "subscription.created"
  | "subscription.active"
  | "subscription.updated"
  | "subscription.canceled"
  | "subscription.paused"
  | "subscription.past_due"
  | "payment.success"
  | "payment.failed"
  | "customer.created"
  | "customer.updated";

/**
 * Unified webhook payload
 */
export type WebhookPayload = {
  type: WebhookEventType;
  provider: PaymentProviderName;
  subscription?: Subscription;
  customer?: Customer;
  rawPayload: unknown;
};

/**
 * Webhook payload handler function type
 */
export type WebhookPayloadHandler = (payload: WebhookPayloadData) => Promise<void>;

/**
 * Generic webhook payload data
 */
export type WebhookPayloadData = {
  customer?: Customer;
  order?: {
    id?: string;
    customerId?: string;
    metadata?: Record<string, unknown>;
  };
  subscription?: Subscription;
  [key: string]: unknown;
};

/**
 * Membership update data (emitted by webhook handlers)
 */
export type MembershipUpdate = {
  userId: string;
  tier: string;
  status: "active" | "inactive" | "canceled" | "past_due";
  subscriptionId?: string;
  organizationId?: string;
  validUntil?: Date;
};

/**
 * What a provider can do beyond the required operations. Callers branch on
 * these flags, never on the provider's name.
 */
export type PaymentProviderCapabilities = {
  /**
   * Whether a subscriber can change to a higher tier. `false` closes Upgrades
   * at preview and at acceptance; Downgrades and checkouts are not affected.
   * Closed for Mercado Pago until its second Subscription can never charge
   * twice or leave the customer without a plan (BZ-202).
   */
  readonly planUpgrade: boolean;
  /**
   * Whether an Upgrade can be applied to the existing Subscription itself:
   * `updateSubscription({ productId, prorationBehavior: "invoice" })` moves it
   * to the higher Product now and the provider charges the prorated difference
   * on its own. Polar does (https://polar.sh/docs/features/subscriptions/proration).
   * Mercado Pago cannot reprice a preapproval mid-period, so its Upgrade is a
   * new Subscription the customer pays at a redirect.
   */
  readonly proratedUpgrade: boolean;
  /**
   * Whether an existing Subscription can move to another Billing cadence
   * (e.g. monthly to yearly). Mercado Pago cannot change a preapproval's
   * frequency; Polar can.
   */
  readonly cadenceChange: boolean;
};

/**
 * Payment Provider Interface
 * All payment providers must implement this interface
 */
/** Optional extras when creating a customer at the provider. */
export type CreateCustomerOptions = {
  /** Our user id, so the provider can resolve the customer by it later. */
  externalId?: string;
  name?: string;
};

export type PaymentProviderAdapter = {
  readonly provider: PaymentProviderName;
  readonly capabilities: PaymentProviderCapabilities;

  // Products/Plans
  listProducts(): Promise<Product[]>;
  getProduct(productId: string): Promise<Product | null>;
  createProduct(options: CreateProductOptions): Promise<Product>;
  updateProduct(productId: string, options: UpdateProductOptions): Promise<Product>;
  deleteProduct(productId: string): Promise<void>;

  // Checkout
  createCheckout(options: CreateCheckoutOptions): Promise<CheckoutResult>;

  // Subscriptions
  createSubscription(options: CreateSubscriptionOptions): Promise<Subscription>;
  getSubscription(subscriptionId: string): Promise<Subscription | null>;
  updateSubscription(
    subscriptionId: string,
    options: UpdateSubscriptionOptions,
  ): Promise<Subscription>;
  cancelSubscription(subscriptionId: string, immediately?: boolean): Promise<Subscription>;
  listSubscriptions(options: ListSubscriptionsOptions): Promise<Subscription[]>;

  // Customers
  createCustomer(
    email: string,
    metadata?: Record<string, unknown>,
    options?: CreateCustomerOptions,
  ): Promise<Customer>;
  getCustomer(customerId: string): Promise<Customer | null>;
  getCustomerByEmail(email: string): Promise<Customer | null>;

  // Webhooks
  parseWebhook(rawBody: string, signature: string): Promise<WebhookPayload>;

  // Portal (if supported)
  createPortalSession?(customerId: string, returnUrl: string): Promise<string>;
};

/**
 * Pricing tier for UI display (provider-agnostic).
 * `price` amounts are integer minor units of the product's currency (ADR 0007).
 */
export type PricingTier = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly price: {
    readonly monthly: number;
    readonly yearly: number;
  };
  /** ISO 4217 code of `price`. */
  readonly currency?: string;
  readonly monthly?: ProviderProduct;
  readonly yearly?: ProviderProduct;
  readonly features?: readonly string[];
  readonly limits?: Record<string, number>;
  readonly permissions?: Record<string, boolean>;
  readonly displayOrder?: number;
  readonly yearlySavingsPercent?: number;
  /** Shown as "coming soon" and not purchasable (from the Pricing catalog). */
  readonly soon?: boolean;
  /**
   * A Pricing catalog plan with no Payment provider product behind it, like
   * Free. It is never bought through checkout.
   */
  readonly catalogOnly?: boolean;
};

/**
 * Provider product structure (generic version of Polar/MP product)
 */
export type ProviderProduct = {
  id: string;
  name: string;
  description?: string | null;
  recurringInterval: string;
  metadata?: {
    frequency?: string;
    [key: string]: unknown;
  };
  prices: Array<{
    id: string;
    priceAmount: number;
    priceCurrency: string;
    recurringInterval: string;
  }>;
  benefits?: Array<{
    id: string;
    name: string;
    description?: string;
  }>;
};

/**
 * Provider adapter factory function signature
 */
export type ProviderAdapterFactory = (config: Record<string, string>) => PaymentProviderAdapter;
