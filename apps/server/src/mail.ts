import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { config } from './config';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!config.smtpHost) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
    });
  }
  return transporter;
}

const TEXTS = {
  it: {
    subject: 'Pigeon — codice di recupero',
    hello: 'Ciao',
    code: 'Il tuo codice di recupero Pigeon è:',
    expires: 'Scade tra 10 minuti e funziona una sola volta.',
    ignore: 'Se non hai richiesto tu il recupero, ignora questa email.',
  },
  en: {
    subject: 'Pigeon — recovery code',
    hello: 'Hi',
    code: 'Your Pigeon recovery code is:',
    expires: 'It expires in 10 minutes and works once.',
    ignore: 'If you did not ask for it, ignore this email.',
  },
};

export function recoveryMail(username: string, code: string, locale: string): { subject: string; text: string; html: string } {
  const lang = locale === 'en' ? 'en' : 'it';
  const t = TEXTS[lang];
  const text = [`${t.hello} ${username},`, '', `${t.code} ${code}`, '', t.expires, t.ignore].join('\n');
  const html = `<!doctype html><html lang="${lang}"><body style="margin:0;padding:24px;background:#eef0f2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2731">
  <div style="max-width:440px;margin:0 auto;background:#fffdf8;border:1px solid #e3ddd3;border-radius:20px;padding:24px">
    <h1 style="margin:0 0 8px;font-size:20px">Pigeon</h1>
    <p style="margin:0 0 16px;color:#5f6a76">${t.hello} ${escapeHtml(username)},</p>
    <p style="margin:0 0 10px">${t.code}</p>
    <p style="margin:0 0 18px;font-size:30px;font-weight:700;letter-spacing:6px;text-align:center">${code}</p>
    <p style="margin:0 0 8px;color:#5f6a76;font-size:14px">${t.expires}</p>
    <p style="margin:0;color:#5f6a76;font-size:14px">${t.ignore}</p>
  </div>
</body></html>`;
  return { subject: t.subject, text, html };
}

export async function sendRecoveryCodeEmail(to: string, username: string, code: string, locale: string): Promise<void> {
  const transport = getTransporter();
  if (!transport) {
    if (config.isProd) {
      throw new Error('SMTP is not configured');
    }
    console.warn(`[mail] SMTP non configurato: codice di recupero per ${to} (${username}): ${code}`);
    return;
  }
  await transport.sendMail({ from: config.smtpFrom, to, ...recoveryMail(username, code, locale) });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}
