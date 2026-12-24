/** Help & support on the phone. Which channels are on, the hours and every rule are decided by the server. */
import { SUPPORT_CATEGORIES, SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import type { ReactElement } from 'react';
import { AppState, Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Session } from '@/api/types';
import Notifications from '@/app/(tabs)/notifications';
import Profile from '@/app/(tabs)/profile';
import Conversation from '@/app/help/[id]';
import BookCall from '@/app/help/call';
import Chat from '@/app/help/chat';
import Help from '@/app/help/index';
import NewRequest from '@/app/help/new';
import { useUnsent } from '@/features/support/files';
import { signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
let mockFocused = true;
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => mockFocused }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-print', () => ({}));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const ID = '01a2a0ac-64c3-702a-be2e-3e86c0a1b2c3';
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, limit: 30 });
type Reply = { status: number; body?: unknown } | 'network';

const support = (over: object = {}) => ({ channels: [], email: null, timezone: 'Asia/Kolkata', hours: [], holidays: [], openNow: false, opensAt: null, seesAll: false, unread: 0, slotMinutes: 30, ...over });
const asked = { id: 'm1', from: 'customer', name: 'Asha Rao', body: 'It prints nothing', at: '2026-12-24T05:00:00.000Z', files: [] };
const answer = { id: 'm2', from: 'support', name: 'GoDevsFlow support', body: 'Is it switched on?', at: '2026-12-24T06:00:00.000Z', files: [] };
const conversation = (over: object = {}) => ({ id: ID, number: 'SUP-000001', channel: 'ticket', subject: 'Printer', category: 'problem', status: 'waiting_customer', createdAt: asked.at, lastMessageAt: answer.at, createdBy: 'Asha Rao', own: true, unread: false, canWrite: true, messages: [asked, answer], ...over });

/** `replies` answers what a test is about; everything else is an empty list. */
const open = async (el: ReactElement, replies: (c: Call) => Reply | undefined, over: Partial<Session> = {}) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session(over)) } : c.path === '/auth/logout' ? { status: 204 } : replies(c) ?? { status: 200, body: page([]) }));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
const ok = (body: unknown): Reply => ({ status: 200, body });
const posts = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);
const button = (name: string) => screen.getByRole('button', { name });
beforeEach(() => { mockParams = {}; mockFocused = true; offline(false); jest.clearAllMocks(); });
afterEach(async () => { jest.useRealTimers(); await signOut(); });

test('HELP-001 with every channel off it says so and leads to the website, not to a form', async () => {
  const visit = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await open(<Help />, (c) => (c.path === '/support' ? ok(support()) : undefined));
  expect(await screen.findByText(/Support in the app is not open yet/)).toBeTruthy();
  for (const name of ['New request', 'Chat', 'Book a call', 'Email']) expect(screen.queryByText(name)).toBeNull();
  expect(screen.queryByText('Calls')).toBeNull();
  await fireEvent.press(button('Open the contact page'));
  expect(visit).toHaveBeenCalledWith('https://godevsflow.com/contact');
});

test('HELP-002 only the channels that are on are offered, with the hours, and requests of others only to who may see them', async () => {
  const other = conversation({ id: 'c2', number: 'SUP-000002', subject: 'Export', own: false, createdBy: 'Bala', status: 'open', messages: undefined });
  await open(<Help />, (c) => (c.path === '/support' ? ok(support({ channels: ['ticket', 'chat'], seesAll: true, openNow: true, hours: [{ day: 1, from: '10:00', to: '18:00' }, { day: 7, from: '11:00', to: '13:00' }] }))
    : c.path.startsWith('/support/conversations') ? ok(page([conversation({ unread: true }), other])) : undefined));
  expect(await screen.findByText('Open now.')).toBeTruthy();
  expect(screen.queryByText('Book a call')).toBeNull();
  expect(screen.getByText('Requests of your business')).toBeTruthy();
  expect(await screen.findByText('New answer')).toBeTruthy();
  expect(screen.getByText(`SUP-000002 · ${SUPPORT_CATEGORIES.problem}`)).toBeTruthy();
  expect(screen.getByText(/^Bala · /)).toBeTruthy();
  await fireEvent.press(screen.getByText('Hours for chat and calls'));
  expect(await screen.findByText('Monday')).toBeTruthy();
  expect(screen.getByText('Sunday')).toBeTruthy();
  await fireEvent.press(screen.getByText('Finished'));
  await waitFor(() => expect(calls.some((c) => c.path.includes('state=finished'))).toBe(true));
  await fireEvent.press(screen.getByText('Printer'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/help/[id]', params: { id: ID } });
});

test('HELP-003 the profile leads there for everyone, with a mark for new answers', async () => {
  await open(<Profile />, (c) => (c.path === '/support' ? ok(support({ unread: 2 })) : undefined), { grants: [], activeModules: ['core'] });
  expect(await screen.findByText('2 new answers')).toBeTruthy();
  await fireEvent.press(screen.getByText('Help & support'));
  expect(router.push).toHaveBeenCalledWith('/help');
});

test('HELP-004 a new request: the server\'s message stands at its field, and the corrected one is a new request', async () => {
  let bad = true;
  await open(<NewRequest />, (c) => {
    if (c.method !== 'POST') return undefined;
    if (bad) { bad = false; return fail(400, 'VALIDATION_FAILED', 'Some fields need attention', { fields: { subject: 'At least 3 characters' } }); }
    return { status: 201, body: conversation() };
  });
  expect(button('Send')).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Subject'), '\u0007\u0007Pr');
  await fireEvent.changeText(screen.getByLabelText('Message'), 'It prints nothing');
  await fireEvent.press(button('Send'));
  expect(await screen.findByLabelText('Subject, At least 3 characters')).toBeTruthy();
  expect(screen.queryByText('Some fields need attention')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(/^Subject/), 'Printer');
  await fireEvent.press(button('Send'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/help/[id]', params: { id: ID } }));
  const [first, second] = posts('/support/conversations');
  expect(second!.body).toEqual({ channel: 'ticket', subject: 'Printer', category: 'problem', urgency: 'normal', message: 'It prints nothing' });
  expect(second!.headers['idempotency-key']).not.toBe(first!.headers['idempotency-key']);
});

test('HELP-005 after a lost reply the same request goes out with the same key, and its files after it', async () => {
  let lost = true;
  (File as unknown as { pickFileAsync: unknown }).pickFileAsync = jest.fn(async () => ({ canceled: false, result: { uri: 'file:///bill%201.pdf', name: 'bill%201.pdf' } }));
  await open(<NewRequest />, (c) => {
    if (c.path === '/support/conversations' && c.method === 'POST') { if (lost) { lost = false; return 'network'; } return ok(conversation()); }
    if (c.path === `/support/conversations/${ID}`) return ok(conversation());
    return c.path.endsWith('/files') ? { status: 201, body: {} } : undefined;
  });
  await fireEvent.changeText(screen.getByLabelText('Subject'), 'Printer');
  await fireEvent.changeText(screen.getByLabelText('Message'), 'It prints nothing');
  await fireEvent.press(button('Picture'));
  await fireEvent.press(await screen.findByText('Take a photo'));
  expect(await screen.findByText('picture-1.jpg')).toBeTruthy();
  await fireEvent.press(button('PDF'));
  expect(await screen.findByText('bill 1.pdf')).toBeTruthy();
  await fireEvent.press(button('Send'));
  expect(await screen.findByText(/No reply from the server/)).toBeTruthy();
  expect(calls.some((c) => c.path.endsWith('/files'))).toBe(false);
  await fireEvent.press(button('Send'));
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  const sent = posts('/support/conversations');
  expect(sent).toHaveLength(2);
  expect(sent[0]!.headers['idempotency-key']).toBeTruthy();
  expect(sent[1]!.headers['idempotency-key']).toBe(sent[0]!.headers['idempotency-key']);
  const files = posts(`/support/conversations/${ID}/messages/m1/files`);
  expect(files.map((c) => [c.headers['content-type'], c.headers['x-file-name']])).toEqual([['image/jpeg', 'picture-1.jpg'], ['application/pdf', 'bill%201.pdf']]);
});

test('HELP-006 a file that did not arrive is named, and can be sent again to its message', async () => {
  mockParams = { id: ID };
  let refuse = true;
  await open(<Conversation />, (c) => {
    if (c.path.endsWith('/files')) return refuse ? fail(503, 'UNAVAILABLE', 'The server is busy') : { status: 201, body: {} };
    return c.path.endsWith('/messages') ? { status: 201, body: { ...asked, id: 'm3' } } : c.path === '/support' ? ok(support()) : ok(conversation());
  });
  await fireEvent.changeText(await screen.findByLabelText('Write a message'), 'See the picture');
  await fireEvent.press(button('Picture'));
  await fireEvent.press(await screen.findByText('Take a photo'));
  await screen.findByText('picture-1.jpg');
  await fireEvent.press(button('Send'));
  expect(await screen.findByText('Your message was sent, but not picture-1.jpg. The server is busy')).toBeTruthy();
  refuse = false;
  await fireEvent.press(screen.getByText('Send again'));
  await waitFor(() => expect(useUnsent.getState().items).toEqual([]));
  expect(posts(`/support/conversations/${ID}/messages`)).toHaveLength(1);
  expect(posts(`/support/conversations/${ID}/messages/m3/files`)).toHaveLength(2);
});

test('HELP-007 outside the hours a chat says when it opens and offers a request', async () => {
  await open(<Chat />, (c) => (c.path === '/support' ? ok(support({ channels: ['ticket', 'chat'], opensAt: '2027-01-04T04:30:00.000Z' })) : undefined));
  expect(await screen.findByText('Chat is closed now')).toBeTruthy();
  expect(screen.getByText(/It opens Mon.*10:00 am \(India time\)\. You can write a request now\./i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start chat' })).toBeNull();
  await fireEvent.press(button('Write a request'));
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/help/new', params: {} });
});

test('HELP-008 a chat that closes while someone types keeps the words for a request; without requests none is offered', async () => {
  let now = support({ channels: ['ticket', 'chat'], openNow: true }) as object;
  await open(<Chat />, (c) => {
    if (c.method === 'POST') { now = support({ channels: ['ticket', 'chat'] }); return fail(409, 'INVALID_STATE', 'Chat is closed at the moment', { channel: 'chat' }); }
    return c.path === '/support' ? ok(now) : undefined;
  });
  await fireEvent.changeText(await screen.findByLabelText('How can we help?'), 'Hello');
  await fireEvent.press(button('Start chat'));
  await fireEvent.press(await screen.findByRole('button', { name: 'Write a request' }));
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/help/new', params: { message: 'Hello' } });
  now = support({ channels: ['chat'] });
  await act(async () => { await queryClient.invalidateQueries(); });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Write a request' })).toBeNull());
});

test('HELP-009 a chat that is already open is opened instead of a second one', async () => {
  await open(<Chat />, (c) => (c.method === 'POST' ? fail(409, 'CONFLICT', 'You already have a chat open', { conversationId: ID }) : c.path === '/support' ? ok(support({ channels: ['chat'], openNow: true })) : undefined));
  await fireEvent.changeText(await screen.findByLabelText('How can we help?'), 'Hello');
  await fireEvent.press(button('Start chat'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/help/[id]', params: { id: ID } }));
});

test('HELP-010 reading marks it as read once, an answer goes out, and a file opens through the share sheet', async () => {
  mockParams = { id: ID };
  let unread = true;
  const file = { id: 'f1', name: 'steps.pdf', mime: 'application/pdf', sizeBytes: 2048 };
  await open(<Conversation />, (c) => {
    if (c.path.endsWith('/read')) { unread = false; return { status: 204 }; }
    return c.path.endsWith('/messages') ? { status: 201, body: { ...asked, id: 'm3' } } : c.path === '/support' ? ok(support()) : ok(conversation({ unread, messages: [asked, { ...answer, files: [file] }] }));
  });
  expect(await screen.findByText('Is it switched on?')).toBeTruthy();
  await waitFor(() => expect(posts(`/support/conversations/${ID}/read`)).toHaveLength(1));
  await fireEvent.changeText(screen.getByLabelText('Write a message'), 'Yes, it is');
  await fireEvent.press(button('Send'));
  await waitFor(() => expect(screen.getByLabelText('Write a message').props.value).toBe(''));
  expect(posts(`/support/conversations/${ID}/messages`)[0]).toMatchObject({ body: { body: 'Yes, it is' }, headers: { 'idempotency-key': expect.any(String) } });
  await fireEvent.press(button('Open steps.pdf'));
  await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledWith('/cache/steps.pdf', { mimeType: 'application/pdf' }));
  expect(calls.find((c) => c.path === '/support/files/f1')?.headers.authorization).toBe('Bearer access-1');
  // Nothing of it stays on the phone.
  expect(new File('/cache', 'steps.pdf').exists).toBe(false);
  expect(posts(`/support/conversations/${ID}/read`)).toHaveLength(1);
});

test('HELP-011 a solved request can be written in again; a closed one has no box and offers a new request', async () => {
  mockParams = { id: ID };
  let status = 'waiting_customer';
  await open(<Conversation />, (c) => {
    if (c.path.endsWith('/resolve')) { status = 'resolved'; return ok(conversation({ status })); }
    return c.path === '/support' ? ok(support({ channels: ['ticket'] })) : ok(conversation({ status, canWrite: status !== 'closed' }));
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'It is solved' }));
  expect(await screen.findByText(/marked as solved/)).toBeTruthy();
  expect(screen.getByLabelText('Write a message')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'It is solved' })).toBeNull();
  status = 'closed';
  await act(async () => { await queryClient.invalidateQueries(); });
  expect(await screen.findByText('This is closed. For more help, start a new request and mention SUP-000001.')).toBeTruthy();
  expect(screen.queryByLabelText('Write a message')).toBeNull();
  expect(button('New request')).toBeTruthy();
});

test('HELP-012 a chat is looked at every few seconds, and not at all while the app is behind another one', async () => {
  mockParams = { id: ID };
  await open(<Conversation />, (c) => (c.path === '/support' ? ok(support()) : ok(conversation({ channel: 'chat' }))));
  await screen.findByRole('button', { name: 'End chat' });
  const looked = () => calls.filter((c) => c.path === `/support/conversations/${ID}`).length;
  const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const before = looked();
  await wait(5500);
  expect(looked()).toBe(before + 1);
  const listeners = (AppState.addEventListener as jest.Mock).mock.calls.filter(([e]) => e === 'change').map(([, fn]) => fn as (s: string) => void);
  await act(async () => { listeners.forEach((fn) => fn('background')); });
  await wait(5500);
  expect(looked()).toBe(before + 1);
  await act(async () => { listeners.forEach((fn) => fn('active')); });
  await waitFor(() => expect(looked()).toBe(before + 2));
});

test('HELP-013 a call whose time was just taken: says so at the time, and the next one is chosen by the person', async () => {
  const [ten, half] = ['2027-01-04T04:30:00.000Z', '2027-01-04T05:00:00.000Z'];
  let free = [ten, half];
  await open(<BookCall />, (c) => {
    if (c.path === '/support') return ok(support({ channels: ['phone'] }));
    if (c.path === '/support/calls/slots') return ok({ timezone: 'Asia/Kolkata', items: free.map((startsAt) => ({ startsAt })) });
    if (c.method !== 'POST') return undefined;
    if (free.length === 1) return { status: 201, body: {} };
    free = [half!];
    return fail(409, 'CONFLICT', 'This time is not free any more. Choose another.', { fields: { startsAt: 'Not free any more' } });
  });
  await fireEvent.press(await screen.findByLabelText('Time, Choose a time'));
  await fireEvent.press(await screen.findByText(/10:00 am/i));
  await fireEvent.changeText(screen.getByLabelText('Phone number'), '98765 43210');
  await fireEvent.changeText(screen.getByLabelText('What is it about'), 'GST setup');
  await fireEvent.press(button('Ask for this time'));
  expect(await screen.findByText('Not free any more')).toBeTruthy();
  await waitFor(() => expect(button('Ask for this time')).toBeDisabled());
  await fireEvent.press(screen.getByLabelText('Time, Choose a time'));
  await fireEvent.press(await screen.findByText(/10:30 am/i));
  expect(screen.queryByText('Not free any more')).toBeNull();
  await fireEvent.press(button('Ask for this time'));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  const [first, second] = posts('/support/calls');
  expect(second!.body).toEqual({ startsAt: half, phone: '98765 43210', topic: 'GST setup' });
  expect(second!.headers['idempotency-key']).not.toBe(first!.headers['idempotency-key']);
});

test('HELP-014 calls show their state and support\'s reason, and a planned one can be cancelled', async () => {
  const call = (id: string, over: object) => ({ id, phone: '9876543210', topic: `Topic ${id}`, startsAt: '2027-01-04T04:30:00.000Z', endsAt: '2027-01-04T05:00:00.000Z', status: 'confirmed', cancelReason: null, askedBy: 'Asha Rao', own: true, ...over });
  await open(<Help />, (c) => (c.path === '/support' ? ok(support({ channels: ['phone'] })) : c.path === '/support/calls' ? ok({ items: [call('a', { status: 'cancelled', cancelReason: 'Holiday' }), call('b', {})] }) : c.method === 'POST' ? ok({}) : undefined));
  expect(await screen.findByText('Support: Holiday')).toBeTruthy();
  await fireEvent.press(screen.getByText('Topic b'));
  await fireEvent.press(await screen.findByRole('button', { name: 'Cancel this call' }));
  expect(posts('/support/calls/b/cancel')).toHaveLength(0);
  await fireEvent.press(button('Cancel call'));
  await waitFor(() => expect(posts('/support/calls/b/cancel')).toHaveLength(1));
});

test('HELP-015 the alert about an answer opens that conversation, and one about a call opens the help screen', async () => {
  const note = (id: string, title: string, link: string) => ({ id, event: 'support', title, body: null, link, readAt: null, createdAt: answer.at });
  await open(<Notifications />, (c) => (c.path === '/notifications' ? ok({ items: [note('n1', 'Support answered SUP-000001', `/app/help/${ID}`), note('n2', 'Your call with support is confirmed', '/app/help')], unread: 2 }) : undefined));
  await fireEvent.press(await screen.findByText('Support answered SUP-000001'));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/help/[id]', params: { id: ID } });
  await fireEvent.press(screen.getByText('Your call with support is confirmed'));
  expect(router.push).toHaveBeenLastCalledWith('/help');
});

test('HELP-016 no more files than the server takes with one message', async () => {
  await open(<NewRequest />, () => undefined);
  for (let i = 1; i <= SUPPORT_LIMITS.filesPerMessage; i++) {
    await fireEvent.press(button('Picture'));
    await fireEvent.press(await screen.findByText('Take a photo'));
    await screen.findByText(`picture-${i}.jpg`);
  }
  expect(button('Picture')).toBeDisabled();
  expect(button('PDF')).toBeDisabled();
});
