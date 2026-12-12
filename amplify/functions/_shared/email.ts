import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';

const ses = new SESClient({ region: process.env.AWS_REGION });

export const sendEmail = async ({
  to, subject, html, text,
}: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<void> => {
  const from = process.env.FROM_EMAIL;
  if (!from) throw new Error('FROM_EMAIL no está configurado');

  await ses.send(new SendEmailCommand({
    Source: from,
    Destination: { ToAddresses: [to] },
    ReplyToAddresses: process.env.REPLY_TO ? [process.env.REPLY_TO] : undefined,
    Message: {
      Subject: { Data: subject, Charset: 'UTF-8' },
      Body: {
        Html: { Data: html, Charset: 'UTF-8' },
        Text: { Data: text ?? '', Charset: 'UTF-8' },
      },
    },
  }));
};
