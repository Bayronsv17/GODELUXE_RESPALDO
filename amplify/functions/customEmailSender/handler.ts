import type { CustomEmailSenderTriggerEvent, Context, Callback } from 'aws-lambda';
import { sendEmail } from '../_shared/email';
import { decryptCognitoEvent } from '../_shared/encrypt';

/**
 * customEmailSender — goDeluxe Amplify Gen2
 *
 * Trigger: Cognito Custom Email Sender (SignUp, ResendCode, ForgotPassword,
 * UpdateUserAttribute, VerifyUserAttribute, AdminCreateUser).
 *
 * Si el User Pool tiene `LambdaConfig.KMSKeyID` configurado, Cognito
 * envía el evento encriptado con AWS Encryption SDK. Este handler
 * desencripta el evento antes de procesarlo.
 */
export const handler = async (
  event: CustomEmailSenderTriggerEvent,
  _context: Context,
  _callback: Callback,
) => {
  const decrypted = await decryptCognitoEvent(
    event as unknown as Record<string, unknown>,
  );
  const request = (decrypted as { request?: { code?: string; userAttributes?: Record<string, string> } })
    .request;
  const code = request?.code;
  const userAttributes = request?.userAttributes ?? {};
  const destination = userAttributes.email;

  if (!destination) {
    console.warn('[customEmailSender] No email in user attributes, skipping');
    return event;
  }

  if (!code) {
    console.warn('[customEmailSender] No code in request, skipping', {
      triggerSource: (event as { triggerSource?: string }).triggerSource,
    });
    return event;
  }

  const name = userAttributes.name ?? userAttributes.preferred_username ?? 'usuario';
  const replyTo = process.env.REPLY_TO;
  const subject = 'Verifica tu cuenta en goDeluxe';
  const htmlBody = `
    <!DOCTYPE html>
    <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 32px;">
          <h1 style="margin: 0; font-size: 28px; color: #1C1C1E;">goDeluxe</h1>
          <p style="margin: 8px 0 0; color: #636366;">Tu viaje, tu estilo</p>
        </div>
        <h2 style="color: #1C1C1E; font-size: 22px;">Hola ${name},</h2>
        <p style="color: #1C1C1E; font-size: 16px; line-height: 24px;">
          Usa este c\u00f3digo para verificar tu cuenta:
        </p>
        <div style="background: #F2F2F7; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
          <span style="font-size: 32px; font-weight: 700; letter-spacing: 4px; color: #1C1C1E;">${code}</span>
        </div>
        <p style="color: #636366; font-size: 14px;">
          Este c\u00f3digo expira en 24 horas. Si no creaste esta cuenta, ignora este mensaje.
        </p>
        <hr style="border: none; border-top: 1px solid #E5E5EA; margin: 32px 0;" />
        <p style="color: #8E8E93; font-size: 12px; text-align: center;">
          goDeluxe &middot; Soporte: ${replyTo}
        </p>
      </body>
    </html>
  `;
  const textBody = `Hola ${name},\n\nTu c\u00f3digo de verificaci\u00f3n es: ${code}\n\nEste c\u00f3digo expira en 24 horas. Si no creaste esta cuenta, ignora este mensaje.`;

  try {
    await sendEmail({ to: destination, subject, html: htmlBody, text: textBody });
    console.info(`[customEmailSender] Verification email sent to ${destination}`);
  } catch (error) {
    console.error('[customEmailSender] SES send failed', error);
    throw error;
  }

  return event;
};
