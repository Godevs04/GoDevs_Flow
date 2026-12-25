/**
 * Delivery adapters: email through Brevo's API (BREVO_API_KEY) or any SMTP server (nodemailer), and WhatsApp through the
 * Meta Cloud API (approved template messages). Nothing outside this file knows which mail service is used. Each adapter says whether it is configured; when it is not,
 * deliveries are recorded as "skipped: not configured" instead of pretending to send.
 *
 * Adapters throw on failure; the delivery job retries with backoff and records every attempt.
 */
import nodemailer from 'nodemailer';
import { config } from '../../config';
import { mailHtml, mailText } from './mail-layout';

export type MailTone = 'normal' | 'attention' | 'problem';

export interface OutgoingMessage {
  /** Our own id of this message, a UUID. The same id again is the same message, so the mail service does not send it twice. */
  id?: string;
  title: string;
  /** Plain text. An empty line starts a new paragraph. */
  body?: string;
  /** What the button that opens `link` says. */
  button?: string;
  /** Absolute URL when APP_PUBLIC_URL is set, otherwise the in-app path. */
  link?: string;
  // Only for the look of an email. Whoever reads the plain text misses nothing: these repeat what title and body say.
  /** A word or two above the title, such as "Billing". */
  label?: string;
  tone?: MailTone;
  /** Shown large. */
  amount?: { label: string; value: string };
  /** Label and value, one line each. */
  facts?: [string, string][];
  /** A remark at the end, also in the plain text. */
  note?: string;
}

export interface DeliveryAdapter {
  readonly channel: 'email' | 'whatsapp';
  readonly name: string;
  readonly configured: boolean;
  /** Sends one message; resolves with the provider's message id. Throws on failure. */
  send(to: string, msg: OutgoingMessage): Promise<{ id?: string }>;
}

/** Why a message did not go out. Never holds an address or any text of the message, so it may be stored and logged. */
export type FailureKind = 'address' | 'refused' | 'login' | 'sender' | 'limit' | 'busy' | 'timeout' | 'unreachable' | 'unknown';

export class DeliveryError extends Error {
  constructor(message: string, readonly kind: FailureKind = 'unknown') { super(message); }
}

/** Thrown for failures that retrying at once cannot fix (bad address, rejected template, wrong key…). */
export class PermanentDeliveryError extends DeliveryError {
  constructor(message: string, kind: FailureKind = 'refused') { super(message, kind); }
}

export const failureKind = (err: unknown): FailureKind => (err instanceof DeliveryError ? err.kind : 'unknown');

// ------------------------------------------------------------------ email

/** `GoDevsFlow <hi@godevsflow.com>` or only the address. */
export function parseSender(from: string): { name: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+)>\s*$/.exec(from);
  return { name: m?.[1] || 'GoDevsFlow', email: m?.[2] ?? from.trim() };
}

interface MailOptions {
  from: string;
  /** Where answers go. Unset: to the sender's address. */
  replyTo?: string;
  website?: string;
  /** Refuse addresses that cannot exist, see `isInvented`. */
  refuseInvented?: boolean;
}

/** One line, so that no text can add a header of its own. */
const subjectOf = (msg: OutgoingMessage) => msg.title.replace(/\s+/g, ' ').trim().slice(0, 200);
const refuseIfInvented = (o: MailOptions, to: string) => {
  if (o.refuseInvented && isInvented(to)) throw new PermanentDeliveryError('Not sent: this address is a made-up one', 'address');
};

// ------------------------------------------------------------------ email (Brevo API)

export interface BrevoOptions extends MailOptions { apiKey: string; apiBase?: string; fetchImpl?: typeof fetch; timeoutMs?: number }

/**
 * https://developers.brevo.com/reference/send-transac-email. HTTPS only, so it also works where a host blocks the mail
 * ports. Brevo's own words are left out of the errors: they may name an address, or the server's IP address.
 */
export function createBrevoAdapter(o: BrevoOptions): DeliveryAdapter {
  const doFetch = o.fetchImpl ?? fetch;
  const sender = parseSender(o.from);
  const replyTo = o.replyTo ?? sender.email;
  const footer = { replyTo, website: o.website };
  const plain = (s: string) => s.replace(/\{(?=[{%])/g, '{ ');
  return {
    channel: 'email', name: 'brevo', configured: true,
    async send(to, msg) {
      refuseIfInvented(o, to);
      let res: Response;
      try {
        res = await doFetch(`${(o.apiBase ?? 'https://api.brevo.com/v3').replace(/\/$/, '')}/smtp/email`, {
          method: 'POST',
          headers: { 'api-key': o.apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender, to: [{ email: to }], replyTo: { email: replyTo }, subject: plain(subjectOf(msg)),
            // Brevo fills in {{ … }} and {% … %} itself. A business may have typed them; here they are only text.
            htmlContent: mailHtml(msg, footer).replace(/\{(?=[{%])/g, '&#123;'), textContent: plain(mailText(msg, footer)),
            ...(msg.id ? { headers: { idempotencyKey: msg.id } } : {}),
          }),
          // The key must not follow a redirect to another server.
          redirect: 'error',
          signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
        });
      } catch (err) {
        const late = (err as Error).name === 'TimeoutError';
        throw new DeliveryError(late ? 'Brevo did not answer in time' : 'Brevo could not be reached', late ? 'timeout' : 'unreachable');
      }
      const answer = (await res.json().catch(() => ({}))) as { messageId?: string; code?: string; message?: string };
      if (res.ok) return { id: answer.messageId };
      const code = typeof answer.code === 'string' && /^[\w -]{1,60}$/.test(answer.code) ? answer.code : '';
      // An earlier try of this very message got through, only its answer was lost. Brevo remembers it for 30 minutes.
      if (msg.id && res.status === 400 && /^(duplicate_parameter|duplicate_request|Request already processed)$/.test(code)) return { id: undefined };
      const what = `Brevo answered ${res.status}${code ? ` (${code})` : ''}`;
      if (res.status === 429) throw new DeliveryError(what, 'busy');
      if (res.status >= 500 || res.status === 408) throw new DeliveryError(what, 'unreachable');
      if (res.status === 402 || /credits/i.test(code)) throw new PermanentDeliveryError(what, 'limit');
      if (res.status === 401 || res.status === 403 || /unauthorized|permission_denied|api-key|authentication failed|under_validation/i.test(code)) {
        // A wrong key and a server whose address is blocked get the same code. Brevo's own words name the address, so they are read here, not kept.
        const said = typeof answer.message === 'string' ? answer.message : '';
        const why = /\bIPs?\b/i.test(said) ? ': it blocks the IP address of this server' : /\bkey\b/i.test(said) ? ': it does not know this key' : /validat|activat|suspend/i.test(said) ? ': the account is not active yet' : '';
        throw new PermanentDeliveryError(what + why, 'login');
      }
      if (/domain|dns|dmarc|sender/i.test(code)) throw new PermanentDeliveryError(what, 'sender');
      throw new PermanentDeliveryError(what, 'refused');
    },
  };
}

// ------------------------------------------------------------------ email (SMTP)

export interface SmtpOptions extends MailOptions {
  host: string;
  port: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  /** Tests against a local server without a certificate. */
  ignoreTls?: boolean;
}

/**
 * Endings that nobody can own: the reserved ones and `.demo` of our demo businesses. Mail to them always comes back, and mail
 * providers block senders for that.
 */
export const isInvented = (address: string) => /(\.(demo|test|example|invalid|localhost)|[@.]example\.(com|net|org))>?\s*$/i.test(address);

/** From the codes nodemailer and the server give, never from their text: that often repeats the address. */
function smtpFailure(err: unknown): DeliveryError {
  if (err instanceof DeliveryError) return err;
  const { code, responseCode: reply, command } = err as { code?: string; responseCode?: number; command?: string };
  const what = `The mail server ${reply ? `answered ${reply}` : `could not be used (${code ?? 'no answer'})`}`;
  if (code === 'EAUTH') return new PermanentDeliveryError(what, 'login');
  // 5xx replies are permanent (bad mailbox, policy); 4xx and network errors are worth retrying.
  if (reply && reply >= 500) return new PermanentDeliveryError(what, command === 'RCPT TO' ? 'address' : command === 'MAIL FROM' ? 'sender' : 'refused');
  if (reply) return new DeliveryError(what, 'busy');
  return new DeliveryError(what, code === 'ETIMEDOUT' ? 'timeout' : 'unreachable');
}

export function createSmtpAdapter(o: SmtpOptions): DeliveryAdapter {
  const transport = nodemailer.createTransport({
    host: o.host, port: o.port, secure: Boolean(o.secure),
    auth: o.user ? { user: o.user, pass: o.pass ?? '' } : undefined,
    // With a password, a server that offers no encryption is refused rather than told the password in clear text.
    requireTLS: Boolean(o.user) && !o.secure && !o.ignoreTls,
    ignoreTLS: o.ignoreTls, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000,
  });
  const sender = parseSender(o.from);
  const replyTo = o.replyTo ?? sender.email;
  const footer = { replyTo, website: o.website };
  return {
    channel: 'email', name: 'smtp', configured: true,
    async send(to, msg) {
      refuseIfInvented(o, to);
      try {
        const info = await transport.sendMail({
          from: { name: sender.name, address: sender.email }, to: { name: '', address: to }, replyTo, subject: subjectOf(msg), text: mailText(msg, footer), html: mailHtml(msg, footer),
          // The same on every try, so that a mail program shows it once.
          ...(msg.id ? { messageId: `<${msg.id}@${sender.email.split('@')[1]}>` } : {}),
        });
        if (info.rejected?.length) throw new PermanentDeliveryError('Recipient rejected', 'address');
        return { id: info.messageId };
      } catch (err) {
        throw smtpFailure(err);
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
      if (!phone) throw new PermanentDeliveryError('Not a valid mobile number', 'address');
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
    if (!config.SMTP_FROM) return notConfigured('email');
    const mail: MailOptions = { from: config.SMTP_FROM, replyTo: config.SMTP_REPLY_TO, website: config.APP_PUBLIC_URL, refuseInvented: config.isProd };
    if (config.BREVO_API_KEY) return createBrevoAdapter({ ...mail, apiKey: config.BREVO_API_KEY });
    if (!config.SMTP_HOST) return notConfigured('email');
    return createSmtpAdapter({ ...mail, host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_SECURE === '1', user: config.SMTP_USER, pass: config.SMTP_PASS });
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
