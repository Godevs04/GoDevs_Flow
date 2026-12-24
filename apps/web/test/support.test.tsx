// @vitest-environment jsdom
/** What customers and staff are offered by the support screens. The rules themselves are tested in the API. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HelpConversationPage, HelpPage } from '../src/app/pages/HelpPage';
import { forgetOnceKeys } from '../src/lib/api';
import { usePlatform } from '../src/lib/session';
import { HelpdeskConversationPage } from '../src/platform/pages/HelpdeskPages';
import { HelpdeskSettingsPage } from '../src/platform/pages/HelpdeskSettings';
import { answered } from '../src/lib/wake';

// The stand-in server is awake; waking up has its own tests in wake.test.tsx.
answered();

let calls: { path: string; method: string; body: Record<string, unknown>; key: string | null }[] = [];
let replies: Record<string, { status?: number; body: unknown } | (() => { status?: number; body: unknown })> = {};
beforeEach(() => {
  calls = [];
  replies = { 'GET /support/conversations': { body: { items: [], total: 0 } }, 'GET /support/calls': { body: { items: [] } }, 'GET /platform/helpdesk/staff': { body: { items: [{ id: 's', name: 'Ravi' }] } }, 'GET /platform/helpdesk/settings': { body: settings } };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '').split('?')[0]!;
    const method = init.method ?? 'GET';
    calls.push({ path, method, body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}, key: new Headers(init.headers).get('idempotency-key') });
    const found = replies[`${method} ${path}`] ?? { status: 404, body: {} };
    const r = typeof found === 'function' ? found() : found;
    return r.status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); forgetOnceKeys(); });

const settings = { emailEnabled: false, ticketsEnabled: false, chatEnabled: false, phoneEnabled: false, supportEmail: null, timezone: 'Asia/Kolkata', hours: {}, holidays: [], slotMinutes: 30, slotCapacity: 1, bookAheadDays: 14, noticeMinutes: 120, targets: {}, mailConfigured: false, available: [], openNow: false, opensAt: null };
const support = (over: object = {}) => ({ body: { channels: [], email: null, timezone: 'Asia/Kolkata', hours: [], holidays: [], openNow: false, opensAt: null, seesAll: false, unread: 0, slotMinutes: 30, ...over } });
const show = (path: string, routes: [string, React.ReactNode][]) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><Routes>{routes.map(([p, el]) => <Route key={p} path={p} element={el} />)}</Routes></MemoryRouter></QueryClientProvider>);
const help = () => show('/app/help', [['/app/help', <HelpPage key="a" />], ['/app/help/:id', <p key="b">conversation opened</p>]]);

it('offers no channel that is switched off', async () => {
  replies['GET /support'] = support();
  help();
  expect(await screen.findByText('Support in the app is not open yet.')).toBeTruthy();
  for (const name of ['New request', 'Chat', 'Book a call']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText('Email')).toBeNull();
});

it('sends a request once, also when it is sent again after a lost answer', async () => {
  replies['GET /support'] = support({ channels: ['ticket'] });
  let lost = true;
  replies['POST /support/conversations'] = () => { if (lost) { lost = false; throw new TypeError('no connection'); } return { status: 201, body: { id: 'c1', number: 'SUP-000001' } }; };
  help();
  fireEvent.click(await screen.findByRole('button', { name: 'New request' }));
  fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'Printer' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'It prints nothing' } });
  const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
  const sent = () => calls.filter((c) => c.method === 'POST' && c.path === '/support/conversations');
  fireEvent.click(send);
  await waitFor(() => { expect(sent()).toHaveLength(1); expect(send.disabled).toBe(false); });
  fireEvent.click(send);
  expect(await screen.findByText('conversation opened')).toBeTruthy();
  expect(sent().map((c) => c.body)).toEqual(Array(2).fill({ channel: 'ticket', subject: 'Printer', category: 'problem', urgency: 'normal', message: 'It prints nothing' }));
  expect(sent()[0]!.key).toBeTruthy();
  expect(sent()[0]!.key).toBe(sent()[1]!.key);
});

it('offers a request instead of a chat outside the hours', async () => {
  replies['GET /support'] = support({ channels: ['ticket', 'chat'], hours: [{ day: 1, from: '10:00', to: '18:00' }], opensAt: '2027-01-04T04:30:00.000Z' });
  help();
  fireEvent.click(await screen.findByRole('button', { name: 'Chat' }));
  expect(await screen.findByText('Chat is closed now')).toBeTruthy();
  expect(screen.getByText(/It opens Mon.*10:00 am \(India time\)/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start chat' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Write a request' }));
  expect(await screen.findByLabelText('Subject')).toBeTruthy();
});

const message = { id: 'm1', from: 'support', name: 'GoDevsFlow support', body: '<img src=x onerror=alert(1)>', at: '2026-12-24T06:00:00.000Z', files: [] };
it('shows a message as text, marks it as read, and gives no box when it is closed', async () => {
  replies['GET /support/conversations/c1'] = { body: { id: 'c1', number: 'SUP-000001', channel: 'ticket', subject: 'Printer', category: 'problem', status: 'closed', createdAt: message.at, lastMessageAt: message.at, createdBy: 'Asha', own: true, unread: true, canWrite: false, messages: [message] } };
  replies['POST /support/conversations/c1/read'] = { status: 204, body: null };
  show('/app/help/c1', [['/app/help/:id', <HelpConversationPage key="a" />]]);
  expect(await screen.findByText(message.body)).toBeTruthy();
  expect(document.querySelector('img')).toBeNull();
  expect(await screen.findByRole('heading', { name: 'Printer' })).toBeTruthy();
  expect(screen.queryByLabelText('Write a message')).toBeNull();
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/c1/read'))).toBe(true));
});

const detail = { id: 'c1', number: 'SUP-000001', channel: 'ticket', subject: 'Printer', category: 'problem', urgency: 'high', priority: null, status: 'open', assigneeId: null, assignee: null, organization: { id: 'o', name: 'Shop' }, createdBy: { id: 'u', name: 'Asha', email: 'a@example.test', status: 'active' }, createdAt: message.at, lastMessageAt: message.at, waitingSince: message.at, unread: true, late: false, messages: [message], internal: [] };
const desk = async (role: 'operator' | 'support') => {
  usePlatform.setState({ status: 'signed-in', user: { userId: 's', name: 'Ravi', email: 'r@example.test', role } });
  replies['GET /platform/helpdesk/conversations/c1'] = { body: detail };
  replies['POST /platform/helpdesk/conversations/c1/read'] = { status: 204, body: null };
  show('/platform-admin/helpdesk/c1', [['/platform-admin/helpdesk/:id', <HelpdeskConversationPage key="a" />]]);
  await screen.findByRole('heading', { name: 'Printer' });
};

it('lets read-only staff read and not answer', async () => {
  await desk('support');
  expect(screen.getByText('Your role can read this and cannot answer.')).toBeTruthy();
  expect(screen.queryByLabelText('Answer to the customer')).toBeNull();
  expect(screen.queryByLabelText('Internal note')).toBeNull();
  expect(screen.getByLabelText<HTMLSelectElement>('Status').disabled).toBe(true);
  expect(calls.some((c) => c.method === 'POST')).toBe(false);
});

it('keeps an internal note and an answer apart', async () => {
  await desk('operator');
  replies['POST /platform/helpdesk/conversations/c1/notes'] = { status: 201, body: {} };
  replies['POST /platform/helpdesk/conversations/c1/messages'] = { status: 201, body: { ...message, mail: 'not_configured' } };
  fireEvent.change(screen.getByLabelText('Internal note'), { target: { value: 'Looks like a driver' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
  await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>('Internal note').value).toBe(''));
  expect(calls.filter((c) => c.path.endsWith('/messages'))).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Answer to the customer'), { target: { value: 'Please restart it' } });
  fireEvent.click(screen.getByLabelText('Mark as resolved'));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(calls.find((c) => c.path.endsWith('/messages'))?.body).toEqual({ body: 'Please restart it', status: 'resolved' }));
});

it('does not let email be switched on without mail, and starts with no targets', async () => {
  usePlatform.setState({ status: 'signed-in', user: { userId: 's', name: 'Ravi', email: 'r@example.test', role: 'super_admin' } });
  show('/platform-admin/helpdesk/settings', [['/platform-admin/helpdesk/settings', <HelpdeskSettingsPage key="a" />]]);
  expect((await screen.findByLabelText<HTMLInputElement>(/^Email/)).disabled).toBe(true);
  expect(screen.getByText(/This server cannot send mail yet\. Customers see answers/)).toBeTruthy();
  for (const p of ['Low', 'Normal', 'High', 'Urgent']) expect(screen.getByLabelText<HTMLInputElement>(p).value).toBe('');
});
