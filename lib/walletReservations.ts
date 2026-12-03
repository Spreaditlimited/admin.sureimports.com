import type { Prisma } from '@prisma/client';

export class WalletFundsError extends Error {
  status = 409;
}

export const RESERVED_PAYOUT_STATUSES = ['pending', 'processing', 'otp_required', 'needs_review'];
export const payoutState = (status: string | null) => String(status || '').toLowerCase();
export const holdsWalletFunds = (status: string | null) => RESERVED_PAYOUT_STATUSES.includes(payoutState(status));

export function payoutAmount(value: unknown) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '') throw new WalletFundsError('Enter a valid withdrawal amount.');
  const amount = Number(value);
  const minor = Math.round(amount * 100);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(minor) || minor <= 0 || Math.abs(amount * 100 - minor) > 0.00001) {
    throw new WalletFundsError('Enter a positive withdrawal amount with at most two decimal places.');
  }
  return minor / 100;
}

// All writers lock Wallet first. Locking reads avoid stale MySQL repeatable-read snapshots.
export async function lockedWalletFunds(tx: Prisma.TransactionClient, pidUser: string, excludePayout?: string) {
  const [wallet] = await tx.$queryRaw<Array<{ id: string; currency: string }>>`SELECT id,currency FROM Wallet WHERE pidUser=${pidUser} FOR UPDATE`;
  if (!wallet || wallet.currency !== 'NGN') throw new WalletFundsError('An active Naira wallet is required.');
  const entries = await tx.$queryRaw<Array<{ amount: number; type: string }>>`SELECT amount,type FROM Transaction WHERE walletId=${wallet.id} FOR UPDATE`;
  const payouts = await tx.$queryRaw<Array<{ pidPayout: string; amount: number | null; status: string | null }>>`SELECT pidPayout,amount,status FROM payoutrequest WHERE pidUser=${pidUser} FOR UPDATE`;
  const balance = Math.round(entries.reduce((n, row) => n + (row.type === 'CREDIT' ? Number(row.amount) : -Number(row.amount)), 0) * 100) / 100;
  const reserved = Math.round(payouts.filter(row => row.pidPayout !== excludePayout && holdsWalletFunds(row.status)).reduce((n, row) => n + Number(row.amount || 0), 0) * 100) / 100;
  return { wallet, balance, reserved, available: Math.round((balance - reserved) * 100) / 100, payouts };
}

export async function assertWalletSpendable(tx: Prisma.TransactionClient, pidUser: string, amount: number, excludePayout?: string) {
  const funds = await lockedWalletFunds(tx, pidUser, excludePayout);
  if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) > Math.round(funds.available * 100)) {
    throw new WalletFundsError(`Insufficient available wallet balance. ₦${Math.max(funds.available, 0).toFixed(2)} is available; ₦${funds.reserved.toFixed(2)} is reserved for withdrawals. Cancel a pending withdrawal before using its funds.`);
  }
  return funds;
}
