// @vitest-environment jsdom
/** The GST switch of TeamGoDevs as the seller. That no GST is charged without a GSTIN is tested in the API. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePlatform } from '../src/lib/session';
import { answered } from '../src/lib/wake';
import { SettingsTab } from '../src/platform/pages/BillingPages';

answered();

const bare = { legalName: 'TeamGoDevs', gstin: null, pan: null, state: 'Tamil Nadu', email: 'hi@godevsflow.com', phone: null, address: null, bank: null, sac: '998315', gstRate: 0, invoicePrefix: 'TGD', paymentTermsDays: 7, graceDays: 7, industryChangeMonths: 12, industryChangeExtra: 'granted' };
let stored: object, saved: Record<string, unknown>[];
beforeEach(() => {
  saved = [];
  usePlatform.setState({ user: { role: 'super_admin' } as never });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit = {}) => {
    if (init.method === 'PUT') saved.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify(stored), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = async (settings: object) => {
  stored = settings;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsTab /></QueryClientProvider>);
  return await screen.findByRole<HTMLInputElement>('checkbox', { name: /Registered under GST/ });
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

it('an unregistered seller without phone, address or bank can save, and charges no GST', async () => {
  expect((await show(bare)).checked).toBe(false);
  expect(screen.queryByLabelText('GSTIN')).toBeNull();
  save();
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ gstin: '', gstRate: 0, pan: '', phone: '' });
  // The server takes "left out" for these, but not null.
  expect(Object.values(saved[0]!)).not.toContain(null);
});

it('switched on it asks for the GSTIN and offers 18%', async () => {
  fireEvent.click(await show(bare));
  save();
  expect(await screen.findByText('Enter the GSTIN, or switch GST off')).toBeTruthy();
  expect(saved).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('GSTIN'), { target: { value: '33ABCDE1234F1Z5' } });
  save();
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ gstin: '33ABCDE1234F1Z5', gstRate: 1800 });
});

it('switched off again it removes the number and the rate', async () => {
  const box = await show({ ...bare, gstin: '33ABCDE1234F1Z5', gstRate: 1800 });
  await waitFor(() => expect(box.checked).toBe(true));
  fireEvent.click(box);
  save();
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ gstin: '', gstRate: 0 });
});

it('saves what is shown, even when clicked in the moment the form appears', async () => {
  stored = bare;
  let clicked = false;
  const watch = new MutationObserver(() => {
    const button = screen.queryByRole('button', { name: 'Save settings' });
    if (button && !clicked) { clicked = true; fireEvent.click(button); }
  });
  watch.observe(document.body, { childList: true, subtree: true });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsTab /></QueryClientProvider>);
  await waitFor(() => expect(saved).toHaveLength(1));
  watch.disconnect();
  expect(saved[0]).toMatchObject({ legalName: 'TeamGoDevs', gstin: '', gstRate: 0 });
});
