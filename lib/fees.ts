/**
 * Our payment gateway takes 1.5% of every collection and 1.5% of every payout.
 * - deposit is 1.6%: it covers the gateway's 1.5% of the *gross* amount
 *   (amount + fee, about 1.524% of the amount) and leaves LBPay about 0.08%.
 * - checkout (a customer paying a business) is a flat 2%: kept round on purpose.
 * - apiCollection is charged to the developer, taken from what they receive.
 */
export const FEE_RATES = {
  deposit: 0.016,
  checkout: 0.02,
  apiCollection: 0.025,
  withdraw: 0.025,
  crossNetwork: 0.035,
  airtime: 0,
  walletTransfer: 0,
} as const;

export type MomoNetwork = "mtn" | "orange";

export function feeOn(amount: number, rate: number) {
  if (!amount || amount < 0 || !rate) return 0;
  return Math.round(amount * rate);
}

export function depositFee(amount: number) {
  return feeOn(amount, FEE_RATES.deposit);
}

export function checkoutFee(amount: number) {
  return feeOn(amount, FEE_RATES.checkout);
}

/** 2.5% of an API collection, deducted from what the developer is credited. */
export function apiCollectionFee(amount: number) {
  return feeOn(amount, FEE_RATES.apiCollection);
}

export function airtimeFee() {
  return 0;
}

export function momoOutFee(amount: number) {
  return feeOn(amount, FEE_RATES.withdraw);
}

/** The most someone can withdraw so that amount + fee still fits in their balance. */
export function maxWithdrawable(balance: number) {
  if (!balance || balance <= 0) return 0;
  let amount = Math.floor(balance / (1 + FEE_RATES.withdraw));
  while (amount > 0 && amount + momoOutFee(amount) > balance) amount -= 1;
  while (amount + 1 + momoOutFee(amount + 1) <= balance) amount += 1;
  return amount;
}

export function momoOutRate() {
  return FEE_RATES.withdraw;
}

export function walletTransferFee() {
  return 0;
}

export function directTransferFee(amount: number, from?: MomoNetwork, to?: MomoNetwork) {
  const cross = !from || !to || from !== to;
  return feeOn(amount, cross ? FEE_RATES.crossNetwork : FEE_RATES.withdraw);
}

export function directTransferRate(from?: MomoNetwork, to?: MomoNetwork) {
  const cross = !from || !to || from !== to;
  return cross ? FEE_RATES.crossNetwork : FEE_RATES.withdraw;
}

/** For admin and marketing only. Customer-facing screens show fee amounts, never rates. */
export function feePercent(rate: number) {
  const percent = rate * 100;
  if (Number.isInteger(percent)) return String(percent);
  return percent.toFixed(2).replace(/\.?0+$/, "");
}
