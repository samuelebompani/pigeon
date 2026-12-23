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

export async function sendRecoveryCodeEmail(to: string, username: string, code: string): Promise<void> {
  const subject = 'Pigeon — codice di recupero';
  const text = [
    `Ciao ${username},`,
    '',
    `Il tuo codice di recupero Pigeon è: ${code}`,
    '',
    'Scade tra 10 minuti e funziona una sola volta.',
    'Se non hai richiesto tu il recupero, ignora questa email.',
  ].join('\n');
  const html = `<!doctype html><html lang="it"><body style="margin:0;padding:24px;background:#eef0f2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2731">
  <div style="max-width:440px;margin:0 auto;background:#fffdf8;border:1px solid #e3ddd3;border-radius:20px;padding:24px">
    <h1 style="margin:0 0 8px;font-size:20px">Pigeon</h1>
    <p style="margin:0 0 16px;color:#5f6a76">Ciao ${escapeHtml(username)},</p>
    <p style="margin:0 0 10px">Il tuo codice di recupero è:</p>
    <p style="margin:0 0 18px;font-size:30px;font-weight:700;letter-spacing:6px;text-align:center">${code}</p>
    <p style="margin:0 0 8px;color:#5f6a76;font-size:14px">Scade tra 10 minuti e funziona una sola volta.</p>
    <p style="margin:0;color:#5f6a76;font-size:14px">Se non hai richiesto tu il recupero, ignora questa email.</p>
  </div>
</body></html>`;

  const transport = getTransporter();
  if (!transport) {
    if (config.isProd) {
      throw new Error('SMTP is not configured');
    }
    console.warn(`[mail] SMTP non configurato: codice di recupero per ${to} (${username}): ${code}`);
    return;
  }
  await transport.sendMail({ from: config.smtpFrom, to, subject, text, html });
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
