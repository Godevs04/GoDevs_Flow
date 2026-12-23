/** Sends one message to an address a customer typed in. The address must never lead into our own network. */
import { createHmac } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { config } from '../../config';

const bad4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) bad4.addSubnet(net, bits);
// Of IPv6 only ordinary public addresses, without the ranges that carry an IPv4 address inside.
const good6 = new BlockList();
good6.addSubnet('2000::', 3, 'ipv6');
const bad6 = new BlockList();
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) bad6.addSubnet(net, bits, 'ipv6');
export const isPublicAddress = (ip: string) => (isIP(ip) === 4 ? !bad4.check(ip) : isIP(ip) === 6 && good6.check(ip, 'ipv6') && !bad6.check(ip, 'ipv6'));

/** Only for tests, which have to receive on this machine. */
let localAllowed = false;
export const allowLocalForTests = (on: boolean) => { localAllowed = config.isTest && on; };

/** Why an address cannot be used, or null. What its name resolves to is checked again at every connection. */
export function urlProblem(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return 'Enter a full address, like https://example.com/hook'; }
  if (localAllowed) return null;
  if (u.protocol !== 'https:') return 'The address must begin with https://';
  if (u.port) return 'Leave out the port: messages go to the standard https port';
  if (u.username || u.password) return 'The address must not contain a user name or password';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) ? !isPublicAddress(host) : !host.includes('.') || /\.(localhost|local|internal|test|invalid|home\.arpa)$/i.test(host)) return 'This address is not on the public internet';
  return null;
}

/** Refuses a name that resolves to a private address. The connection uses exactly the addresses checked here. */
const safeLookup: LookupFunction = (host, options, done) => {
  dnsLookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err, '', 0);
    if (!found.length || (!localAllowed && found.some((a) => !isPublicAddress(a.address)))) return done(new Error('The address is not on the public internet'), '', 0);
    if (options.all) return (done as unknown as (e: null, a: typeof found) => void)(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });
};

/** `t` is part of what is signed, so an old message cannot be presented as a new one. */
export const signature = (secret: string, body: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

export interface SendResult { ok: boolean; status: number | null; error: string | null }

/** Never throws. Does not follow redirects, and does not read what comes back. */
export function sendWebhook(url: string, secret: string, body: string, headers: Record<string, string>): Promise<SendResult> {
  const problem = urlProblem(url);
  if (problem) return Promise.resolve({ ok: false, status: null, error: problem });
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'POST', lookup: safeLookup, agent: false, signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'user-agent': 'GoDevsFlow-Webhooks/1', 'gdf-signature': signature(secret, body), ...headers },
    }, (res) => {
      const status = res.statusCode ?? 0;
      res.destroy();
      const ok = status >= 200 && status < 300;
      resolve({ ok, status, error: ok ? null : status >= 300 && status < 400 ? 'The address answered with a redirect. Enter the final address.' : `The address answered with ${status}` });
    });
    req.on('error', (e: NodeJS.ErrnoException) => resolve({ ok: false, status: null, error: e.name === 'AbortError' || e.name === 'TimeoutError' ? 'No answer within 10 seconds' : (e.code ?? e.message).slice(0, 200) }));
    req.end(body);
  });
}
