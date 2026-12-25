/**
 * The one look of every email: a table layout with inline styles, because mail programs ignore most of CSS. The only
 * picture is our banner, from our own website and the same for everybody, so it tells nothing about who opened a mail.
 * Many mail programs hide pictures at first: the name then stands there as text. Every value is escaped.
 */
import type { MailTone, OutgoingMessage } from './delivery.adapters';

const C = { deep: '#082327', emerald: '#00B86B', button: '#007F4C', white: '#FFFFFF', page: '#F1F6F4', soft: '#F7FAF9', ink: '#23343A', quiet: '#5A6F72', line: '#DFE8E5' };
const TONES: Record<MailTone, { ink: string; back: string }> = {
  normal: { ink: '#05663F', back: '#E8F7EF' },
  attention: { ink: '#7A4A00', back: '#FFF3DC' },
  problem: { ink: '#9B1C1C', back: '#FDECEC' },
};
const FONT = "font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const BANNER = '/brand/email-banner-900x180.jpg';

export interface MailFooter { replyTo?: string; website?: string }

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const isWeb = (link?: string): link is string => Boolean(link && /^https?:\/\//i.test(link));
const paragraphs = (body?: string) => (body ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
const table = (style: string, inside: string, more = '') => `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${more} style="${style}">${inside}</table>`;

/** The label, the amount and the details only repeat what title and body say, so they are left out here. */
export function mailText(m: OutgoingMessage, f: MailFooter = {}): string {
  const said = [m.body, m.link ? `${m.button ?? 'Open'}: ${m.link}` : '', m.note].filter(Boolean).join('\n\n') || m.title;
  return [said, ['--', 'GoDevsFlow, a TeamGoDevs product', f.website, f.replyTo ? `Questions? ${f.replyTo}` : ''].filter(Boolean).join('\n')].join('\n\n');
}

function header(site: string | null) {
  // Shown as it is where pictures are blocked, and on a test server without a public website.
  const name = `${FONT};font-size:24px;font-weight:700;color:${C.deep}`;
  return site?.startsWith('https://')
    ? `<td align="center" style="padding:10px 0 6px"><img src="${escapeHtml(site)}${BANNER}" width="600" alt="GoDevsFlow" style="display:block;width:100%;max-width:600px;height:auto;border:0;text-align:center;${name};line-height:60px"></td>`
    : `<td align="center" style="padding:28px 20px 24px;${name}">GoDevs<span style="color:${C.button}">Flow</span></td>`;
}

function details(m: OutgoingMessage) {
  if (!m.amount && !m.facts?.length) return '';
  const amount = m.amount
    ? `<tr><td colspan="2" style="padding:18px 20px 16px;${FONT}"><div style="font-size:13px;line-height:1.4;color:${C.quiet}">${escapeHtml(m.amount.label)}</div><div style="margin-top:4px;font-size:28px;line-height:1.25;font-weight:700;color:${C.deep}">${escapeHtml(m.amount.value)}</div></td></tr>`
    : '';
  const rows = (m.facts ?? []).map(([label, value], i) => {
    const edge = i > 0 || amount ? `border-top:1px solid ${C.line};` : '';
    return `<tr><td style="${edge}padding:12px 8px 12px 20px;${FONT};font-size:14px;line-height:1.45;color:${C.quiet}">${escapeHtml(label)}</td><td align="right" style="${edge}padding:12px 20px 12px 8px;${FONT};font-size:14px;line-height:1.45;font-weight:600;color:${C.deep}">${escapeHtml(value)}</td></tr>`;
  }).join('');
  return table(`margin:8px 0 24px;background:${C.soft};border:1px solid ${C.line};border-radius:10px;border-collapse:separate`, amount + rows, ' width="100%"');
}

export function mailHtml(m: OutgoingMessage, f: MailFooter = {}): string {
  const text = (s: string) => escapeHtml(s).replace(/\n/g, '<br>');
  const site = isWeb(f.website) ? f.website.replace(/\/+$/, '') : null;
  const tone = TONES[m.tone ?? 'normal'];
  const label = m.label ? `<div style="margin:0 0 14px"><span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${tone.back};${FONT};font-size:12px;line-height:1.5;font-weight:600;color:${tone.ink}">${escapeHtml(m.label)}</span></div>` : '';
  const body = paragraphs(m.body).map((p) => `<p style="margin:0 0 16px;${FONT};font-size:15px;line-height:1.65;color:${C.ink}">${text(p)}</p>`).join('');
  const link = isWeb(m.link) ? escapeHtml(m.link) : null;
  const small = `${FONT};font-size:12.5px;line-height:1.55;color:${C.quiet}`;
  const action = link
    ? table('margin:8px 0 24px', `<tr><td bgcolor="${C.button}" style="border-radius:8px;background:${C.button};mso-padding-alt:14px 30px"><a href="${link}" style="display:inline-block;padding:14px 30px;${FONT};font-size:15px;line-height:1.3;font-weight:600;color:${C.white};text-decoration:none">${escapeHtml(m.button ?? 'Open')}</a></td></tr>`)
      + `<p style="margin:0;${small}">If the button does not work, copy this address into your browser:<br><a href="${link}" style="color:${C.button};word-break:break-all">${link}</a></p>`
    : m.link ? `<p style="margin:0;${FONT};font-size:14px;color:${C.quiet}">In the app: ${escapeHtml(m.link)}</p>` : '';
  const note = m.note ? `<p style="margin:24px 0 0;padding:12px 16px;border-left:3px solid ${C.emerald};background:${C.soft};${small}">${text(m.note)}</p>` : '';
  const to = (path: string, words: string) => `<a href="${escapeHtml(site!)}${path}" style="color:${C.quiet};text-decoration:underline">${words}</a>`;
  const foot = [
    f.replyTo ? `Questions? Write to <a href="mailto:${escapeHtml(f.replyTo)}" style="color:${C.button};font-weight:600;text-decoration:none">${escapeHtml(f.replyTo)}</a>` : '',
    site ? [to('', escapeHtml(site.replace(/^https?:\/\//, ''))), to('/support', 'Support'), to('/privacy', 'Privacy'), to('/terms', 'Terms')].join(' &nbsp;&middot;&nbsp; ') : '',
    'GoDevsFlow, a TeamGoDevs product',
  ].filter(Boolean).map((x) => `<p style="margin:0 0 8px;${small}">${x}</p>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(m.title)}</title>`
    + '<style>@media (max-width:480px){.pad{padding-left:22px !important;padding-right:22px !important}}</style></head>'
    + `<body style="margin:0;padding:0;background:${C.page}"><div style="display:none;max-height:0;overflow:hidden">${escapeHtml((paragraphs(m.body)[0] ?? '').slice(0, 140))}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}"><tr><td align="center" style="padding:28px 12px">`
    // Outlook on Windows does not know max-width.
    + '<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->'
    + table(`max-width:600px;background:${C.white};border:1px solid ${C.line};border-top:4px solid ${C.emerald};border-radius:12px;border-collapse:separate;overflow:hidden`,
      `<tr>${header(site)}</tr>`
      + `<tr><td class="pad" style="border-top:1px solid ${C.line};padding:32px 40px 36px">${label}<h1 style="margin:0 0 16px;${FONT};font-size:23px;line-height:1.35;font-weight:700;color:${C.deep}">${escapeHtml(m.title)}</h1>${body}${details(m)}${action}${note}</td></tr>`, ' width="100%"')
    + table('max-width:600px', `<tr><td class="pad" align="center" style="padding:22px 40px 8px">${foot}</td></tr>`, ' width="100%"')
    + '<!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>';
}
