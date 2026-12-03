import { prisma } from '@/lib/prisma';
import { assertWalletSpendable, holdsWalletFunds, lockedWalletFunds, payoutAmount, payoutState, WalletFundsError } from './walletReservations';
import { recordWalletCredit, recordWalletDebit, syncLegacyWalletDebits } from './walletLedger';

// Standing owner rule: 2%, capped at NGN 2,500. No additional customer fee.
export const payoutServiceCharge = (amount: number) => Math.min(amount * 0.02, 2500);
export const payoutNetMinor = (amount: number) => Math.round((amount - payoutServiceCharge(amount)) * 100);
const txOptions = { maxWait: 10000, timeout: 20000 };

export async function reserveWalletPayout(input: { pidUser: string; amount: unknown; pidPayout: string; reference: string; recipient: string }) {
  const amount = payoutAmount(input.amount);
  if (!input.recipient || !input.reference || !input.pidPayout || payoutNetMinor(amount) <= 0) throw new WalletFundsError('Invalid withdrawal details.');
  return prisma.$transaction(async tx => {
    const funds = await assertWalletSpendable(tx, input.pidUser, amount);
    if (funds.payouts.some(row => holdsWalletFunds(row.status))) throw new WalletFundsError('You already have a pending or processing withdrawal. Cancel the pending request first.');
    const request = await tx.payoutrequest.create({ data: { ...input, amount, reason: 'Wallet withdrawal request', status: 'pending', xStatus: 'RESERVED', updatedAt: new Date() } });
    await tx.$executeRaw`INSERT INTO payout_request_notifications (pidPayout) VALUES (${request.pidPayout})`;
    return request;
  }, txOptions);
}

export async function cancelWalletPayout(pidPayout: string, pidUser: string) {
  return prisma.$transaction(async tx => {
    await lockedWalletFunds(tx, pidUser);
    const row = await tx.payoutrequest.findUnique({ where: { pidPayout } });
    if (!row || row.pidUser !== pidUser) throw new WalletFundsError('Withdrawal not found.');
    if (payoutState(row.status) === 'cancelled') return row;
    if (payoutState(row.status) !== 'pending' || !['RESERVED', 'PENDING'].includes(String(row.xStatus).toUpperCase())) throw new WalletFundsError('Only a withdrawal that has not been sent for processing can be cancelled.');
    return tx.payoutrequest.update({ where: { pidPayout }, data: { status: 'Cancelled', xStatus: 'RESERVATION_RELEASED', updatedAt: new Date() } });
  }, txOptions);
}

async function provider(path: string, body?: unknown) {
  const secret = process.env.NEXT_SECRET_PAYSTACK_SECRET_KEY;
  if (!secret?.startsWith('sk_live_')) throw new WalletFundsError('Live Paystack credentials are required for wallet payouts.');
  const response = await fetch(`https://api.paystack.co${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const data = await response.json();
  if (!response.ok || !data.status || !data.data) throw new WalletFundsError('Paystack has not confirmed this transfer. Funds remain reserved; reconcile the existing reference before retrying.');
  return data.data;
}

export async function reconcileWalletPayout(pidPayout: string) {
  const payout = await prisma.payoutrequest.findUnique({ where: { pidPayout } });
  if (!payout?.pidUser || !payout.reference || !['processing', 'otp_required', 'needs_review', 'paid'].includes(payoutState(payout.status))) throw new WalletFundsError('This withdrawal has not been sent for processing.');
  const verified = await provider(`/transfer/verify/${encodeURIComponent(payout.reference)}`);
  if (verified.domain !== 'live' || verified.reference !== payout.reference || verified.currency !== 'NGN' || verified.amount !== payoutNetMinor(payout.amount || 0) || verified.recipient?.recipient_code !== payout.recipient || !verified.transfer_code) throw new WalletFundsError('Paystack transfer details do not match this withdrawal. Funds remain reserved for review.');
  const user = await prisma.users.findUnique({ where: { pidUser: payout.pidUser } });
  if (!user) throw new WalletFundsError('Withdrawal customer not found.');
  return prisma.$transaction(async tx => {
    await lockedWalletFunds(tx, user.pidUser);
    const row = await tx.payoutrequest.findUniqueOrThrow({ where: { pidPayout } });
    if (row.reference !== payout.reference || row.amount !== payout.amount || row.recipient !== payout.recipient) throw new WalletFundsError('Withdrawal changed during verification.');
    const state = payoutState(row.status);
    const providerState = String(verified.status).toLowerCase();
    if (['cancelled', 'failed', 'reversed'].includes(state)) return { payout: row, newlyPaid: false };
    if (state === 'paid' && providerState !== 'reversed') return { payout: row, newlyPaid: false };
    const pidDebit = `PAYOUT_DEBIT:${pidPayout}`;
    if (providerState === 'success') {
      await assertWalletSpendable(tx, user.pidUser, row.amount!, pidPayout);
      // Stable debit identity + Wallet row lock makes retries/webhooks exactly-once.
      await tx.debits.upsert({ where: { pidDebit }, update: {}, create: { pidDebit, pidUser: user.pidUser, email: user.userEmail, payerName: `${user.userFirstname || ''} ${user.userLastname || ''}`.trim(), txID: verified.transfer_code, txRef: row.reference!, paymentStatus: 'DEBITED', paymentType: 'BANK_PAYOUT', currency: 'NGN', amount: row.amount!, serviceID: pidPayout, serviceName: 'Bank Payout', serviceDescription: 'Wallet withdrawal to bank account', status1: 'SUCCESS', status2: `Service Charge: NGN ${payoutServiceCharge(row.amount!)}`, debitExt1: `SC:${payoutServiceCharge(row.amount!)}|NET:${payoutNetMinor(row.amount!) / 100}`, debitExt2: verified.transfer_code, xStatus: 'success', updatedAt: new Date() } });
      await recordWalletDebit(tx, user, { amount: row.amount!, reference: `DEBIT:${pidDebit}`, description: `Bank payout (${pidPayout})`, currency: 'NGN', excludePayout: pidPayout });
      return { payout: await tx.payoutrequest.update({ where: { pidPayout }, data: { status: 'Paid', xStatus: 'success', updatedAt: new Date() } }), newlyPaid: true };
    }
    if (providerState === 'reversed' && state === 'paid') {
      const debit = await tx.debits.findUnique({ where: { pidDebit } });
      if (!debit) throw new WalletFundsError('Legacy payout reversal requires manual reconciliation.');
      // Keep the original debit for audit; return the gross wallet deduction once.
      await recordWalletCredit(tx, user, { amount: row.amount!, reference: `PAYOUT_REVERSAL:${pidPayout}`, description: `Reversed bank payout (${pidPayout})`, currency: 'NGN' });
    }
    const next = providerState === 'reversed' ? 'Reversed' : providerState === 'failed' ? 'Failed' : providerState === 'otp' ? 'otp_required' : 'processing';
    return { payout: await tx.payoutrequest.update({ where: { pidPayout }, data: { status: next, xStatus: providerState.slice(0, 100), updatedAt: new Date() } }), newlyPaid: false };
  }, txOptions);
}

export async function executeWalletPayout(pidPayout: string) {
  // Validate configuration before claiming; no provider call occurs inside the DB lock.
  if (!process.env.NEXT_SECRET_PAYSTACK_SECRET_KEY?.startsWith('sk_live_')) throw new WalletFundsError('Live Paystack credentials are required for wallet payouts.');
  const initial = await prisma.payoutrequest.findUnique({ where: { pidPayout } });
  if (!initial?.pidUser) throw new WalletFundsError('Withdrawal not found.');
  if (['processing', 'otp_required', 'needs_review', 'paid'].includes(payoutState(initial.status))) return reconcileWalletPayout(pidPayout);
  const user = await prisma.users.findUniqueOrThrow({ where: { pidUser: initial.pidUser } });
  await syncLegacyWalletDebits(prisma, user);
  const claimed = await prisma.$transaction(async tx => {
    const funds = await lockedWalletFunds(tx, user.pidUser, pidPayout);
    const row = await tx.payoutrequest.findUniqueOrThrow({ where: { pidPayout } });
    if (payoutState(row.status) !== 'pending') return null;
    payoutAmount(row.amount);
    if (!row.reference || !row.recipient || payoutNetMinor(row.amount!) <= 0) throw new WalletFundsError('Withdrawal details are incomplete.');
    if (Math.round(funds.available * 100) < Math.round(row.amount! * 100)) throw new WalletFundsError('This withdrawal is no longer fully funded. Cancel it before requesting an updated amount.');
    return tx.payoutrequest.update({ where: { pidPayout }, data: { status: 'processing', xStatus: 'SUBMITTING', updatedAt: new Date() } });
  }, txOptions);
  if (!claimed) return reconcileWalletPayout(pidPayout);
  // A timeout/rejection/DB failure leaves PROCESSING reserved. Never create a fresh reference or automatically resend.
  await provider('/transfer', { source: 'balance', currency: 'NGN', amount: payoutNetMinor(claimed.amount!), recipient: claimed.recipient, reference: claimed.reference, reason: claimed.reason || 'Wallet withdrawal' });
  return reconcileWalletPayout(pidPayout);
}
