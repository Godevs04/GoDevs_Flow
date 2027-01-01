// @vitest-environment jsdom
/** What a salon sees of the rate for beauty services. Which services it concerns is decided and tested in the API. */
import { FIRST_GST_RULES, setGstRules } from '@godevsflow/shared/billing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SalonServicesPage } from '../src/app/modules/salon/ServicesPage';
import { useTenant } from '../src/lib/session';
import { answered } from '../src/lib/wake';

answered();
let check: object, sent: { url: string; body: unknown }[];
const session = (gstScheme: string, credit: boolean) => useTenant.setState({ status: 'signed-in', branchId: 'b1', session: { user: { id: 'u', name: 'Asha', email: 'a@example.test' }, grants: ['*'], activeModules: ['core', 'salon'], branchAccess: { all: true, branchIds: [] }, organization: { gstScheme }, branches: [{ id: 'b1', chargesGst: true, gstCredit: credit }] } as never });
beforeEach(() => {
  sent = [];
  session('no_credit', false);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url.includes('/auth/refresh')) return new Response(JSON.stringify({ accessToken: 't', session: useTenant.getState().session }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (init.method === 'POST') sent.push({ url, body: JSON.parse(String(init.body)) as unknown });
    const body = String(url).includes('/salon/gst-rate') ? (init.method === 'POST' ? { changed: 2, left: 0 } : check) : { items: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); setGstRules(FIRST_GST_RULES); });
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><SalonServicesPage /></MemoryRouter></QueryClientProvider>);
const two = [{ id: 's1', name: 'Haircut', hsn: '999721', taxRate: 1800 }, { id: 's2', name: 'Gold package', hsn: '999722', taxRate: 1800 }];

it('before the approval there is no word of it, and a new service starts at the usual rate', async () => {
  check = { rate: null, items: [] };
  show();
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/salon/gst-rate'))).toBe(true));
  expect(screen.queryByText(/without credit/)).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Add service' })[0]!);
  expect(screen.getByLabelText<HTMLSelectElement>('GST rate').value).toBe('1800');
});

it('shows the list, and changes it only after a person confirms', async () => {
  check = { rate: 500, items: two };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Check 2 services' }));
  expect(sent).toEqual([]);
  const box = within(screen.getByRole('alertdialog'));
  expect(box.getByText('Haircut')).toBeTruthy();
  expect(box.getByText(/Bills already made do not change/)).toBeTruthy();
  fireEvent.click(box.getByRole('button', { name: 'Change 2 to 5%' }));
  await waitFor(() => expect(sent).toEqual([{ url: expect.stringContaining('/salon/gst-rate') as string, body: { ids: ['s1', 's2'], rate: 500 } }]));
});

it('tells a business set to regular that this rate gives no credit', async () => {
  check = { rate: 500, items: [] };
  session('regular', true);
  show();
  expect(await screen.findByText(/is no credit/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Check/ })).toBeNull();
});

it('a new service follows its SAC: 5% in the group, the usual rate outside, and a rate chosen by hand stays', async () => {
  setGstRules([...FIRST_GST_RULES, { key: 'beauty', from: '2025-09-22', value: { rate: 500 } }]);
  check = { rate: 500, items: [] };
  show();
  fireEvent.click(screen.getAllByRole('button', { name: 'Add service' })[0]!);
  const rate = screen.getByLabelText<HTMLSelectElement>('GST rate'), sac = screen.getByLabelText('SAC');
  expect(rate.value).toBe('500');
  fireEvent.change(sac, { target: { value: '999712' } });
  expect(rate.value).toBe('1800');
  fireEvent.change(rate, { target: { value: '0' } });
  fireEvent.change(sac, { target: { value: '999721' } });
  expect(rate.value).toBe('0');
});
