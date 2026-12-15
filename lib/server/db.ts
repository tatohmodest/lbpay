import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomToken, verifySecret } from "./crypto";
import { defaultKyc, isBootstrapAdmin } from "@/lib/roles";
import { formatXAF, uid } from "@/lib/format";
import { cameroonDay, dailyOutboundCap, outboundKinds } from "@/lib/limits";
import { handleBase, isReservedHandle, normalizeHandle, numberedHandle } from "@/lib/handle";
import { cameroonMsisdn } from "@/lib/phone";
import { normalizeLinkTemplate } from "@/lib/link-templates";
import { resolveAvatar } from "@/lib/avatar";
import { isSafeProductImageUrl } from "@/lib/product-image";
import { PRODUCT_DESCRIPTION_MAX } from "@/lib/shop";
import { cloudinaryPublicId } from "@/lib/server/cloudinary";
import { shopSlotLimit, shopSlotLimitMessage, shopSlotState, SHOP_LIMITS } from "@/lib/shop-limits";
import {
  isDeletedLinkId,
  mergeById,
  mergePaymentLinks,
  mergeTransactions,
  uniqueIds,
  withoutDeletedUsers,
} from "@/lib/server/ledger-merge";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { withLedgerLock } from "@/lib/server/ledger-lock";
import { serialByKey } from "@/lib/server/serial";
import { applyRailSettlement } from "@/lib/server/settle-rail";
import type { BusinessKind } from "@/lib/kyc";
import type { Njangi } from "@/lib/njangi";
import type {
  AccountKind,
  AccountStatus,
  ApiLog,
  KycState,
  KycApplicationTrack,
  KycTrack,
  PaymentLink,
  PaymentMethod,
  SavingsPlan,
  Transaction,
  TransactionKind,
  TransactionStatus,
  WebhookDelivery,
  WebhookEndpoint,
} from "@/lib/types";

export type StoredUser = {
  /** Silently blocked from moving money, with the reason (never shown to them). */
  restricted?: string;
  /** An admin checked this account and cleared it; detection rules no longer apply. */
  allowListed?: boolean;
  signupIp?: string;
  id: string;
  name: string;
  lbpayId: string;
  email: string;
  phone: string;
  avatar: string;
  passwordHash: string;
  pinHash: string | null;
  pinFailCount?: number;
  pinLockedUntil?: number;
  /** Locks in a row without a correct PIN; each one lasts longer. */
  pinLockCount?: number;
  loginFailCount?: number;
  loginLockedUntil?: number;
  emailVerified: boolean;
  kycStatus: KycState;
  verifiedBadge?: KycState;
  roles: AccountKind[];
  status: AccountStatus;
  kyc: Record<KycTrack, KycState>;
  businessName?: string;
  businessKind?: BusinessKind;
  extraLinkPacks?: number;
  /** Earlier LBPay IDs. Still reserved to this user so old links keep working. */
  previousHandles?: string[];
  handleChangedAt?: string;
  /** Staff admin permissions. Unset = full access (owners always have everything). */
  adminScopes?: string[];
  /** Set when an admin changes roles or permissions, so the newest decision wins over older copies. */
  rolesUpdatedAt?: string;
  /** Incremented on password reset, PIN reset, or freeze to revoke all older session cookies. */
  sessionEpoch?: number;
  createdAt: string;
};

export type StoredOtp = {
  email: string;
  hash: string;
  exp: number;
  attempts: number;
  /** When codes were sent for this key, so guessing can't be reset by asking for new codes. */
  sends?: number[];
};

export const OTP_SENDS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

export class OtpThrottleError extends Error {}

export type StoredWallet = {
  userId: string;
  balance: number;
};

export type StoredTx = Transaction & {
  userId: string;
  counterpartyId?: string;
  rail?: "internal" | "payunit" | "sandbox" | "partner";
  meta?: {
    /** PayUnit holds the payout until it is approved on the PayUnit dashboard. */
    awaitingApproval?: boolean;
    njangiId?: string;
    njangiRound?: number;
    /** LBPay held this payout for a person to review before it reaches the gateway. */
    heldForReview?: boolean;
    reviewReason?: string;
    reviewedBy?: string;
    reviewedAt?: string;
    beneficiaryName?: string;
    from?: string;
    to?: string;
    fromNetwork?: "mtn" | "orange";
    toNetwork?: "mtn" | "orange";
    stage?: "collecting" | "paying" | "done";
    payoutRef?: string;
    payToken?: string;
    linkSlug?: string;
    handle?: string;
    refunded?: boolean;
    creditApplied?: boolean;
    refundApplied?: boolean;
    planId?: string;
    planName?: string;
    country?: string;
    currency?: string;
    fxRate?: number;
    receiveAmount?: number;
    recipientName?: string;
    corridor?: string;
    lastCheckedAt?: string;
    source?: "api" | "checkout";
    grossAmount?: number;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    webhookDeliveredAt?: string;
  };
};

export type StoredSavingsPlan = SavingsPlan & { userId: string };

export type KycApplication = {
  id: string;
  userId: string;
  track: KycApplicationTrack;
  status: "pending" | "approved" | "rejected";
  legalName: string;
  idNumber: string;
  phone: string;
  businessName?: string;
  businessKind?: BusinessKind;
  taxId?: string;
  website?: string;
  documentType?: "national_id" | "passport";
  documents?: {
    idFrontUrl: string;
    idBackUrl: string;
    selfieUrl: string;
    idFrontId?: string;
    idBackId?: string;
    selfieId?: string;
  };
  note?: string;
  reviewNote?: string;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
};

export type StoredApiKey = {
  id: string;
  userId: string;
  env: "sandbox" | "live";
  publicKey: string;
  secretHash: string;
  secretMasked: string;
  createdAt: string;
  revokedAt?: string;
};

export type AuditEntry = {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  note?: string;
  createdAt: string;
  meta?: Record<string, unknown>;
};

export type StoredWebhook = WebhookEndpoint & { userId: string; secret?: string; createdAt?: string };
export type StoredWebhookDelivery = WebhookDelivery & { userId: string };
export type StoredLink = PaymentLink & { userId: string };
export type StoredLog = ApiLog & { userId: string };

export type StoredPushSubscription = {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: string;
  kind?: "web" | "fcm";
  token?: string;
};

export type StoredReview = {
  id: string;
  userId: string;
  rating: number;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type SupportAuthor = "user" | "admin";

export type StoredSupportThread = {
  id: string;
  userId: string;
  status: "open" | "closed";
  createdAt: string;
  updatedAt: string;
  userLastReadAt?: string;
  adminLastReadAt?: string;
};

export type StoredSupportMessage = {
  id: string;
  threadId: string;
  author: SupportAuthor;
  authorId: string;
  body: string;
  createdAt: string;
  emailedAt?: string | null;
};

export type PublicReview = {
  id: string;
  name: string;
  avatar: string;
  rating: number;
  body: string;
  createdAt: string;
};

export type DbShape = {
  users: StoredUser[];
  otps: StoredOtp[];
  wallets: StoredWallet[];
  transactions: StoredTx[];
  deletedTransactionIds?: string[];
  deletedUserIds?: string[];
  kyc: KycApplication[];
  keys: StoredApiKey[];
  audit: AuditEntry[];
  webhooks: StoredWebhook[];
  deletedWebhookIds?: string[];
  webhookDeliveries?: StoredWebhookDelivery[];
  links: StoredLink[];
  deletedLinkIds?: string[];
  logs: StoredLog[];
  pushSubscriptions: StoredPushSubscription[];
  reviews?: StoredReview[];
  supportThreads?: StoredSupportThread[];
  supportMessages?: StoredSupportMessage[];
  savings?: StoredSavingsPlan[];
  njangis?: Njangi[];
  adminInvites?: AdminInvite[];
  /** Emergency switches. payoutsOn must be explicitly true for money to leave LBPay. */
  settings?: {
    payoutsOn?: boolean;
    payoutsChangedBy?: string;
    payoutsChangedAt?: string;
    /** A notice every signed-in person sees, such as planned maintenance. */
    announcement?: Announcement | null;
  };
  vapid?: { publicKey: string; privateKey: string };
};

export type AdminInvite = {
  email: string;
  scopes: string[];
  invitedBy: string;
  createdAt: string;
};

const LOCAL_FILE = path.join(process.cwd(), "data", "lbpay.json");
const TMP_FILE = path.join("/tmp", "lbpay.json");

let filePath = LOCAL_FILE;
let cache: DbShape | null = null;
let seeding: Promise<void> | null = null;
/** Newest updated_at (ms) of the remote rows the cache was built from. */
let cacheStamp = 0;
let lastStampCheck = 0;
let reading: Promise<DbShape> | null = null;
let savedStamp = 0;
/** The cache snapshot each getDb() copy was made from, to tell what a request really changed. */
const origins = new WeakMap<DbShape, DbShape>();
/** Reads within this window reuse the cache without asking Supabase if anything changed. */
const READ_TTL_MS = 400;

function candidateFiles() {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return [TMP_FILE];
  }
  return [LOCAL_FILE, TMP_FILE];
}

function remoteConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function accountRowId(email: string) {
  return `user:${email.trim().toLowerCase()}`;
}

function mergeLedgers(base: DbShape, next: DbShape): DbShape {
  const users = new Map<string, StoredUser>();
  for (const user of [...(base.users || []), ...(next.users || [])]) {
    const key = user.id;
    const prev = users.get(key);
    users.set(key, prev ? mergePrivileges(prev, user) : normalizeUser(user));
  }
  const wallets = new Map<string, StoredWallet>();
  for (const wallet of [...(base.wallets || []), ...(next.wallets || [])]) {
    wallets.set(wallet.userId, wallet);
  }
  const deletedLinkIds = uniqueIds([base.deletedLinkIds, next.deletedLinkIds]);
  const deletedWebhookIds = uniqueIds([base.deletedWebhookIds, next.deletedWebhookIds]);
  const deletedWebhooks = new Set(deletedWebhookIds);
  const deletedTransactionIds = uniqueIds([base.deletedTransactionIds, next.deletedTransactionIds]);
  const deletedUserIds = uniqueIds([
    base.deletedUserIds,
    next.deletedUserIds,
    [...(base.users || []), ...(next.users || [])]
      .filter((user) => user.passwordHash === `deleted:${user.id}`)
      .map((user) => user.id),
  ]);
  const deletedUsers = new Set(deletedUserIds);
  return {
    ...next,
    users: [...users.values()]
      .filter((user) => !deletedUsers.has(user.id))
      .map(normalizeUser),
    wallets: [...wallets.values()].filter((wallet) => !deletedUsers.has(wallet.userId)),
    transactions: withoutDeletedUsers(
      mergeTransactions(base.transactions, next.transactions, deletedTransactionIds),
      deletedUserIds,
    ),
    deletedTransactionIds,
    deletedUserIds,
    kyc: withoutDeletedUsers(mergeById(base.kyc, next.kyc), deletedUserIds),
    keys: withoutDeletedUsers(mergeById(base.keys, next.keys), deletedUserIds),
    audit: mergeById(base.audit, next.audit),
    webhooks: withoutDeletedUsers(
      mergeById(base.webhooks, next.webhooks).filter((hook) => !deletedWebhooks.has(hook.id)),
      deletedUserIds,
    ),
    deletedWebhookIds,
    webhookDeliveries: withoutDeletedUsers(
      mergeById(base.webhookDeliveries, next.webhookDeliveries),
      deletedUserIds,
    )
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
      .slice(0, 200),
    links: withoutDeletedUsers(mergePaymentLinks(base.links, next.links, deletedLinkIds), deletedUserIds),
    deletedLinkIds,
    logs: withoutDeletedUsers(mergeById(base.logs, next.logs), deletedUserIds),
    pushSubscriptions: [
      ...new Map(
        [...(base.pushSubscriptions || []), ...(next.pushSubscriptions || [])].map((item) => [item.endpoint, item]),
      ).values(),
    ].filter((item) => !deletedUsers.has(item.userId)),
    reviews: withoutDeletedUsers(mergeById(base.reviews, next.reviews), deletedUserIds),
    supportThreads: withoutDeletedUsers(mergeById(base.supportThreads, next.supportThreads), deletedUserIds),
    supportMessages: mergeById(base.supportMessages, next.supportMessages).filter((item) => !deletedUsers.has(item.authorId)),
    savings: withoutDeletedUsers(mergeById(base.savings, next.savings), deletedUserIds),
    njangis: mergeById(base.njangis, next.njangis),
    otps: next.otps || [],
    vapid: next.vapid || base.vapid,
  };
}

function normalizeUser(user: StoredUser): StoredUser {
  const kyc = {
    ...defaultKyc(),
    ...(user.kyc || {}),
  };
  if (!user.kyc && user.kycStatus) kyc.personal = user.kycStatus;
  const roles = [...(user.roles?.length ? user.roles : (["personal"] as AccountKind[]))];
  if (kyc.business === "verified" && !roles.includes("business")) roles.push("business");
  if (kyc.developer === "verified" && !roles.includes("developer")) roles.push("developer");
  if (isBootstrapAdmin(user.email) && !roles.includes("admin")) roles.push("admin");
  return {
    ...user,
    phone: cameroonMsisdn(user.phone) || user.phone,
    avatar: resolveAvatar(user.avatar),
    roles,
    status: user.status ?? "active",
    kyc,
    kycStatus: kyc.personal,
    verifiedBadge: user.verifiedBadge ?? "unverified",
  };
}

async function empty(): Promise<DbShape> {
  return {
    users: [],
    otps: [],
    wallets: [],
    transactions: [],
    deletedTransactionIds: [],
    deletedUserIds: [],
    kyc: [],
    keys: [],
    audit: [],
    webhooks: [],
    deletedWebhookIds: [],
    webhookDeliveries: [],
    links: [],
    deletedLinkIds: [],
    logs: [],
    pushSubscriptions: [],
    reviews: [],
    supportThreads: [],
    supportMessages: [],
    savings: [],
    njangis: [],
  };
}

function withCollections(db: DbShape): DbShape {
  const deletedUserIds = uniqueIds([
    db.deletedUserIds,
    (db.users || [])
      .filter((user) => user.passwordHash === `deleted:${user.id}`)
      .map((user) => user.id),
  ]);
  return {
    users: (db.users || []).map(normalizeUser),
    otps: db.otps || [],
    wallets: db.wallets || [],
    transactions: db.transactions || [],
    deletedTransactionIds: db.deletedTransactionIds || [],
    deletedUserIds,
    kyc: db.kyc || [],
    keys: db.keys || [],
    audit: db.audit || [],
    webhooks: db.webhooks || [],
    deletedWebhookIds: db.deletedWebhookIds || [],
    webhookDeliveries: db.webhookDeliveries || [],
    links: db.links || [],
    deletedLinkIds: db.deletedLinkIds || [],
    logs: db.logs || [],
    pushSubscriptions: db.pushSubscriptions || [],
    reviews: db.reviews || [],
    supportThreads: db.supportThreads || [],
    supportMessages: db.supportMessages || [],
    savings: db.savings || [],
    njangis: db.njangis || [],
    adminInvites: db.adminInvites || [],
    settings: db.settings || {},
    vapid: db.vapid,
  };
}

async function loadRemote(): Promise<DbShape | null> {
  const sb = supabaseAdmin();
  if (!sb) return null;
  const { data, error } = await sb.from("app_ledger").select("data").eq("id", "lbpay").maybeSingle();
  if (error) {
    console.error("[lbpay] could not read the ledger from Supabase", error.message);
    return null;
  }
  if (!data?.data) return null;
  return withCollections(data.data as DbShape);
}

type AccountRow = { user: StoredUser; wallet?: StoredWallet };

async function loadAccountRows(): Promise<AccountRow[]> {
  const sb = supabaseAdmin();
  if (!sb) return [];
  const { data, error } = await sb.from("app_ledger").select("id,data").like("id", "user:%");
  if (error) {
    console.error("[lbpay] could not read saved accounts", error.message);
    return [];
  }
  return (data || [])
    .map((row) => row.data as AccountRow)
    .filter((row) => row?.user?.id && row.user.email);
}

async function loadAccount(email: string): Promise<AccountRow | null> {
  const sb = supabaseAdmin();
  if (!sb) return null;
  const { data, error } = await sb.from("app_ledger").select("data").eq("id", accountRowId(email)).maybeSingle();
  if (error) {
    console.error("[lbpay] could not read account", email, error.message);
    return null;
  }
  const row = data?.data as AccountRow | undefined;
  return row?.user?.id ? row : null;
}

function pickKycState(left: string | undefined, right: string | undefined): KycState {
  if (left === "verified" || right === "verified") return "verified";
  if (right === "pending" || right === "rejected" || right === "unverified") return right;
  if (left === "pending" || left === "rejected" || left === "unverified") return left;
  return "unverified";
}

function mergePrivileges(base: StoredUser, next: StoredUser): StoredUser {
  const older = normalizeUser(base);
  const newer = normalizeUser(next);
  // An explicit admin decision (grant, revoke, permissions) wins over an older copy;
  // otherwise roles are unioned so a stale copy never drops a role it didn't know about.
  const decided =
    newer.rolesUpdatedAt || older.rolesUpdatedAt
      ? (newer.rolesUpdatedAt || "") >= (older.rolesUpdatedAt || "")
        ? newer
        : older
      : null;
  const roles = (decided ? [...decided.roles] : [...new Set([...older.roles, ...newer.roles])]) as AccountKind[];
  const kyc = {
    personal: pickKycState(older.kyc.personal, newer.kyc.personal),
    business: pickKycState(older.kyc.business, newer.kyc.business),
    developer: pickKycState(older.kyc.developer, newer.kyc.developer),
  };
  if (!decided) {
    if (kyc.business === "verified" && !roles.includes("business")) roles.push("business");
    if (kyc.developer === "verified" && !roles.includes("developer")) roles.push("developer");
  }
  return {
    ...older,
    ...newer,
    roles,
    ...(decided ? { adminScopes: decided.adminScopes, rolesUpdatedAt: decided.rolesUpdatedAt } : {}),
    kyc,
    kycStatus: kyc.personal,
    verifiedBadge: pickKycState(older.verifiedBadge, newer.verifiedBadge),
    businessName: newer.businessName || older.businessName,
    businessKind: newer.businessKind || older.businessKind,
    sessionEpoch: Math.max(older.sessionEpoch || 0, newer.sessionEpoch || 0) || undefined,
  };
}

function applyAccounts(db: DbShape, rows: AccountRow[]): DbShape {
  const next = { ...db, users: [...db.users], wallets: [...db.wallets] };
  for (const row of rows) {
    if ((next.deletedUserIds || []).includes(row.user.id)) continue;
    const user = normalizeUser(row.user);
    const idx = next.users.findIndex(
      (item) => item.id === user.id || item.email.toLowerCase() === user.email.toLowerCase(),
    );
    if (idx >= 0) next.users[idx] = mergePrivileges(next.users[idx], user);
    else next.users.push(user);
    if (row.wallet) {
      const widx = next.wallets.findIndex((item) => item.userId === user.id);
      if (widx >= 0) next.wallets[widx] = row.wallet;
      else next.wallets.push(row.wallet);
    } else if (!next.wallets.some((item) => item.userId === user.id)) {
      next.wallets.push({ userId: user.id, balance: 0 });
    }
  }
  return next;
}

function handleRowId(handle: string) {
  return `handle:${normalizeHandle(handle)}`;
}

async function claimHandle(handle: string, userId: string) {
  const sb = supabaseAdmin();
  if (!sb) return;
  const id = handleRowId(handle);
  const { data } = await sb.from("app_ledger").select("data").eq("id", id).maybeSingle();
  const owner = (data?.data as { userId?: string } | undefined)?.userId;
  if (owner && owner !== userId) {
    throw new Error(`@${handle} is already taken.`);
  }
  if (owner === userId) return;
  const { error } = await sb.from("app_ledger").insert({
    id,
    data: { userId },
    updated_at: new Date().toISOString(),
  });
  if (error) {
    if (error.code === "23505" || /duplicate|already exists/i.test(error.message)) {
      throw new Error(`@${handle} is already taken.`);
    }
    console.error("[lbpay] could not reserve LBPay ID", handle, error.message);
    throw new Error("Could not save the LBPay ID. Try again.");
  }
}

async function persistAccount(user: StoredUser, wallet?: StoredWallet) {
  const sb = supabaseAdmin();
  if (!sb) {
    if (remoteConfigured()) {
      throw new Error("Could not save the account. Storage is not connected.");
    }
    return;
  }
  const existing = await loadAccount(user.email);
  const storedUser = existing?.user ? mergePrivileges(existing.user, user) : normalizeUser(user);
  const storedWallet = wallet || existing?.wallet || { userId: user.id, balance: 0 };
  const { error } = await sb.from("app_ledger").upsert({
    id: accountRowId(user.email),
    data: { user: storedUser, wallet: storedWallet },
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.error("[lbpay] could not save account", user.email, error.message);
    throw new Error("Could not save the account. Try again.");
  }
}

function accountSnapshot(db: DbShape | null, user: StoredUser) {
  if (!db) return "";
  const email = user.email.trim().toLowerCase();
  const stored = db.users.find((item) => item.email.trim().toLowerCase() === email);
  if (!stored) return "";
  const wallet = db.wallets.find((item) => item.userId === stored.id);
  return JSON.stringify([normalizeUser(stored), wallet?.balance ?? null]);
}

/** Write only the accounts this save changed, all at once. It used to rewrite every account, one by one. */
async function persistChangedAccounts(db: DbShape, base: DbShape | null) {
  const changed = db.users.filter((user) => !base || accountSnapshot(db, user) !== accountSnapshot(base, user));
  const removedUsers = (base?.users || []).filter((user) => !db.users.some((next) => next.id === user.id));
  await Promise.all(
    changed.map((user) =>
      persistAccount(
        user,
        db.wallets.find((item) => item.userId === user.id),
      ),
    ),
  );
  const sb = supabaseAdmin();
  if (sb) {
    for (const user of removedUsers) {
      const accountId = accountRowId(user.email);
      const { error: accountError } = await sb.from("app_ledger").delete().eq("id", accountId);
      if (accountError) {
        console.error("[lbpay] could not remove deleted account record", accountError.message);
        throw new Error("Could not fully remove the saved account. Try again.");
      }
      for (const handle of [user.lbpayId, ...(user.previousHandles || [])]) {
        const handleId = handleRowId(handle);
        const { data, error: readError } = await sb.from("app_ledger").select("data").eq("id", handleId).maybeSingle();
        if (readError) {
          console.error("[lbpay] could not check deleted account handle", readError.message);
          throw new Error("Could not fully remove the saved account. Try again.");
        }
        if ((data?.data as { userId?: string } | undefined)?.userId !== user.id) continue;
        const { error: deleteError } = await sb.from("app_ledger").delete().eq("id", handleId);
        if (deleteError) {
          console.error("[lbpay] could not release deleted account handle", deleteError.message);
          throw new Error("Could not fully remove the saved account. Try again.");
        }
      }
    }
  }
}

/** Newest updated_at across the ledger and account rows: one tiny query instead of re-downloading everything. */
async function remoteStamp(): Promise<number | null> {
  const sb = supabaseAdmin();
  if (!sb) return null;
  const [ledger, accounts] = await Promise.all([
    sb.from("app_ledger").select("updated_at").eq("id", "lbpay").maybeSingle(),
    sb.from("app_ledger").select("updated_at").like("id", "user:%").order("updated_at", { ascending: false }).limit(1),
  ]);
  if (ledger.error || accounts.error) return null;
  const times = [ledger.data?.updated_at, accounts.data?.[0]?.updated_at]
    .map((value) => (value ? Date.parse(String(value)) : 0))
    .filter((value) => Number.isFinite(value));
  return times.length ? Math.max(...times) : 0;
}

async function saveRemote(db: DbShape) {
  const sb = supabaseAdmin();
  if (!sb) return false;
  if (!db.users.length) {
    const existing = await loadRemote();
    if (existing?.users?.length) {
      console.error("[lbpay] refused to overwrite saved accounts with an empty ledger");
      return false;
    }
  }
  const updatedAt = new Date().toISOString();
  const { error } = await sb.from("app_ledger").upsert({
    id: "lbpay",
    data: db,
    updated_at: updatedAt,
  });
  if (error) {
    console.error("[lbpay] could not save the ledger to Supabase", error.message);
    return false;
  }
  savedStamp = Date.parse(updatedAt);
  return true;
}

async function readDb(): Promise<DbShape> {
  if (cache && !remoteConfigured()) return cache;
  if (cache && Date.now() - lastStampCheck < READ_TTL_MS) return cache;
  // One read at a time: a page that asks ten questions shouldn't start ten downloads.
  if (!reading) reading = readDbFresh().finally(() => (reading = null));
  return reading;
}

async function readDbFresh(): Promise<DbShape> {
  const stamp = cache ? await remoteStamp() : null;
  if (cache && stamp !== null && stamp === cacheStamp) {
    lastStampCheck = Date.now();
    return cache;
  }
  const checkedAt = Date.now();
  let loaded: DbShape | null = null;
  const [latest, remote, accountRows] = await Promise.all([
    stamp !== null ? Promise.resolve(stamp) : remoteStamp(),
    loadRemote(),
    loadAccountRows(),
  ]);
  if (remote) loaded = remote;
  if (!loaded) {
    for (const file of candidateFiles()) {
      try {
        const raw = await readFile(file, "utf8");
        loaded = withCollections(JSON.parse(raw) as DbShape);
        filePath = file;
        break;
      } catch {
        /* try the next location */
      }
    }
  }
  if (!loaded) loaded = await empty();
  loaded = applyAccounts(loaded, accountRows);
  cache = loaded;
  // A failed Supabase read must never be trusted as the ledger: force a fresh read next time.
  cacheStamp = remoteConfigured() && !remote ? -1 : (latest ?? 0);
  lastStampCheck = remoteConfigured() && !remote ? 0 : checkedAt;
  if (!remoteConfigured() && !remote) {
    try {
      await writeFileSafe(cache);
    } catch (error) {
      console.error("[lbpay] could not initialize the data file", error);
    }
  }
  return cache;
}

async function writeFileSafe(db: DbShape) {
  const payload = JSON.stringify(db, null, 2);
  const targets = [filePath, ...candidateFiles().filter((item) => item !== filePath)];
  let lastError: unknown;
  for (const file of targets) {
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, payload, "utf8");
      filePath = file;
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not save account data.");
}

/**
 * A request saves its whole copy, including rows it never touched. If another save
 * landed meanwhile, those untouched rows are stale: keep the newer saved version
 * so an unrelated save can't put back an old balance or un-settle a payout.
 */
export function keepNewerUntouched(db: DbShape, origin: DbShape, base: DbShape): DbShape {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const originWallets = new Map(origin.wallets.map((w) => [w.userId, w]));
  const baseWallets = new Map(base.wallets.map((w) => [w.userId, w]));
  const originTx = new Map(origin.transactions.map((tx) => [tx.id, tx]));
  const baseTx = new Map(base.transactions.map((tx) => [tx.id, tx]));
  const originUsers = new Map(origin.users.map((u) => [u.id, u]));
  const baseUsers = new Map(base.users.map((u) => [u.id, u]));
  const keepNewer = <T extends { id: string }>(mine: T[] | undefined, before: T[] | undefined, newer: T[] | undefined) => {
    if (!mine) return mine;
    const b = new Map((before || []).map((x) => [x.id, x]));
    const n = new Map((newer || []).map((x) => [x.id, x]));
    return mine.map((x) => {
      const was = b.get(x.id);
      const now = n.get(x.id);
      return was && now && same(was, x) ? now : x;
    });
  };
  return {
    ...db,
    savings: keepNewer(db.savings, origin.savings, base.savings),
    njangis: keepNewer(db.njangis, origin.njangis, base.njangis),
    wallets: db.wallets.map((w) => {
      const before = originWallets.get(w.userId);
      const newer = baseWallets.get(w.userId);
      return before && newer && before.balance === w.balance ? newer : w;
    }),
    transactions: db.transactions.map((tx) => {
      const before = originTx.get(tx.id);
      const newer = baseTx.get(tx.id);
      return before && newer && same(before, tx) ? newer : tx;
    }),
    users: db.users.map((u) => {
      const before = originUsers.get(u.id);
      const newer = baseUsers.get(u.id);
      return before && newer && same(before, u) ? newer : u;
    }),
  };
}

async function writeDb(db: DbShape) {
  // One save at a time in this process, each building on the one before.
  return serialByKey("ledger-write", () => writeDbNow(db));
}

async function writeDbNow(db: DbShape) {
  if (!remoteConfigured()) {
    cache = db;
    await writeFileSafe(db);
    return;
  }
  // If nobody else wrote since our cache was built, merge onto the cache instead of downloading it again.
  const stamp = await remoteStamp();
  const base = cache && stamp !== null && stamp === cacheStamp ? cache : await loadRemote();
  const origin = origins.get(db);
  const own = base && origin && origin !== base ? keepNewerUntouched(db, origin, base) : db;
  const merged = base ? mergeLedgers(base, own) : db;
  try {
    await persistChangedAccounts(merged, base);
    const remoteOk = await saveRemote(merged);
    if (!remoteOk) throw new Error("Could not save the account. Try again.");
  } catch (error) {
    // Unknown what landed: rebuild from Supabase on the next read.
    cache = null;
    cacheStamp = 0;
    lastStampCheck = 0;
    throw error;
  }
  cache = merged;
  cacheStamp = savedStamp;
  lastStampCheck = Date.now();
}

/**
 * Callers change what they get and then save it, so each gets its own copy:
 * a request that fails halfway must not leave half a change in the shared cache.
 */
export async function getDb() {
  if (!seeding) seeding = readDb().then(() => undefined);
  await seeding;
  const snapshot = await readDb();
  const copy = structuredClone(snapshot);
  origins.set(copy, snapshot);
  return copy;
}

export async function saveDb(db: DbShape) {
  await writeDb(db);
}

export async function findUserByEmail(email: string) {
  const needle = email.trim().toLowerCase();
  const db = await getDb();
  const user = db.users.find((u) => u.email.toLowerCase() === needle);
  if (user && !isDeletedUser(user, db.deletedUserIds)) return normalizeUser(user);
  const stored = await loadAccount(needle);
  if (!stored?.user || isDeletedUser(stored.user, db.deletedUserIds)) return null;
  if (cache) cache = applyAccounts(cache, [stored]);
  return normalizeUser(stored.user);
}

export async function findUserByHandle(handle: string) {
  const db = await getDb();
  const id = handle.replace(/^@/, "").trim().toLowerCase();
  if (!id) return null;
  const user =
    db.users.find((u) => u.lbpayId.toLowerCase() === id) ??
    db.users.find((u) => u.previousHandles?.includes(id)) ??
    null;
  return user && !isDeletedUser(user, db.deletedUserIds) ? normalizeUser(user) : null;
}

export const HANDLE_CHANGE_COOLDOWN_DAYS = 30;

/** Move a user to a new LBPay ID. The old one stays theirs, so shared links still resolve. */
export async function changeHandle(userId: string, desired: string) {
  const user = await findUserById(userId);
  if (!user) throw new Error("Account not found.");
  const next = normalizeHandle(desired);
  if (next === user.lbpayId) return user;
  if (user.handleChangedAt) {
    const wait = new Date(user.handleChangedAt).getTime() + HANDLE_CHANGE_COOLDOWN_DAYS * 86_400_000 - Date.now();
    if (wait > 0) {
      const days = Math.ceil(wait / 86_400_000);
      throw new Error(`You can change your LBPay ID again in ${days} day${days === 1 ? "" : "s"}.`);
    }
  }
  if (isReservedHandle(next)) throw new Error("Choose a different LBPay ID.");
  const owner = await findUserByHandle(next);
  const reclaimingOwn = owner?.id === userId;
  if ((owner && !reclaimingOwn) || (!reclaimingOwn && (await isHandleTaken(next, userId)))) {
    throw new Error(`@${next} is already taken.`);
  }
  const previous = Array.from(new Set([user.lbpayId, ...(user.previousHandles || [])])).filter((h) => h !== next);
  const updated: StoredUser = {
    ...user,
    lbpayId: next,
    previousHandles: previous.slice(0, 5),
    handleChangedAt: new Date().toISOString(),
  };
  await upsertUser(updated);
  return updated;
}

export async function isHandleTaken(handle: string, exceptUserId?: string) {
  const user = await findUserByHandle(handle);
  if (user && user.id !== exceptUserId) return true;
  const sb = supabaseAdmin();
  if (!sb) return false;
  const { data } = await sb.from("app_ledger").select("data").eq("id", handleRowId(handle)).maybeSingle();
  const owner = (data?.data as { userId?: string } | undefined)?.userId;
  return Boolean(owner && owner !== exceptUserId);
}

export async function nextAvailableHandle(desired: string, exceptUserId?: string) {
  const requested = normalizeHandle(desired);
  const base = handleBase(requested) || "user";
  const trailing = requested.match(/^(.*?)(\d+)$/);
  let n = trailing?.[1] && handleBase(trailing[1]) === base ? Number(trailing[2]) || 1 : 1;
  if (!Number.isFinite(n) || n < 1) n = 1;
  for (let i = 0; i < 10000; i += 1) {
    const candidate = numberedHandle(base, n);
    if (!isReservedHandle(candidate) && !(await isHandleTaken(candidate, exceptUserId))) {
      return candidate;
    }
    n += 1;
  }
  throw new Error("Could not create a unique LBPay ID.");
}

export async function findUserById(id: string) {
  const db = await getDb();
  let user = db.users.find((u) => u.id === id && !isDeletedUser(u, db.deletedUserIds)) ?? null;
  if (!user && !remoteConfigured()) {
    cache = null;
    seeding = null;
    cacheStamp = 0;
    const fresh = await getDb();
    user = fresh.users.find((u) => u.id === id && !isDeletedUser(u, fresh.deletedUserIds)) ?? null;
  }
  if (user) return normalizeUser(user);
  const rows = await loadAccountRows();
  const row = rows.find((item) => item.user.id === id);
  if (!row?.user || isDeletedUser(row.user, db.deletedUserIds)) return null;
  if (cache) cache = applyAccounts(cache, [row]);
  return normalizeUser(row.user);
}

export async function listUsers() {
  const db = await getDb();
  return db.users.filter((user) => !isDeletedUser(user, db.deletedUserIds)).map(normalizeUser);
}

export async function upsertUser(user: StoredUser) {
  const handle = normalizeHandle(user.lbpayId);
  if (!handle || isReservedHandle(handle)) {
    throw new Error("Choose a different LBPay ID.");
  }
  user.lbpayId = handle;
  const db = await getDb();
  const clash = db.users.find(
    (item) => item.lbpayId.toLowerCase() === handle && item.id !== user.id && item.email.toLowerCase() !== user.email.toLowerCase(),
  );
  if (clash) {
    throw new Error(`@${handle} is already taken.`);
  }
  const idx = db.users.findIndex((u) => u.id === user.id || u.email.toLowerCase() === user.email.toLowerCase());
  if (idx >= 0) db.users[idx] = mergePrivileges(db.users[idx], user);
  else db.users.push(normalizeUser(user));
  let wallet = db.wallets.find((w) => w.userId === user.id);
  if (!wallet) {
    wallet = { userId: user.id, balance: 0 };
    db.wallets.push(wallet);
  }
  await persistAccount(user, wallet);
  await claimHandle(user.lbpayId, user.id);
  await saveDb(db);
  return user;
}

export async function getWallet(userId: string) {
  await refundUndeliveredSpends(userId);
  const db = await getDb();
  let wallet = db.wallets.find((w) => w.userId === userId);
  if (!wallet) {
    wallet = { userId, balance: 0 };
    db.wallets.push(wallet);
    await saveDb(db);
  }
  return wallet;
}

export async function refundUndeliveredSpends(userId?: string) {
  return withLedgerLock(() => refundUndeliveredSpendsUnlocked(userId));
}

async function refundUndeliveredSpendsUnlocked(userId?: string) {
  const db = await getDb();
  let changed = false;
  const now = new Date().toISOString();
  for (const tx of [...db.transactions]) {
    if (userId && tx.userId !== userId) continue;
    if (tx.kind !== "airtime" && tx.kind !== "bill") continue;
    if (tx.status !== "success") continue;
    if (tx.rail && tx.rail !== "internal") continue;
    if (tx.meta?.refunded) continue;
    const wallet = db.wallets.find((item) => item.userId === tx.userId);
    if (!wallet) continue;
    wallet.balance += tx.amount + (tx.fee || 0);
    tx.status = "failed";
    tx.meta = { ...tx.meta, refunded: true };
    const reversal: StoredTx = {
      id: uid("TXN"),
      userId: tx.userId,
      kind: "reversal",
      amount: tx.amount,
      fee: 0,
      status: "success",
      method: "wallet",
      counterparty: tx.counterparty,
      note: "Refund because this service was not delivered",
      createdAt: now,
      rail: "internal",
      meta: { from: tx.id, refunded: true },
    };
    db.transactions.unshift(reversal);
    changed = true;
  }
  if (changed) await saveDb(db);
}

export async function listTx(userId: string) {
  const db = await getDb();
  return db.transactions
    .filter((tx) => tx.userId === userId)
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

function assertSafeLedgerAmount(amount: number) {
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
    throw new Error("Enter a whole amount in XAF.");
  }
  if (amount > 50_000_000) {
    throw new Error("Amount exceeds maximum safe ledger limit.");
  }
}

function enforceDailyCapInDb(db: DbShape, userId: string, amount: number) {
  const user = db.users.find((u) => u.id === userId);
  const cap = dailyOutboundCap(user?.kyc?.personal);
  if (!cap) return;
  const today = cameroonDay();
  const used = db.transactions
    .filter(
      (tx) =>
        tx.userId === userId &&
        outboundKinds(tx.kind) &&
        cameroonDay(tx.createdAt) === today &&
        (tx.status === "success" || tx.status === "pending"),
    )
    .reduce((sum, tx) => sum + tx.amount, 0);
  if (used + amount > cap) {
    const left = Math.max(0, cap - used);
    throw new Error(
      left
        ? `Daily limit remaining is ${formatXAF(left)}. Try a lower amount or wait until tomorrow.`
        : `Daily limit of ${formatXAF(cap)} reached. Try again tomorrow.`,
    );
  }
}

export async function recordTransfer(params: {
  from: StoredUser;
  to: StoredUser;
  amount: number;
  note?: string;
}) {
  // Locked so two transfers sent at the same moment can't both pass the balance or daily-cap check.
  return withLedgerLock(() => recordTransferUnlocked(params));
}

async function recordTransferUnlocked(params: {
  from: StoredUser;
  to: StoredUser;
  amount: number;
  note?: string;
}) {
  assertSafeLedgerAmount(params.amount);
  if (params.from.id === params.to.id) {
    throw new Error("You cannot transfer to yourself.");
  }
  const db = await getDb();
  const senderRow = db.users.find((u) => u.id === params.from.id);
  const recipientRow = db.users.find((u) => u.id === params.to.id);
  if (senderRow?.status === "frozen" || params.from.status === "frozen") {
    throw new Error("This account is frozen.");
  }
  if (recipientRow?.status === "frozen" || params.to.status === "frozen") {
    throw new Error("This recipient account cannot receive money right now.");
  }
  enforceDailyCapInDb(db, params.from.id, params.amount);
  const source = db.wallets.find((w) => w.userId === params.from.id);
  const dest = db.wallets.find((w) => w.userId === params.to.id);
  if (!source || !dest) throw new Error("Wallet missing");
  if (source.balance < params.amount) {
    const err = new Error("Insufficient wallet balance");
    throw err;
  }
  source.balance -= params.amount;
  dest.balance += params.amount;
  const now = new Date().toISOString();
  const outId = uid("TXN");
  const inId = `${outId}R`;
  const outgoing: StoredTx = {
    id: outId,
    userId: params.from.id,
    kind: "send",
    amount: params.amount,
    fee: 0,
    status: "success",
    method: "wallet",
    counterparty: `@${params.to.lbpayId}`,
    counterpartyId: params.to.id,
    note: params.note || "LBPay wallet transfer",
    createdAt: now,
    rail: "internal",
  };
  const incoming: StoredTx = {
    id: inId,
    userId: params.to.id,
    kind: "receive",
    amount: params.amount,
    fee: 0,
    status: "success",
    method: "wallet",
    counterparty: `@${params.from.lbpayId}`,
    counterpartyId: params.from.id,
    note: params.note || "LBPay wallet transfer",
    createdAt: now,
    rail: "internal",
  };
  db.transactions.unshift(outgoing, incoming);
  await saveDb(db);
  await emitPush((mod) => mod.pushForTransaction(incoming));
  return { outgoing, incoming, sourceBalance: source.balance };
}

export async function recordLedgerMove(params: {
  userId: string;
  amount: number;
  direction: "credit" | "debit";
  kind: TransactionKind;
  method: PaymentMethod;
  counterparty: string;
  note?: string;
  status?: TransactionStatus;
  rail?: StoredTx["rail"];
  railRef?: string;
  fee?: number;
  meta?: StoredTx["meta"];
}) {
  const result = await withLedgerLock(() => recordLedgerMoveUnlocked(params));
  if (result.isNew && result.tx.status !== "pending" && (result.tx.kind === "collection" || result.tx.kind === "payout")) {
    await emitWebhooks((mod) => mod.dispatchWebhooksForTx(result.tx));
  }
  return { tx: result.tx, balance: result.balance };
}

async function recordLedgerMoveUnlocked(params: {
  userId: string;
  amount: number;
  direction: "credit" | "debit";
  kind: TransactionKind;
  method: PaymentMethod;
  counterparty: string;
  note?: string;
  status?: TransactionStatus;
  rail?: StoredTx["rail"];
  railRef?: string;
  fee?: number;
  meta?: StoredTx["meta"];
}) {
  assertSafeLedgerAmount(params.amount);
  if (params.railRef) {
    const existing = await findTxByRailRef(params.railRef);
    if (existing && existing.userId === params.userId && existing.kind === params.kind) {
      const wallet = (await getDb()).wallets.find((w) => w.userId === params.userId);
      return { tx: existing, balance: wallet?.balance ?? 0, isNew: false as const };
    }
  }
  const db = await getDb();
  if (params.direction === "debit" && outboundKinds(params.kind)) {
    enforceDailyCapInDb(db, params.userId, params.amount);
  }
  const wallet = db.wallets.find((w) => w.userId === params.userId);
  if (!wallet) throw new Error("Wallet missing");
  const status = params.status ?? "success";
  const fee = Math.max(0, Math.round(params.fee || 0));
  const debitTotal = params.amount + (params.direction === "debit" ? fee : 0);
  const applyNow =
    params.direction === "debit" || (params.direction === "credit" && status === "success");
  if (params.direction === "debit" && wallet.balance < debitTotal) {
    throw new Error("Insufficient wallet balance");
  }
  if (applyNow) {
    wallet.balance += params.direction === "credit" ? params.amount : -debitTotal;
  }
  const tx: StoredTx = {
    id: uid("TXN"),
    userId: params.userId,
    kind: params.kind,
    amount: params.amount,
    fee,
    status,
    method: params.method,
    counterparty: params.counterparty,
    note: params.note,
    createdAt: new Date().toISOString(),
    rail: params.rail,
    railRef: params.railRef,
    meta: {
      ...params.meta,
      ...(params.direction === "credit" && applyNow ? { creditApplied: true } : {}),
    },
  };
  db.transactions.unshift(tx);
  await saveDb(db);
  if (status !== "pending") await emitPush((mod) => mod.pushForTransaction(tx));
  return { tx, balance: wallet.balance, isNew: true as const };
}

export function resetOtpKey(email: string) {
  return `reset:${normalizeOtpKey(email)}`;
}

export function pinResetOtpKey(email: string) {
  return `pinreset:${normalizeOtpKey(email)}`;
}

export function adminOtpKey(email: string) {
  return `admin:${normalizeOtpKey(email)}`;
}

function normalizeOtpKey(email: string) {
  return email.trim().toLowerCase();
}

function recentSends(otp?: StoredOtp | null) {
  return (otp?.sends || []).filter((at) => at > Date.now() - HOUR_MS);
}

/** Throws OtpThrottleError after OTP_SENDS_PER_HOUR codes for one key in an hour. */
export async function saveOtp(otp: StoredOtp) {
  const email = normalizeOtpKey(otp.email);
  const db = await getDb();
  const previous = db.otps.find((item) => normalizeOtpKey(item.email) === email);
  const sends = recentSends(previous);
  if (sends.length >= OTP_SENDS_PER_HOUR) {
    throw new OtpThrottleError("Too many codes requested. Wait an hour, then try again.");
  }
  // Keep expired records while their send history still counts toward the limit.
  db.otps = db.otps.filter(
    (item) => normalizeOtpKey(item.email) !== email && (item.exp > Date.now() || recentSends(item).length > 0),
  );
  db.otps.push({ ...otp, email, sends: [...sends, Date.now()] });
  await saveDb(db);
}

export async function takeOtp(email: string) {
  const key = normalizeOtpKey(email);
  const db = await getDb();
  return db.otps.find((item) => normalizeOtpKey(item.email) === key) ?? null;
}

export type OtpAttempt =
  | { state: "missing" | "expired" | "locked" | "ok" }
  | { state: "wrong"; left: number };

/** Check a code once, serialized per key so parallel guesses can't outrun the 5-try limit. */
export async function attemptOtp(email: string, code: string): Promise<OtpAttempt> {
  const key = normalizeOtpKey(email);
  return serialByKey(`otp:${key}`, async () => {
    const record = await takeOtp(key);
    if (!record) return { state: "missing" };
    if (record.exp < Date.now()) return { state: "expired" };
    if (record.attempts >= 5) return { state: "locked" };
    if (!(await verifySecret(code, record.hash))) {
      const updated = await bumpOtpAttempt(key);
      return { state: "wrong", left: Math.max(0, 5 - (updated?.attempts || 5)) };
    }
    await clearOtp(key);
    return { state: "ok" };
  });
}

export async function bumpOtpAttempt(email: string) {
  const key = normalizeOtpKey(email);
  const db = await getDb();
  const otp = db.otps.find((item) => normalizeOtpKey(item.email) === key);
  if (otp) otp.attempts += 1;
  await saveDb(db);
  return otp;
}

export async function clearOtp(email: string) {
  const key = normalizeOtpKey(email);
  const db = await getDb();
  db.otps = db.otps.filter((item) => normalizeOtpKey(item.email) !== key);
  await saveDb(db);
}

export async function settleRailTx(railRef: string, status: TransactionStatus) {
  const result = await withLedgerLock(() => settleRailTxUnlocked(railRef, status));
  if (
    result.ok &&
    !("noop" in result && result.noop) &&
    (result.tx.kind === "collection" || result.tx.kind === "payout")
  ) {
    await emitWebhooks((mod) => mod.dispatchWebhooksForTx(result.tx));
  }
  return result;
}

async function settleRailTxUnlocked(railRef: string, status: TransactionStatus) {
  const db = await getDb();
  const tx = db.transactions.find(
    (item) =>
      item.id === railRef ||
      item.railRef === railRef ||
      item.meta?.payoutRef === railRef ||
      item.meta?.payToken === railRef,
  );
  if (!tx) return { ok: false as const, reason: "not_found" };
  const wallet = db.wallets.find((item) => item.userId === tx.userId);
  if (!wallet) throw new Error("Wallet missing");
  const applied = applyRailSettlement(tx, wallet, status);
  if (applied.noop) {
    return { ok: true as const, noop: true, tx, balance: wallet.balance };
  }
  if (applied.credited && tx.kind === "collection" && tx.meta?.linkSlug) {
    const link = db.links.find((item) => item.slug === tx.meta?.linkSlug);
    if (link) {
      link.collected += tx.amount;
      link.payments += 1;
    }
  }
  await saveDb(db);
  await emitPush((mod) => mod.pushForTransaction(tx));
  return { ok: true as const, tx, balance: wallet.balance, credited: applied.credited };
}

export async function listAllTx() {
  const db = await getDb();
  return [...db.transactions].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export async function findTxById(id: string) {
  const db = await getDb();
  return db.transactions.find((tx) => tx.id === id) ?? null;
}

export async function deleteTx(id: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const tx = db.transactions.find((item) => item.id === id);
    if (!tx) return null;
    if (tx.status === "pending") throw new Error("Settle this transaction before deleting it.");
    db.transactions = db.transactions.filter((item) => item.id !== id);
    db.deletedTransactionIds = uniqueIds([db.deletedTransactionIds, [id]]);
    await saveDb(db);
    return tx;
  });
}

const NON_REVERSIBLE_KINDS = new Set<string>([
  "reversal",
  "cross_network",
  "savings_in",
  "savings_out",
  "penalty",
  "njangi_pay",
  "njangi_payout",
]);

const OUTBOUND_REVERSAL_KINDS = new Set<string>([
  "send",
  "withdraw",
  "airtime",
  "data",
  "bill",
  "payout",
  "international",
  "shop_slots",
]);

/**
 * Atomically reverses a completed transaction once under the ledger lock.
 * Prevents double-reversal, reversing failed/pending rows, reversing non-wallet
 * quick transfers, or crediting a sender when the P2P recipient lacks balance.
 */
export async function reverseTransaction(id: string, reason: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const tx = db.transactions.find((item) => item.id === id);
    if (!tx) throw new Error("Transaction not found.");
    if (tx.status !== "success") {
      throw new Error("Only completed (paid) transactions can be reversed.");
    }
    if (tx.meta?.refunded) {
      throw new Error("This transaction has already been reversed.");
    }
    if (NON_REVERSIBLE_KINDS.has(tx.kind)) {
      throw new Error(`Transactions of kind "${tx.kind}" cannot be reversed directly.`);
    }

    const wallet = db.wallets.find((w) => w.userId === tx.userId);
    if (!wallet) throw new Error("Wallet owner missing.");

    const isOut = OUTBOUND_REVERSAL_KINDS.has(tx.kind);
    const now = new Date().toISOString();

    // For P2P transfers, locate the paired leg and require the recipient wallet to cover the reversal.
    if (tx.counterpartyId && (tx.kind === "send" || tx.kind === "receive")) {
      const peerWallet = db.wallets.find((w) => w.userId === tx.counterpartyId);
      if (!peerWallet) throw new Error("Counterparty wallet missing.");
      const debitWallet = isOut ? peerWallet : wallet;
      const creditWallet = isOut ? wallet : peerWallet;
      if (debitWallet.balance < tx.amount) {
        throw new Error("Recipient no longer has enough wallet balance to reverse this transfer.");
      }

      const pairedId = tx.id.endsWith("R") ? tx.id.slice(0, -1) : `${tx.id}R`;
      const pairedTx = db.transactions.find((item) => item.id === pairedId);
      if (pairedTx?.meta?.refunded || (pairedTx && pairedTx.status !== "success")) {
        throw new Error("The paired leg of this transfer was already reversed.");
      }

      debitWallet.balance -= tx.amount;
      creditWallet.balance += tx.amount;

      tx.status = "cancelled";
      tx.note = `${tx.note || ""} · reversed: ${reason}`.trim();
      tx.meta = { ...tx.meta, refunded: true };

      if (pairedTx) {
        pairedTx.status = "cancelled";
        pairedTx.note = `${pairedTx.note || ""} · reversed: ${reason}`.trim();
        pairedTx.meta = { ...pairedTx.meta, refunded: true };
      }

      const user = db.users.find((u) => u.id === tx.userId);
      const peerUser = db.users.find((u) => u.id === tx.counterpartyId);
      db.transactions.unshift(
        {
          id: uid("TXN"),
          userId: tx.userId,
          kind: "reversal",
          amount: tx.amount,
          fee: 0,
          status: "success",
          method: "wallet",
          counterparty: tx.counterparty,
          note: `Reversal of ${tx.id}: ${reason}`,
          createdAt: now,
          rail: "internal",
          meta: { from: tx.id, refunded: true },
        },
        {
          id: uid("TXN"),
          userId: tx.counterpartyId,
          kind: "reversal",
          amount: tx.amount,
          fee: 0,
          status: "success",
          method: "wallet",
          counterparty: user ? `@${user.lbpayId}` : peerUser?.lbpayId || "LBPay",
          note: `Counterparty reversal of ${tx.id}: ${reason}`,
          createdAt: now,
          rail: "internal",
          meta: { from: pairedTx?.id || tx.id, refunded: true },
        },
      );
      await saveDb(db);
      return { tx, balance: wallet.balance };
    }

    if (!isOut && wallet.balance < tx.amount) {
      throw new Error("Wallet does not hold enough balance to debit this reversal.");
    }

    const creditBack = isOut ? tx.amount + (tx.fee || 0) : -tx.amount;
    wallet.balance += creditBack;
    tx.status = "cancelled";
    tx.note = `${tx.note || ""} · reversed: ${reason}`.trim();
    tx.meta = { ...tx.meta, refunded: true };

    db.transactions.unshift({
      id: uid("TXN"),
      userId: tx.userId,
      kind: "reversal",
      amount: isOut ? tx.amount + (tx.fee || 0) : tx.amount,
      fee: 0,
      status: "success",
      method: tx.method,
      counterparty: tx.counterparty,
      note: `Reversal of ${tx.id}: ${reason}`,
      createdAt: now,
      rail: "internal",
      meta: { from: tx.id, refunded: true },
    });

    await saveDb(db);
    return { tx, balance: wallet.balance };
  });
}

export async function findTxByRailRef(railRef: string) {
  const db = await getDb();
  return (
    db.transactions.find(
      (tx) =>
        tx.id === railRef ||
        tx.railRef === railRef ||
        tx.meta?.payoutRef === railRef ||
        tx.meta?.payToken === railRef,
    ) ?? null
  );
}

export async function patchTx(id: string, patch: Partial<StoredTx>) {
  // Locked so a patch built from a stale read can't undo a settlement that landed meanwhile.
  return withLedgerLock(() => patchTxUnlocked(id, patch));
}

async function patchTxUnlocked(id: string, patch: Partial<StoredTx>) {
  const db = await getDb();
  const tx = db.transactions.find((item) => item.id === id);
  if (!tx) throw new Error("Transaction not found");
  Object.assign(tx, patch);
  await saveDb(db);
  return tx;
}

export async function writeAudit(entry: Omit<AuditEntry, "id" | "createdAt"> & { id?: string }) {
  const db = await getDb();
  const row: AuditEntry = {
    id: entry.id || uid("aud"),
    actorId: entry.actorId,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    note: entry.note,
    meta: entry.meta,
    createdAt: new Date().toISOString(),
  };
  db.audit.unshift(row);
  await saveDb(db);
  return row;
}

export async function listAudit() {
  const db = await getDb();
  return db.audit;
}

export async function listKyc(status?: KycApplication["status"]) {
  const db = await getDb();
  return status ? db.kyc.filter((item) => item.status === status) : db.kyc;
}

export async function listKycForUser(userId: string) {
  const db = await getDb();
  return db.kyc.filter((item) => item.userId === userId);
}

export async function createKyc(app: Omit<KycApplication, "id" | "createdAt" | "status"> & { status?: KycApplication["status"] }) {
  const db = await getDb();
  const row: KycApplication = {
    ...app,
    id: uid("kyc"),
    status: app.status ?? "pending",
    createdAt: new Date().toISOString(),
  };
  db.kyc.unshift(row);
  await saveDb(db);
  return row;
}

export async function saveKyc(app: KycApplication) {
  const db = await getDb();
  const idx = db.kyc.findIndex((item) => item.id === app.id);
  if (idx >= 0) db.kyc[idx] = app;
  else db.kyc.unshift(app);
  await saveDb(db);
  return app;
}

export async function reviewKycApplication(input: {
  app: KycApplication;
  decision: "approved" | "rejected";
  note: string;
  reviewerId: string;
}) {
  const db = await getDb();
  const reviewed: KycApplication = {
    ...input.app,
    status: input.decision,
    reviewNote: input.note,
    reviewedAt: new Date().toISOString(),
    reviewedBy: input.reviewerId,
  };
  const appIdx = db.kyc.findIndex((item) => item.id === reviewed.id);
  if (appIdx >= 0) db.kyc[appIdx] = reviewed;
  else db.kyc.unshift(reviewed);

  const userIdx = db.users.findIndex((item) => item.id === reviewed.userId);
  let user = userIdx >= 0 ? normalizeUser(db.users[userIdx]) : await findUserById(reviewed.userId);
  if (!user) throw new Error("User missing.");

  user.kyc = { ...defaultKyc(), ...user.kyc };
  if (input.decision === "approved") {
    if (reviewed.track === "badge") {
      user.verifiedBadge = "verified";
    } else {
      user.kyc = { ...user.kyc, [reviewed.track]: "verified" };
      if (reviewed.track === "personal") user.kycStatus = "verified";
      if (reviewed.track === "business") {
        if (!user.roles.includes("business")) user.roles.push("business");
        user.businessName = reviewed.businessName || user.businessName;
        user.businessKind = reviewed.businessKind || user.businessKind;
      }
      if (reviewed.track === "developer" && !user.roles.includes("developer")) {
        user.roles.push("developer");
      }
    }
  } else {
    if (reviewed.track === "badge") user.verifiedBadge = "rejected";
    else user.kyc = { ...user.kyc, [reviewed.track]: "rejected" };
  }
  user = normalizeUser(user);

  if (userIdx >= 0) db.users[userIdx] = user;
  else db.users.push(user);

  const wallet = db.wallets.find((item) => item.userId === user.id);
  await persistAccount(user, wallet);
  await saveDb(db);
  return { application: reviewed, user };
}

export async function findKycById(id: string) {
  const db = await getDb();
  return db.kyc.find((item) => item.id === id) ?? null;
}

export async function listKeys(userId: string) {
  const db = await getDb();
  return db.keys.filter((item) => item.userId === userId && !item.revokedAt);
}

export async function addApiKey(key: StoredApiKey) {
  const db = await getDb();
  db.keys.unshift(key);
  await saveDb(db);
  return key;
}

export async function regenerateApiKey(
  userId: string,
  env: "sandbox" | "live",
  issued: { publicKey: string; secretHash: string; secretMasked: string },
) {
  const db = await getDb();
  const owned = db.keys.filter((item) => item.userId === userId && item.env === env);
  const current =
    owned.find((item) => !item.revokedAt) ||
    [...owned].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))[0];
  if (current) {
    current.publicKey = issued.publicKey;
    current.secretHash = issued.secretHash;
    current.secretMasked = issued.secretMasked;
    current.createdAt = new Date().toISOString();
    delete current.revokedAt;
    await saveDb(db);
    return current;
  }
  const created: StoredApiKey = {
    id: uid("key"),
    userId,
    env,
    publicKey: issued.publicKey,
    secretHash: issued.secretHash,
    secretMasked: issued.secretMasked,
    createdAt: new Date().toISOString(),
  };
  db.keys.unshift(created);
  await saveDb(db);
  return created;
}

export async function revokeApiKey(id: string, userId: string) {
  const db = await getDb();
  const key = db.keys.find((item) => item.id === id && item.userId === userId);
  if (key) key.revokedAt = new Date().toISOString();
  await saveDb(db);
  return key ?? null;
}

export async function findKeyBySecret(secret: string) {
  const db = await getDb();
  for (const key of db.keys) {
    if (key.revokedAt) continue;
    if (await verifySecret(secret, key.secretHash)) return key;
  }
  return null;
}

function normalizeStoredLink(link: StoredLink): StoredLink {
  const imageUrl = typeof link.imageUrl === "string" ? link.imageUrl.trim() : "";
  const safeUrl = isSafeProductImageUrl(imageUrl) ? imageUrl : undefined;
  const imagePublicId =
    (typeof link.imagePublicId === "string" && link.imagePublicId.trim()) || cloudinaryPublicId(safeUrl) || undefined;
  const description =
    typeof link.description === "string"
      ? link.description.trim().slice(0, PRODUCT_DESCRIPTION_MAX) || undefined
      : undefined;
  const amount = link.amount && link.amount > 0 ? link.amount : null;
  const compareAt =
    amount && link.compareAtAmount && link.compareAtAmount > amount ? Math.round(link.compareAtAmount) : undefined;
  return {
    ...link,
    amount,
    compareAtAmount: compareAt ?? null,
    description,
    template: normalizeLinkTemplate(link.template),
    imageUrl: safeUrl,
    imagePublicId,
  };
}

function linkImageRef(link: Pick<StoredLink, "imagePublicId" | "imageUrl">) {
  return link.imagePublicId || link.imageUrl || "";
}

async function removeLinkImage(ref: string | undefined) {
  if (!ref) return;
  try {
    const { deleteCloudinaryImage } = await import("@/lib/server/cloudinary");
    await deleteCloudinaryImage(ref);
  } catch (error) {
    console.error("[lbpay] could not delete payment-link image", error);
  }
}

function activeLinks(db: DbShape) {
  return (db.links || []).filter(
    (item) => !isDeletedLinkId(db.deletedLinkIds, item.id) && !isDeletedLinkId(db.deletedLinkIds, item.slug),
  );
}

function findLinkIndex(db: DbShape, idOrSlug: string) {
  if (isDeletedLinkId(db.deletedLinkIds, idOrSlug)) return -1;
  return db.links.findIndex(
    (item) =>
      (item.id === idOrSlug || item.slug === idOrSlug) &&
      !isDeletedLinkId(db.deletedLinkIds, item.id) &&
      !isDeletedLinkId(db.deletedLinkIds, item.slug),
  );
}

export async function addLink(link: StoredLink) {
  const db = await getDb();
  const owner = db.users.find((item) => item.id === link.userId);
  const used = activeLinks(db).filter((item) => item.userId === link.userId).length;
  const limit = shopSlotLimit(owner?.extraLinkPacks);
  if (used >= limit) {
    throw Object.assign(new Error(shopSlotLimitMessage(limit)), { code: "SHOP_SLOT_LIMIT" });
  }
  const stored = normalizeStoredLink(link);
  db.links.unshift(stored);
  await saveDb(db);
  return stored;
}

export async function listLinks(userId: string) {
  const db = await getDb();
  return activeLinks(db)
    .filter((item) => item.userId === userId)
    .map(normalizeStoredLink);
}

export async function shopQuotaFor(userId: string) {
  const db = await getDb();
  const user = db.users.find((item) => item.id === userId);
  const used = activeLinks(db).filter((item) => item.userId === userId).length;
  return shopSlotState(used, user?.extraLinkPacks);
}

export async function buyShopSlotPack(userId: string) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const user = db.users.find((item) => item.id === userId);
    const wallet = db.wallets.find((item) => item.userId === userId);
    if (!user || !wallet) throw new Error("Wallet missing");
    if (wallet.balance < SHOP_LIMITS.packPrice) {
      throw new Error(`You need ${SHOP_LIMITS.packPrice.toLocaleString("fr-FR")} XAF in your wallet to add ${SHOP_LIMITS.packSize} more product slots.`);
    }
    wallet.balance -= SHOP_LIMITS.packPrice;
    user.extraLinkPacks = (user.extraLinkPacks || 0) + 1;
    const tx: StoredTx = {
      id: uid("TXN"),
      userId,
      kind: "shop_slots",
      amount: SHOP_LIMITS.packPrice,
      fee: 0,
      status: "success",
      method: "wallet",
      counterparty: "LBPay",
      note: `${SHOP_LIMITS.packSize} extra product slots`,
      createdAt: new Date().toISOString(),
      rail: "internal",
    };
    db.transactions.unshift(tx);
    await saveDb(db);
    await emitPush((mod) => mod.pushForTransaction(tx));
    const used = activeLinks(db).filter((item) => item.userId === userId).length;
    return {
      extraLinkPacks: user.extraLinkPacks,
      quota: shopSlotState(used, user.extraLinkPacks),
      balance: wallet.balance,
      tx,
    };
  });
}

export async function updateLink(userId: string, idOrSlug: string, changes: Partial<StoredLink>) {
  const db = await getDb();
  const idx = findLinkIndex(db, idOrSlug);
  if (idx === -1) throw new Error("Payment link not found.");
  const link = db.links[idx];
  if (link.userId !== userId) throw new Error("Not authorized");
  const previousImage = linkImageRef(link);
  const next: StoredLink = { ...link };
  if (typeof changes.title === "string") next.title = changes.title;
  if ("amount" in changes) next.amount = changes.amount ?? null;
  if ("compareAtAmount" in changes) next.compareAtAmount = changes.compareAtAmount ?? null;
  if ("description" in changes) next.description = changes.description;
  if ("imageUrl" in changes) next.imageUrl = changes.imageUrl;
  if ("imagePublicId" in changes) next.imagePublicId = changes.imagePublicId;
  else if ("imageUrl" in changes) next.imagePublicId = cloudinaryPublicId(changes.imageUrl) || undefined;
  if (changes.template) next.template = changes.template;
  if (changes.status) next.status = changes.status;
  const patched = normalizeStoredLink(next);
  db.links[idx] = patched;
  await saveDb(db);
  const nextImage = linkImageRef(patched);
  if (previousImage && previousImage !== nextImage && previousImage !== patched.imageUrl) {
    await removeLinkImage(previousImage);
  }
  return patched;
}

export async function deleteLink(userId: string, idOrSlug: string) {
  const db = await getDb();
  const idx = findLinkIndex(db, idOrSlug);
  if (idx === -1) throw new Error("Payment link not found.");
  const link = db.links[idx];
  if (link.userId !== userId) throw new Error("Not authorized");

  const imageRef = linkImageRef(link);
  db.links.splice(idx, 1);
  db.deletedLinkIds = uniqueIds([db.deletedLinkIds, [link.id, link.slug]]);
  await saveDb(db);
  return { ok: true as const, imageRef };
}

export async function findLinkBySlug(slug: string) {
  const db = await getDb();
  const link = activeLinks(db).find((item) => item.slug === slug) ?? null;
  return link ? normalizeStoredLink(link) : null;
}

export async function findLinkByIdOrSlug(value: string) {
  const db = await getDb();
  const link = activeLinks(db).find((item) => item.id === value || item.slug === value) ?? null;
  return link ? normalizeStoredLink(link) : null;
}

export async function recordLinkPayment(slug: string | undefined, amount: number) {
  if (!slug || !amount) return;
  const db = await getDb();
  const idx = findLinkIndex(db, slug);
  if (idx === -1) return;
  const link = db.links[idx];
  link.collected += amount;
  link.payments += 1;
  await saveDb(db);
}

export function issueWebhookSecret() {
  return `whsec_${randomToken(24)}`;
}

export async function listWebhooks(userId: string) {
  const db = await getDb();
  const deleted = new Set(db.deletedWebhookIds || []);
  let backfilled = false;
  const hooks = db.webhooks.filter((item) => item.userId === userId && !deleted.has(item.id));
  for (const hook of hooks) {
    if (!hook.secret) {
      hook.secret = issueWebhookSecret();
      backfilled = true;
    }
  }
  if (backfilled) await saveDb(db);
  return hooks;
}

export async function findWebhookById(userId: string, id: string) {
  const hooks = await listWebhooks(userId);
  return hooks.find((item) => item.id === id) ?? null;
}

export async function addWebhook(hook: StoredWebhook) {
  const db = await getDb();
  const stored: StoredWebhook = {
    ...hook,
    secret: hook.secret || issueWebhookSecret(),
    createdAt: hook.createdAt || new Date().toISOString(),
  };
  db.webhooks.unshift(stored);
  await saveDb(db);
  return stored;
}

export async function deleteWebhook(userId: string, id: string) {
  const db = await getDb();
  const targetId = String(id || "").trim();
  const idx = db.webhooks.findIndex((item) => item.id === targetId && item.userId === userId);
  if (idx === -1) return null;
  const [removed] = db.webhooks.splice(idx, 1);
  db.deletedWebhookIds = uniqueIds([db.deletedWebhookIds, [targetId]]);
  await saveDb(db);
  return removed;
}

export async function recordWebhookDelivery(delivery: StoredWebhookDelivery) {
  const db = await getDb();
  db.webhookDeliveries = [delivery, ...(db.webhookDeliveries || [])].slice(0, 200);
  await saveDb(db);
  return delivery;
}

export async function listWebhookDeliveries(userId: string, limit = 30) {
  const db = await getDb();
  return (db.webhookDeliveries || [])
    .filter((item) => item.userId === userId)
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, limit);
}

export async function addLog(log: StoredLog) {
  const db = await getDb();
  db.logs.unshift(log);
  db.logs = db.logs.slice(0, 400);
  await saveDb(db);
  return log;
}

export async function listLogs(userId: string) {
  const db = await getDb();
  return db.logs.filter((item) => item.userId === userId);
}

export async function grantRole(user: StoredUser, role: AccountKind) {
  if (!user.roles.includes(role)) user.roles.push(role);
  user.rolesUpdatedAt = new Date().toISOString();
  return upsertUser(user);
}

export function anonymizeUserForDeletion(user: StoredUser): StoredUser {
  const suffix = user.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6) || "user";
  const cleaned: StoredUser = {
    ...user,
    name: "Deleted user",
    lbpayId: `deleted${suffix}`,
    email: `deleted-${suffix}@lbpay.local`,
    phone: "",
    avatar: "",
    passwordHash: `deleted:${user.id}`,
    pinHash: null,
    emailVerified: false,
    kycStatus: "unverified",
    verifiedBadge: "unverified",
    roles: ["personal"],
    status: "frozen",
    kyc: defaultKyc(),
    businessName: undefined,
    businessKind: undefined,
  };
  return normalizeUser(cleaned);
}

function isDeletedUser(user: StoredUser, deletedUserIds: string[] = []) {
  return deletedUserIds.includes(user.id) || user.passwordHash === `deleted:${user.id}`;
}

export async function purgeAnonymizedAccounts() {
  const db = await getDb();
  const ids = db.users.filter((user) => isDeletedUser(user, db.deletedUserIds)).map((user) => user.id);
  for (const id of ids) await deleteAccountForUser(id);
  return ids.length;
}

export async function deleteAccountForUser(userId: string, options: { requireEmptyWallet?: boolean } = {}) {
  return withLedgerLock(async () => {
    const db = await getDb();
    const idx = db.users.findIndex((item) => item.id === userId);
    if (idx === -1) return null;
    if (options.requireEmptyWallet) {
      if ((db.wallets.find((item) => item.userId === userId)?.balance ?? 0) !== 0) {
        throw new Error("This account still has money in its wallet. Resolve the balance before deleting it.");
      }
      if (db.transactions.some((item) => item.userId === userId && item.status === "pending")) {
        throw new Error("This account has a pending transaction. Settle it before deleting the account.");
      }
    }

    const user = db.users[idx];
    const transactionIds = db.transactions.filter((item) => item.userId === userId).map((item) => item.id);
    db.users.splice(idx, 1);
    db.wallets = db.wallets.filter((item) => item.userId !== userId);
    db.transactions = db.transactions.filter((item) => item.userId !== userId);
    db.deletedTransactionIds = uniqueIds([db.deletedTransactionIds, transactionIds]);
    db.deletedUserIds = uniqueIds([db.deletedUserIds, [userId]]);
    db.kyc = db.kyc.filter((item) => item.userId !== userId);
    db.keys = db.keys.filter((item) => item.userId !== userId);
    db.webhooks = db.webhooks.filter((item) => item.userId !== userId);
    db.webhookDeliveries = (db.webhookDeliveries || []).filter((item) => item.userId !== userId);
    db.links = db.links.filter((item) => item.userId !== userId);
    db.savings = (db.savings || []).filter((item) => item.userId !== userId);
    db.reviews = (db.reviews || []).filter((item) => item.userId !== userId);
    db.pushSubscriptions = (db.pushSubscriptions || []).filter((item) => item.userId !== userId);
    db.supportThreads = (db.supportThreads || []).filter((item) => item.userId !== userId);
    db.supportMessages = (db.supportMessages || []).filter((item) => item.authorId !== userId);
    db.logs = db.logs.filter((item) => item.userId !== userId);

    await saveDb(db);
    return user;
  });
}

export async function revokeRole(user: StoredUser, role: AccountKind) {
  if (role === "personal") return user;
  user.roles = user.roles.filter((item) => item !== role);
  if (role === "admin") user.adminScopes = undefined;
  user.rolesUpdatedAt = new Date().toISOString();
  return upsertUser(user);
}

export function publicUser(user: StoredUser) {
  const normalized = normalizeUser(user);
  return {
    id: normalized.id,
    name: normalized.name,
    lbpayId: normalized.lbpayId,
    email: normalized.email,
    phone: normalized.phone,
    avatar: normalized.avatar,
    kycStatus: normalized.kyc.personal,
    verifiedBadge: normalized.verifiedBadge ?? "unverified",
    emailVerified: normalized.emailVerified,
    pinSet: Boolean(normalized.pinHash),
    roles: normalized.roles,
    status: normalized.status,
    kyc: normalized.kyc,
    businessName: normalized.businessName || "",
    businessKind: normalized.businessKind,
  };
}

export async function getVapidKeys() {
  const db = await getDb();
  if (db.vapid?.publicKey && db.vapid?.privateKey) return db.vapid;
  return null;
}

export async function saveVapidKeys(keys: { publicKey: string; privateKey: string }) {
  const db = await getDb();
  db.vapid = keys;
  await saveDb(db);
  return keys;
}

async function emitPush(run: (mod: typeof import("./push")) => Promise<unknown>) {
  try {
    const mod = await import("./push");
    await run(mod);
  } catch (error) {
    console.error("[lbpay] push failed", error);
  }
}

async function emitWebhooks(run: (mod: typeof import("./webhooks")) => Promise<unknown>) {
  try {
    const mod = await import("./webhooks");
    await run(mod);
  } catch (error) {
    console.error("[lbpay] webhook dispatch failed", error);
  }
}

export async function savePushSubscription(row: StoredPushSubscription) {
  const db = await getDb();
  db.pushSubscriptions = (db.pushSubscriptions || []).filter((item) => item.endpoint !== row.endpoint);
  const existing = db.pushSubscriptions.filter((item) => item.userId === row.userId);
  if (existing.length >= 8) {
    const drop = existing
      .slice()
      .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
      .slice(0, existing.length - 7);
    const dropEnds = new Set(drop.map((item) => item.endpoint));
    db.pushSubscriptions = db.pushSubscriptions.filter((item) => !dropEnds.has(item.endpoint));
  }
  db.pushSubscriptions.push(row);
  await saveDb(db);
}

export async function listPushSubscriptions(userId: string) {
  const db = await getDb();
  return (db.pushSubscriptions || []).filter((item) => item.userId === userId);
}

export async function deletePushSubscription(userId: string, endpoint?: string) {
  const db = await getDb();
  db.pushSubscriptions = (db.pushSubscriptions || []).filter((item) => {
    if (item.userId !== userId) return true;
    if (!endpoint) return false;
    return item.endpoint !== endpoint;
  });
  await saveDb(db);
}

export async function removePushEndpoint(endpoint: string) {
  const db = await getDb();
  db.pushSubscriptions = (db.pushSubscriptions || []).filter((item) => item.endpoint !== endpoint);
  await saveDb(db);
}

function clampRating(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(5, Math.max(1, Math.round(value)));
}

export function sanitizeReviewBody(raw: string) {
  return raw.replace(/\s+/g, " ").trim();
}

export async function findReviewByUser(userId: string) {
  const db = await getDb();
  return (db.reviews || []).find((item) => item.userId === userId) || null;
}

export async function upsertReview(userId: string, input: { rating: number; body: string }) {
  const rating = clampRating(input.rating);
  const body = sanitizeReviewBody(input.body);
  if (rating < 1) throw new Error("Pick a star rating.");
  if (body.length < 12) throw new Error("Write a little more so people can understand.");
  if (body.length > 320) throw new Error("Keep the review under 320 characters.");

  const db = await getDb();
  const now = new Date().toISOString();
  const existing = (db.reviews || []).find((item) => item.userId === userId);
  if (existing) {
    existing.rating = rating;
    existing.body = body;
    existing.updatedAt = now;
    await saveDb(db);
    return existing;
  }
  const review: StoredReview = {
    id: uid("rev"),
    userId,
    rating,
    body,
    createdAt: now,
    updatedAt: now,
  };
  db.reviews = [...(db.reviews || []), review];
  await saveDb(db);
  return review;
}

export async function listPublicReviews(): Promise<PublicReview[]> {
  const db = await getDb();
  const rows = [...(db.reviews || [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (rows.length <= 1) return [];
  const users = new Map(db.users.map((user) => [user.id, user]));
  return rows
    .map((row) => {
      const user = users.get(row.userId);
      if (!user || user.status === "frozen") return null;
      return {
        id: row.id,
        name: user.name,
        avatar: resolveAvatar(user.avatar),
        rating: row.rating,
        body: row.body,
        createdAt: row.createdAt,
      };
    })
    .filter((item): item is PublicReview => Boolean(item))
    .slice(0, 9);
}



/**
 * One consistent read for the admin console. Admin routes used to call
 * getWallet per user, and every read reloads the whole ledger from storage,
 * so a page cost two full loads per user. This costs one.
 */
export async function adminSnapshot() {
  const db = await getDb();
  return {
    users: db.users.filter((user) => !isDeletedUser(user, db.deletedUserIds)).map(normalizeUser),
    balances: new Map(db.wallets.map((w) => [w.userId, w.balance] as const)),
    transactions: [...db.transactions].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)),
    kyc: db.kyc,
    savings: db.savings || [],
    audit: db.audit,
  };
}

/* ------------------------------------------------------------------ */
/* Admin invites                                                       */
/* ------------------------------------------------------------------ */

export async function listAdminInvites() {
  const db = await getDb();
  return [...(db.adminInvites || [])].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export async function saveAdminInvite(invite: AdminInvite) {
  const db = await getDb();
  const email = invite.email.trim().toLowerCase();
  db.adminInvites = [{ ...invite, email }, ...(db.adminInvites || []).filter((i) => i.email !== email)];
  await saveDb(db);
}

export async function removeAdminInvite(email: string) {
  const db = await getDb();
  const before = (db.adminInvites || []).length;
  db.adminInvites = (db.adminInvites || []).filter((i) => i.email !== email.trim().toLowerCase());
  if (db.adminInvites.length !== before) await saveDb(db);
  return db.adminInvites.length !== before;
}

/**
 * Turn a pending invite into admin access. Call only once the person has
 * proved they own the email (after the email code), never at sign-up.
 */
export async function claimAdminInvite(user: StoredUser) {
  const db = await getDb();
  const email = user.email.trim().toLowerCase();
  const invite = (db.adminInvites || []).find((i) => i.email === email);
  if (!invite) return false;
  if (!user.roles.includes("admin")) user.roles = [...user.roles, "admin"];
  user.adminScopes = invite.scopes;
  user.rolesUpdatedAt = new Date().toISOString();
  db.adminInvites = (db.adminInvites || []).filter((i) => i.email !== email);
  await saveDb(db);
  await writeAudit({ actorId: invite.invitedBy, action: "admin.invite.claimed", targetType: "user", targetId: user.id, note: invite.scopes.join(",") });
  return true;
}

/* ------------------------------------------------------------------ */
/* Payout switch                                                       */
/* ------------------------------------------------------------------ */

export type Announcement = {
  id: string;
  tone: "info" | "warning" | "critical";
  title: string;
  message: string;
  /** Shown until this time; none = until an admin removes it. */
  endsAt?: string;
  createdBy: string;
  createdAt: string;
};

/** The announcement people should see now, or null. */
export async function currentAnnouncement(): Promise<Announcement | null> {
  const db = await getDb();
  const a = db.settings?.announcement;
  if (!a) return null;
  if (a.endsAt && +new Date(a.endsAt) < Date.now()) return null;
  return a;
}

export async function setAnnouncement(next: Announcement | null, actorId: string) {
  const db = await getDb();
  db.settings = { ...(db.settings || {}), announcement: next };
  await saveDb(db);
  await writeAudit({
    actorId,
    action: next ? "announcement.publish" : "announcement.remove",
    targetType: "settings",
    targetId: "announcement",
    note: next ? `${next.tone}: ${next.title}` : undefined,
  });
}

export async function payoutSwitch() {
  const db = await getDb();
  const st = db.settings || {};
  return { on: st.payoutsOn === true, changedBy: st.payoutsChangedBy, changedAt: st.payoutsChangedAt };
}

export async function setPayoutsOn(on: boolean, actorId: string) {
  const db = await getDb();
  db.settings = { ...(db.settings || {}), payoutsOn: on, payoutsChangedBy: actorId, payoutsChangedAt: new Date().toISOString() };
  await saveDb(db);
  await writeAudit({ actorId, action: on ? "payouts.on" : "payouts.off", targetType: "settings", targetId: "payouts" });
}
