import 'server-only';

import { createTransport } from 'nodemailer';
import { getSmtpConfiguration } from '@/src/libs/passwordResetConfig';

export function createSmtpTransport() {
  const smtp = getSmtpConfiguration();
  if (!smtp) {
    throw new Error(
      'Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD e SMTP_FROM.',
    );
  }

  return {
    from: smtp.from,
    transporter: createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      requireTLS: smtp.port !== 465,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
      auth: { user: smtp.user, pass: smtp.password },
      tls: { minVersion: 'TLSv1.2' },
    }),
  };
}

type AuthMail = { to: string; subject: string; text: string; html: string };

/**
 * Sends an authentication e-mail (verification, password reset).
 * During `next dev` the action link is also printed to the server terminal and
 * SMTP failures are only logged, so local accounts — including addresses that
 * can never receive mail, such as `@*.local` — can still be confirmed.
 */
export async function sendAuthMail(mail: AuthMail, actionUrl: string) {
  const isDevelopment = process.env.NODE_ENV === 'development';
  if (isDevelopment) {
    console.info(`\n[dev] ${mail.subject} → ${mail.to}\n[dev] Link: ${actionUrl}\n`);
  }

  try {
    const { from, transporter } = createSmtpTransport();
    await transporter.sendMail({ from, ...mail });
  } catch (error) {
    if (!isDevelopment) throw error;
    console.warn('[dev] Falha ao enviar e-mail via SMTP; use o link acima.', error);
  }
}
