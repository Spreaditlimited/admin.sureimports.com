import { prisma } from '@/lib/prisma';
import sendPayoutEmail from '@/lib/email/sendPayoutEmail';
import { payoutNetMinor, payoutServiceCharge } from './walletPayouts';
export async function notifyWalletPayout(pidPayout: string) {
  const row = await prisma.payoutrequest.findUnique({ where: { pidPayout } });
  if (!row?.pidUser || row.status !== 'Paid') return;
  const user = await prisma.users.findUnique({ where: { pidUser: row.pidUser } });
  const debit = await prisma.debits.findUnique({ where: { pidDebit: `PAYOUT_DEBIT:${pidPayout}` } });
  if (!user?.userEmail || !debit) return;
  await sendPayoutEmail({ userEmail: user.userEmail, userName: `${user.userFirstname || ''} ${user.userLastname || ''}`.trim(), originalAmount: row.amount!, serviceCharge: payoutServiceCharge(row.amount!), netAmount: payoutNetMinor(row.amount!) / 100, recipientCode: row.recipient!, transferCode: debit.txID, transactionDate: new Date().toLocaleString('en-NG') });
}
