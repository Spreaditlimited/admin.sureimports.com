'use server';
import sendEmail from '@/lib/email/config/sendEmail';
import mailTemplate from '@/lib/email/temp/mailTemplate2';
import type { EmailAttachment } from '@/lib/email/config/sendEmail';

interface Props {
  xEmail: any;
  xTitle: any;
  xBodyTitle?: any;
  xBody1?: any;
  xBody2?: any;
  xButtonTitle?: any;
  xButtonLink?: any;
  throwOnError?: boolean;
  attachments?: EmailAttachment[];
}

//EMAIL PROCESSOR
export default async function xMail({
  xEmail,
  xTitle,
  xBodyTitle,
  xBody1,
  xBody2,
  xButtonTitle,
  xButtonLink,
  throwOnError = false,
  attachments,
}: Props) {
  const zTitle: string = xTitle;
  const zBodyTitle: any = xBodyTitle;
  const zBody1: any = xBody1;
  const zBody2: any = xBody2;
  const zButtonTitle: any = xButtonTitle;
  const zButtonLink: any = xButtonLink;

  const mail = mailTemplate({
    zTitle,
    zBodyTitle,
    zBody1,
    zBody2,
    zButtonTitle,
    zButtonLink,
  }) as any;

  try {
    return await sendEmail(xEmail, xTitle, mail, attachments);
  } catch (error) {
    if (throwOnError) {
      throw error;
    }
  }
}
