export type PaymentMethod = "mtn" | "orange" | "card" | "wallet";
export type TransactionStatus =
  | "success"
  | "failed"
  | "pending"
  | "cancelled"
  | "expired";
export type TransactionKind =
  | "send"
  | "receive"
  | "deposit"
  | "withdraw"
  | "airtime"
  | "data"
  | "bill"
  | "cross_network"
  | "collection"
  | "payout"
  | "request"
  | "split"
  | "subscription"
  | "adjustment"
  | "reversal"
  | "savings_in"
  | "savings_out"
  | "penalty"
  | "international"
  | "international_in"
  | "shop_slots"
  | "njangi_pay"
  | "njangi_payout";

export type SavingsFrequency = "daily" | "weekly" | "monthly";
export type SavingsStatus = "active" | "paused" | "completed" | "closed";

export type SavingsPlan = {
  id: string;
  name: string;
  emoji: string;
  icon?: string;
  frequency: SavingsFrequency;
  /** Amount due every cycle, in XAF. */
  amount: number;
  /** Optional goal. When the pot reaches it the plan is completed and withdrawal is free. */
  target: number | null;
  /** Share of the cycle amount cut when a cycle is missed or early withdrawal fee. 0.01 to 0.25. */
  penaltyRate: number;
  /** Pull the cycle amount from the wallet automatically when it falls due. */
  autoSave: boolean;
  balance: number;
  saved: number;
  penalties: number;
  streak: number;
  bestStreak: number;
  missed: number;
  nextDueAt: string;
  lastDepositAt?: string;
  status: SavingsStatus;
  createdAt: string;
  closedAt?: string;
  points?: number;
  prepaidCycles?: number;
  /** Maturity / completion date for the pot (ISO date string). */
  targetDate?: string;
  /** Total number of cycles planned (e.g. 10 for 10 days, 52 for 1 year). */
  durationCycles?: number;
  /** Set while status is "paused". No saves are due and no missed-save fees apply. */
  pausedAt?: string;
  pausedUntil?: string;
  /** Pauses used so far. Limited by PAUSE.maxPauses. */
  pauseCount?: number;
};

export type AccountKind = "personal" | "business" | "developer" | "admin";
export type AccountStatus = "active" | "frozen";
export type KycTrack = "personal" | "business" | "developer";
export type KycState = "unverified" | "pending" | "verified" | "rejected";
export type KycApplicationTrack = KycTrack | "badge";

export type UserProfile = {
  id: string;
  name: string;
  lbpayId: string;
  email: string;
  phone: string;
  avatar: string;
  kycStatus: KycState;
  verifiedBadge: KycState;
  roles: AccountKind[];
  status: AccountStatus;
  kyc: Record<KycTrack, KycState>;
  businessName?: string;
  businessKind?: "small" | "branded";
};

export type TransactionMeta = {
  from?: string;
  to?: string;
  fromNetwork?: "mtn" | "orange";
  toNetwork?: "mtn" | "orange";
  stage?: "collecting" | "paying" | "done";
  payoutRef?: string;
  linkSlug?: string;
  handle?: string;
  refunded?: boolean;
  planId?: string;
  planName?: string;
  country?: string;
  currency?: string;
  fxRate?: number;
  receiveAmount?: number;
  recipientName?: string;
  corridor?: string;
  source?: "api" | "checkout";
  grossAmount?: number;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  webhookDeliveredAt?: string;
};

export type Transaction = {
  id: string;
  kind: TransactionKind;
  amount: number;
  fee: number;
  status: TransactionStatus;
  method: PaymentMethod;
  counterparty: string;
  note?: string;
  createdAt: string;
  railRef?: string;
  rail?: "internal" | "payunit" | "sandbox" | "partner";
  meta?: TransactionMeta;
};

export type Beneficiary = {
  id: string;
  name: string;
  phone?: string;
  lbpayId?: string;
  network?: "mtn" | "orange";
};

export type PaymentLink = {
  id: string;
  slug: string;
  title: string;
  amount: number | null;
  compareAtAmount?: number | null;
  description?: string;
  status: "active" | "inactive";
  collected: number;
  payments: number;
  createdAt: string;
  imageUrl?: string;
  imagePublicId?: string;
  template?: string;
};

export type MoneyRequest = {
  id: string;
  toName: string;
  toHandle?: string;
  amount: number;
  message: string;
  status: "pending" | "paid" | "declined";
  createdAt: string;
};

export type BusinessMetrics = {
  name: string;
  revenue: number;
  activeLinks: number;
  nextPayout: number;
  nextPayoutAt: string;
  settlementStatus: "clear" | "pending";
};

export type ApiEnvironment = "live" | "sandbox";

export type ApiKeyPair = {
  env: ApiEnvironment;
  publicKey: string;
  secretKeyMasked: string;
};

export type ApiLog = {
  id: string;
  status: number;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  createdAt: string;
};

export type WebhookEventType =
  | "payment.succeeded"
  | "payment.failed"
  | "payout.succeeded"
  | "payout.failed"
  | "webhook.test";

export type WebhookEndpoint = {
  id: string;
  url: string;
  events: string[];
  status: "active" | "disabled";
  secret?: string;
  createdAt?: string;
};

export type WebhookDelivery = {
  id: string;
  webhookId: string;
  url: string;
  event: string;
  txId?: string;
  status: number;
  ok: boolean;
  durationMs: number;
  error?: string;
  responsePreview?: string;
  createdAt: string;
};

export type Payout = {
  id: string;
  amount: number;
  phone: string;
  network: "mtn" | "orange";
  status: TransactionStatus;
  createdAt: string;
};

export type SubscriptionPlan = {
  id: string;
  name: string;
  amount: number;
  interval: "weekly" | "monthly" | "yearly";
  subscribers: number;
  status: "active" | "paused";
};

export type AppState = {
  session: boolean;
  pinUnlocked: boolean;
  user: UserProfile;
  balance: number;
  environment: ApiEnvironment;
  transactions: Transaction[];
  beneficiaries: Beneficiary[];
  links: PaymentLink[];
  requests: MoneyRequest[];
  business: BusinessMetrics;
  apiKeys: ApiKeyPair[];
  logs: ApiLog[];
  webhooks: WebhookEndpoint[];
  payouts: Payout[];
  subscriptions: SubscriptionPlan[];
  toast: string | null;
};
