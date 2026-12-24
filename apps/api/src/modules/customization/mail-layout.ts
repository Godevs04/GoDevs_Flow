/**
 * The one look of every email: a table layout with inline styles, because mail programs ignore most of CSS. No pictures
 * and nothing loaded from outside, so it looks the same when a mail program blocks them. Every value is escaped.
 */
import type { OutgoingMessage } from './delivery.adapters';

const C = { deep: '#082327', emerald: '#00B86B', mint: '#65E6B0', white: '#FFFFFF', page: '#EEF4F2', ink: '#1B3438', quiet: '#5A6F72', line: '#DCE6E3' };
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export interface MailFooter { replyTo?: string; website?: string }

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const isWeb = (link?: string): link is string => Boolean(link && /^https?:\/\//i.test(link));
const paragraphs = (body?: string) => (body ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

export function mailText(m: OutgoingMessage, f: MailFooter = {}): string {
  const said = [m.body, m.link ? `${m.button ?? 'Open'}: ${m.link}` : ''].filter(Boolean).join('\n\n') || m.title;
  return [said, ['--', 'GoDevsFlow, a TeamGoDevs product', f.website, f.replyTo ? `Questions? ${f.replyTo}` : ''].filter(Boolean).join('\n')].join('\n\n');
}

export function mailHtml(m: OutgoingMessage, f: MailFooter = {}): string {
  const text = (s: string) => escapeHtml(s).replace(/\n/g, '<br>');
  const body = paragraphs(m.body).map((p) => `<p style="margin:0 0 16px;${FONT};font-size:15px;line-height:1.6;color:${C.ink}">${text(p)}</p>`).join('');
  const link = isWeb(m.link) ? escapeHtml(m.link) : null;
  const action = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-radius:8px;background:${C.emerald}"><a href="${link}" style="display:inline-block;padding:13px 26px;${FONT};font-size:15px;font-weight:700;color:${C.deep};text-decoration:none">${escapeHtml(m.button ?? 'Open')}</a></td></tr></table>`
      + `<p style="margin:0 0 4px;${FONT};font-size:12.5px;line-height:1.5;color:${C.quiet}">If the button does not work, copy this address into your browser:</p><p style="margin:0;${FONT};font-size:12.5px;line-height:1.5;color:${C.quiet};word-break:break-all">${link}</p>`
    : m.link ? `<p style="margin:0;${FONT};font-size:14px;color:${C.quiet}">In the app: ${escapeHtml(m.link)}</p>` : '';
  const foot = [
    'GoDevsFlow, a TeamGoDevs product',
    isWeb(f.website) ? `<a href="${escapeHtml(f.website)}" style="color:${C.quiet}">${escapeHtml(f.website.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` : '',
    f.replyTo ? `Questions? <a href="mailto:${escapeHtml(f.replyTo)}" style="color:${C.quiet}">${escapeHtml(f.replyTo)}</a>` : '',
  ].filter(Boolean).join('<br>');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(m.title)}</title></head>`
    + `<body style="margin:0;padding:0;background:${C.page}"><div style="display:none;max-height:0;overflow:hidden">${escapeHtml((paragraphs(m.body)[0] ?? '').slice(0, 140))}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}"><tr><td align="center" style="padding:24px 12px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.white};border:1px solid ${C.line};border-radius:12px;overflow:hidden">`
    + `<tr><td style="background:${C.deep};border-bottom:3px solid ${C.emerald};padding:20px 28px;${FONT};font-size:19px;font-weight:700;color:${C.white}">GoDevs<span style="color:${C.mint}">Flow</span></td></tr>`
    + `<tr><td style="padding:28px"><h1 style="margin:0 0 16px;${FONT};font-size:21px;line-height:1.35;color:${C.deep}">${escapeHtml(m.title)}</h1>${body}${action}</td></tr>`
    + `<tr><td style="border-top:1px solid ${C.line};padding:18px 28px;${FONT};font-size:12.5px;line-height:1.6;color:${C.quiet}">${foot}</td></tr>`
    + '</table></td></tr></table></body></html>';
}
