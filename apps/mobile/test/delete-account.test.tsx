import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import DeleteAccount from '@/app/delete-account';
import { signIn, signOut, useSession } from '@/session/store';
import { calls, fail, offline, server, session, store, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const info = (over = {}) => ({ isOwner: false, organizationName: 'Asha Stores', closureDays: 30, closure: null, ...over });

const open = async (reply: (c: Call) => ReturnType<Parameters<typeof server>[0]>) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session()) } : c.path === '/auth/logout' ? { status: 204 } : reply(c)));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}><DeleteAccount /></QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); });

test('staff: needs the password and the word, then signs out and clears the phone', async () => {
  await open((c) => (c.method === 'GET' ? { status: 200, body: info() } : { status: 200, body: { reference: 'DEL-1' } }));
  const go = await screen.findByRole('button', { name: 'Delete my account' });
  expect(go).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Password'), 'secret');
  await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  await waitFor(() => expect(useSession.getState().status).toBe('signed-out'));
  expect(calls.find((c) => c.path === '/account/deletion' && c.method === 'POST')?.body).toEqual({ password: 'secret', confirm: 'DELETE' });
  expect(useSession.getState().notice).toContain('DEL-1');
  await waitFor(() => expect([...store.values()].join()).not.toMatch(/refresh-|a@b\.co/));
  expect(useSession.getState().email).toBe('');
});

test('a space that the keyboard adds after DELETE does no harm', async () => {
  await open((c) => (c.method === 'GET' ? { status: 200, body: info() } : { status: 200, body: { reference: 'DEL-3' } }));
  await fireEvent.changeText(await screen.findByLabelText('Password'), 'secret');
  await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE ');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  await waitFor(() => expect(calls.find((c) => c.path === '/account/deletion' && c.method === 'POST')?.body).toEqual({ password: 'secret', confirm: 'DELETE' }));
  await waitFor(() => expect(useSession.getState().status).toBe('signed-out'));
});

test('a wrong password keeps the person signed in and says why', async () => {
  await open((c) => (c.method === 'GET' ? { status: 200, body: info() } : fail(400, 'VALIDATION_FAILED', 'That password is not correct')));
  await fireEvent.changeText(await screen.findByLabelText('Password'), 'nope');
  await fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  expect(await screen.findByText('That password is not correct')).toBeTruthy();
  expect(useSession.getState().status).toBe('signed-in');
});

test('owner: types the business name to close it, and can keep a business that is closing', async () => {
  let closure: object | null = null;
  await open((c) => {
    if (c.path === '/account/business-closure') closure = { reference: 'DEL-2', dueAt: '2027-01-22T00:00:00.000Z' };
    if (c.path === '/account/business-closure/cancel') closure = null;
    return { status: 200, body: c.method === 'GET' ? info({ isOwner: true, closure }) : {} };
  });
  await fireEvent.changeText(await screen.findByLabelText('Password'), 'secret');
  await fireEvent.changeText(screen.getByLabelText('Type the business name: Asha Stores'), 'Asha Stores');
  await fireEvent.press(screen.getByRole('button', { name: 'Close this business' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Keep the business' }));
  expect(await screen.findByRole('button', { name: 'Close this business' })).toBeTruthy();
  expect(useSession.getState().status).toBe('signed-in');
});
