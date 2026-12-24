/**
 * Notification delivery adapters: email over SMTP (nodemailer) and WhatsApp through the Meta Cloud
 * API (approved template messages). Each adapter says whether it is configured; when it is not,
 * deliveries are recorded as "skipped: not configured" instead of pretending to send.
 *
 * Adapters throw on failure; the delivery job retries with backoff and records every attempt.
 */
import nodemailer from 'nodemailer';
import { config } from '../../config';

export interface OutgoingMessage {
  title: string;
  body?: string;
  /** Absolute URL when APP_PUBLIC_URL is set, otherwise the in-app path. */
  link?: string;
}

export interface DeliveryAdapter {
  readonly channel: 'email' | 'whatsapp';
  readonly name: string;
  readonly configured: boolean;
  /** Sends one message; resolves with the provider's message id. Throws on failure. */
  send(to: string, msg: OutgoingMessage): Promise<{ id?: string }>;
}

/** Thrown for failures that retrying cannot fix (bad address, rejected template…). */
export class PermanentDeliveryError extends Error {}

// ------------------------------------------------------------------ email (SMTP)

export interface SmtpOptions {
  host: string;
  port: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from: string;
  /** Tests against a local server without a certificate. */
  ignoreTls?: boolean;
  /** Refuse addresses that cannot exist, see `isInvented`. */
  refuseInvented?: boolean;
}

/**
 * Endings that nobody can own: the reserved ones and `.demo` of our demo businesses. Mail to them always comes back, and mail
 * providers block senders for that.
 */
export const isInvented = (address: string) => /(\.(demo|test|example|invalid|localhost)|[@.]example\.(com|net|org))>?\s*$/i.test(address);

export function createSmtpAdapter(o: SmtpOptions): DeliveryAdapter {
  const transport = nodemailer.createTransport({
    host: o.host, port: o.port, secure: Boolean(o.secure),
    auth: o.user ? { user: o.user, pass: o.pass ?? '' } : undefined,
    // With a password, a server that offers no encryption is refused rather than told the password in clear text.
    requireTLS: Boolean(o.user) && !o.secure && !o.ignoreTls,
    ignoreTLS: o.ignoreTls, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000,
  });
  return {
    channel: 'email', name: 'smtp', configured: true,
    async send(to, msg) {
      if (o.refuseInvented && isInvented(to)) throw new PermanentDeliveryError('Not sent: this address is a made-up one');
      const text = [msg.body, msg.link ? `Open: ${msg.link}` : ''].filter(Boolean).join('\n\n') || msg.title;
      try {
        const info = await transport.sendMail({ from: o.from, to, subject: msg.title.slice(0, 200), text });
        if (info.rejected?.length) throw new PermanentDeliveryError(`Recipient rejected: ${info.rejected.map(String).join(', ')}`);
        return { id: info.messageId };
      } catch (err) {
        const code = (err as { responseCode?: number }).responseCode;
        // 5xx SMTP replies are permanent (bad mailbox, policy); 4xx and network errors are worth retrying.
        if (code && code >= 500 && code < 600) throw new PermanentDeliveryError((err as Error).message);
        throw err;
      }
    },
  };
}

// ------------------------------------------------------------------ WhatsApp (Meta Cloud API)

export interface WhatsAppOptions {
  token: string;
  phoneNumberId: string;
  /** Approved template with two body parameters: {{1}} the title, {{2}} the details/link. */
  template: string;
  language: string;
  apiBase: string;
  fetchImpl?: typeof fetch;
}

/** Indian mobile numbers to E.164 digits (no +); other countries must be stored with their code. */
export function normalisePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  if (/^[1-9]\d{9,14}$/.test(digits)) return digits;
  return null;
}

export function createWhatsAppAdapter(o: WhatsAppOptions): DeliveryAdapter {
  const doFetch = o.fetchImpl ?? fetch;
  return {
    channel: 'whatsapp', name: 'meta-cloud', configured: true,
    async send(to, msg) {
      const phone = normalisePhone(to);
      if (!phone) throw new PermanentDeliveryError('Not a valid mobile number');
      const details = [msg.body, msg.link].filter(Boolean).join(' · ') || '-';
      const res = await doFetch(`${o.apiBase.replace(/\/$/, '')}/${encodeURIComponent(o.phoneNumberId)}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${o.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp', to: phone, type: 'template',
          template: {
            name: o.template, language: { code: o.language },
            // Template parameters cannot contain newlines/tabs or 4+ consecutive spaces.
            components: [{ type: 'body', parameters: [{ type: 'text', text: clean(msg.title, 200) }, { type: 'text', text: clean(details, 700) }] }],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
      if (!res.ok) {
        const message = `WhatsApp API ${res.status}: ${body.error?.message ?? res.statusText}`;
        // 4xx other than rate limiting (429) are permanent: bad token, template, number.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentDeliveryError(message);
        throw new Error(message);
      }
      return { id: body.messages?.[0]?.id };
    },
  };
}

const clean = (s: string, max: number) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, max) || '-';

// ------------------------------------------------------------------ selection

const notConfigured = (channel: 'email' | 'whatsapp'): DeliveryAdapter => ({
  channel, name: 'none', configured: false,
  async send() {
    throw new PermanentDeliveryError('not configured');
  },
});

function fromEnv(channel: 'email' | 'whatsapp'): DeliveryAdapter {
  if (channel === 'email') {
    if (!config.SMTP_HOST || !config.SMTP_FROM) return notConfigured('email');
    return createSmtpAdapter({ host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_SECURE === '1', user: config.SMTP_USER, pass: config.SMTP_PASS, from: config.SMTP_FROM, refuseInvented: config.isProd });
  }
  if (!config.WHATSAPP_TOKEN || !config.WHATSAPP_PHONE_NUMBER_ID) return notConfigured('whatsapp');
  return createWhatsAppAdapter({ token: config.WHATSAPP_TOKEN, phoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID, template: config.WHATSAPP_TEMPLATE, language: config.WHATSAPP_TEMPLATE_LANG, apiBase: config.WHATSAPP_API_BASE });
}

const adapters: Partial<Record<'email' | 'whatsapp', DeliveryAdapter>> = {};

export function deliveryAdapter(channel: 'email' | 'whatsapp'): DeliveryAdapter {
  return (adapters[channel] ??= fromEnv(channel));
}

/** Replaces an adapter (tests, or a different provider); null restores the environment's choice. */
export function setDeliveryAdapter(channel: 'email' | 'whatsapp', a: DeliveryAdapter | null) {
  if (a) adapters[channel] = a;
  else delete adapters[channel];
}

/** Absolute link for messages leaving the app. */
export function absoluteLink(link?: string) {
  if (!link) return undefined;
  if (/^https?:\/\//.test(link) || !config.APP_PUBLIC_URL) return link;
  return `${config.APP_PUBLIC_URL.replace(/\/$/, '')}${link.startsWith('/') ? '' : '/'}${link}`;
}
