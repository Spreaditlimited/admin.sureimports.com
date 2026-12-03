import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import sendEmail from '@/lib/email/config/sendEmail';

const RESET_TTL = 10 * 60 * 1000;
const RATE_WINDOW = 60 * 60 * 1000;
const APPROVAL_WINDOW = 15 * 60 * 1000;
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

type Security = { passcodeHash: string | null; version: number };
type Rate = {
  challengeJson: string | null;
  resetWindowAt: Date | null;
  resetSends: number;
  resetLastSentAt: Date | null;
  approvalWindowAt: Date | null;
  approvalFailures: number;
  lockedUntil: Date | null;
};
type Challenge = { nonce: string; hash: string; email: string; version: number; expiresAt: number; attempts: number };

export class PayoutPasscodeError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export const canManagePayoutPasscode = (status: string | null) => status === 'superadmin' || status === 'L1';
export function maskedAdminEmail(email: string) {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

function digest(pidAdmin: string, nonce: string, email: string, version: number, code: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new PayoutPasscodeError('Passcode verification is temporarily unavailable.', 503);
  return createHmac('sha256', secret).update(JSON.stringify(['payout-passcode-reset', pidAdmin, nonce, email, version, code])).digest('hex');
}

function readChallenge(text: string | null): Challenge | null {
  try {
    const c = JSON.parse(text || 'null');
    return c && typeof c.nonce === 'string' && /^[a-f0-9]{64}$/.test(c.hash) && typeof c.email === 'string' && Number.isInteger(c.version) && Number.isFinite(c.expiresAt) && Number.isInteger(c.attempts) && c.attempts >= 0 ? c : null;
  } catch { return null; }
}

async function owner(pidAdmin: string) {
  const admin = await prisma.admin.findUnique({ where: { pidUser: pidAdmin }, select: { pidUser: true, userStatus: true, userEmail: true } });
  if (!admin || !canManagePayoutPasscode(admin.userStatus)) throw new PayoutPasscodeError('Only a superadmin can set or reset the payout passcode.', 403);
  if (!admin.userEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.userEmail)) throw new PayoutPasscodeError('Your admin account needs a valid registered email address.', 409);
  return admin;
}

async function lockedState(tx: Prisma.TransactionClient, pidAdmin: string) {
  // All resets and approval checks acquire locks in this order. Never cache credentials.
  await tx.$executeRaw`INSERT IGNORE INTO admin_payout_security (id,version) VALUES (1,0)`;
  const [security] = await tx.$queryRaw<Security[]>`SELECT passcodeHash,version FROM admin_payout_security WHERE id=1 FOR UPDATE`;
  await tx.$executeRaw`INSERT IGNORE INTO admin_payout_security_admin (pidAdmin) VALUES (${pidAdmin})`;
  const [rate] = await tx.$queryRaw<Rate[]>`SELECT challengeJson,resetWindowAt,resetSends,resetLastSentAt,approvalWindowAt,approvalFailures,lockedUntil FROM admin_payout_security_admin WHERE pidAdmin=${pidAdmin} FOR UPDATE`;
  return { security, rate };
}

async function assertOwnerUnchanged(tx: Prisma.TransactionClient, pidAdmin: string, email: string) {
  const [current] = await tx.$queryRaw<Array<{ userStatus: string | null; userEmail: string }>>`SELECT userStatus,userEmail FROM admin WHERE pidUser=${pidAdmin} FOR UPDATE`;
  if (!current || !canManagePayoutPasscode(current.userStatus) || current.userEmail !== email) throw new PayoutPasscodeError('Your admin account changed. Refresh this page and request a new code.', 403);
}

async function audit(tx: Prisma.TransactionClient, pidAdmin: string, action: string) {
  await tx.$executeRaw`INSERT INTO admin_payout_security_events (id,pidAdmin,action) VALUES (${randomUUID()},${pidAdmin},${action})`;
}

export async function payoutPasscodeStatus(pidAdmin: string) {
  const admin = await prisma.admin.findUnique({ where: { pidUser: pidAdmin }, select: { userEmail: true, userStatus: true } });
  if (!admin) throw new PayoutPasscodeError('Admin account not found.', 401);
  const [row] = await prisma.$queryRaw<Security[]>`SELECT passcodeHash,version FROM admin_payout_security WHERE id=1`;
  return { configured: Boolean(row?.passcodeHash || process.env.ADMIN_PAYOUT_PASSCODE), canManage: canManagePayoutPasscode(admin.userStatus), email: canManagePayoutPasscode(admin.userStatus) ? maskedAdminEmail(admin.userEmail) : null };
}

export async function requestPayoutPasscodeReset(pidAdmin: string) {
  const admin = await owner(pidAdmin);
  const code = String(randomInt(100000, 1000000));
  const nonce = randomUUID();
  const result = await prisma.$transaction(async tx => {
    const { security, rate } = await lockedState(tx, pidAdmin);
    await assertOwnerUnchanged(tx, pidAdmin, admin.userEmail);
    const now = Date.now();
    const inWindow = rate.resetWindowAt && now - rate.resetWindowAt.getTime() < RATE_WINDOW;
    const sends = inWindow ? rate.resetSends : 0;
    if ((rate.resetLastSentAt && now - rate.resetLastSentAt.getTime() < 60000) || sends >= 5) return { error: 'Please wait before requesting another code.', status: 429 };
    const challenge: Challenge = { nonce, hash: digest(pidAdmin, nonce, admin.userEmail, security.version, code), email: admin.userEmail, version: security.version, expiresAt: now + RESET_TTL, attempts: 0 };
    const windowAt = inWindow ? rate.resetWindowAt! : new Date(now);
    await tx.$executeRaw`UPDATE admin_payout_security_admin SET challengeJson=${JSON.stringify(challenge)},resetWindowAt=${windowAt},resetSends=${sends + 1},resetLastSentAt=${new Date(now)} WHERE pidAdmin=${pidAdmin}`;
    await audit(tx, pidAdmin, 'RESET_CODE_REQUESTED');
    return { challenge };
  }, TX_OPTIONS);
  if ('error' in result) throw new PayoutPasscodeError(result.error!, result.status);
  try {
    // Fixed registered recipient; neither the HTTP body nor the browser chooses it.
    await sendEmail(admin.userEmail, 'Your payout passcode verification code', `<p>Your payout passcode verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes and can only be used once. If you did not request this, do not share the code.</p>`);
  } catch {
    await prisma.$transaction(async tx => {
      const { rate } = await lockedState(tx, pidAdmin);
      if (readChallenge(rate.challengeJson)?.nonce === nonce) {
        await tx.$executeRaw`UPDATE admin_payout_security_admin SET challengeJson=NULL WHERE pidAdmin=${pidAdmin}`;
        await audit(tx, pidAdmin, 'RESET_EMAIL_FAILED');
      }
    }, TX_OPTIONS);
    throw new PayoutPasscodeError('The verification email could not be sent. Please wait a minute and try again.', 503);
  }
  return { email: maskedAdminEmail(admin.userEmail), expiresInSeconds: RESET_TTL / 1000 };
}

export async function resetPayoutPasscode(pidAdmin: string, code: unknown, passcode: unknown) {
  const admin = await owner(pidAdmin);
  if (typeof passcode !== 'string' || passcode.length < 12 || Buffer.byteLength(passcode, 'utf8') > 72 || passcode !== passcode.trim()) throw new PayoutPasscodeError('Use a passcode of at least 12 characters and at most 72 bytes, without leading or trailing spaces.');
  // Hash outside the lock. The challenge is consumed atomically with the new credential.
  const hash = await bcrypt.hash(passcode, 12);
  const result = await prisma.$transaction(async tx => {
    const { security, rate } = await lockedState(tx, pidAdmin);
    await assertOwnerUnchanged(tx, pidAdmin, admin.userEmail);
    const challenge = readChallenge(rate.challengeJson);
    if (!challenge || challenge.expiresAt <= Date.now() || challenge.attempts >= 5 || challenge.version !== security.version || challenge.email !== admin.userEmail) return { error: 'This code is expired or no longer valid. Request a new code.', status: 400 };
    const matches = typeof code === 'string' && /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(challenge.hash, 'hex'), Buffer.from(digest(pidAdmin, challenge.nonce, admin.userEmail, security.version, code), 'hex'));
    if (!matches) {
      challenge.attempts++;
      await tx.$executeRaw`UPDATE admin_payout_security_admin SET challengeJson=${JSON.stringify(challenge)} WHERE pidAdmin=${pidAdmin}`;
      await audit(tx, pidAdmin, 'RESET_CODE_REJECTED');
      return { error: challenge.attempts >= 5 ? 'Too many incorrect codes. Request a new code.' : 'Incorrect verification code.', status: 400 };
    }
    await tx.$executeRaw`UPDATE admin_payout_security SET passcodeHash=${hash},version=${security.version + 1},updatedBy=${pidAdmin},updatedAt=NOW(3) WHERE id=1`;
    // Invalidate every outstanding code and remove old approval lockouts after recovery.
    await tx.$executeRaw`UPDATE admin_payout_security_admin SET challengeJson=NULL,approvalFailures=0,approvalWindowAt=NULL,lockedUntil=NULL`;
    await audit(tx, pidAdmin, 'PASSCODE_RESET');
    return { saved: true };
  }, TX_OPTIONS);
  if ('error' in result) throw new PayoutPasscodeError(result.error!, result.status);
  return { configured: true };
}

export async function verifyPayoutPasscode(pidAdmin: string, supplied: unknown) {
  const result = await prisma.$transaction(async tx => {
    const { security, rate } = await lockedState(tx, pidAdmin);
    const now = Date.now();
    if (rate.lockedUntil && rate.lockedUntil.getTime() > now) return { error: 'Too many incorrect payout passcodes. Try again in 15 minutes, or ask a superadmin to reset it.', status: 429 };
    const fallback = process.env.ADMIN_PAYOUT_PASSCODE;
    if (!security.passcodeHash && !fallback) return { error: 'Set the payout passcode before approving withdrawals.', status: 409 };
    const validInput = typeof supplied === 'string' && supplied.length > 0 && Buffer.byteLength(supplied) <= (security.passcodeHash ? 72 : 256);
    const valid = validInput && (security.passcodeHash ? await bcrypt.compare(supplied, security.passcodeHash) : Buffer.byteLength(supplied) === Buffer.byteLength(fallback!) && timingSafeEqual(Buffer.from(supplied), Buffer.from(fallback!)));
    if (valid) {
      await tx.$executeRaw`UPDATE admin_payout_security_admin SET approvalFailures=0,approvalWindowAt=NULL,lockedUntil=NULL WHERE pidAdmin=${pidAdmin}`;
      return { valid: true };
    }
    const inWindow = rate.approvalWindowAt && now - rate.approvalWindowAt.getTime() < APPROVAL_WINDOW;
    const failures = (inWindow ? rate.approvalFailures : 0) + 1;
    await tx.$executeRaw`UPDATE admin_payout_security_admin SET approvalFailures=${failures},approvalWindowAt=${inWindow ? rate.approvalWindowAt! : new Date(now)},lockedUntil=${failures >= 5 ? new Date(now + APPROVAL_WINDOW) : null} WHERE pidAdmin=${pidAdmin}`;
    await audit(tx, pidAdmin, 'APPROVAL_PASSCODE_REJECTED');
    return { error: 'Invalid payout passcode.', status: failures >= 5 ? 429 : 401 };
  }, TX_OPTIONS);
  if ('error' in result) throw new PayoutPasscodeError(result.error!, result.status);
}
