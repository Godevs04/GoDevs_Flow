// @vitest-environment jsdom
/** The page of the GST rules, and what a changed GSTIN asks. The rules themselves are tested in the API and in packages/shared. */
import { indiaDay } from '@godevsflow/shared/billing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GstinChangeFields, GstinHistoryPanel, useGstinChange } from '../src/app/pages/gstin-change';
import { usePlatform } from '../src/lib/session';
import { answered } from '../src/lib/wake';
import { GstRulesPage, ruleText } from '../src/platform/pages/GstRulesPage';

answered();

let stored: object, sent: { url: string; body: Record<string, unknown> }[];
beforeEach(() => {
  sent = [];
  usePlatform.setState({ user: { role: 'super_admin' } as never });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') sent.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return new Response(JSON.stringify(stored), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = (el: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>);

const shoes = { rate: 500, upToMinor: 250_000, above: 1800 };
const rule = (over: object) => ({ id: 'r1', key: 'by_price', from: '2025-09-22', until: null, value: shoes, state: 'effective', instrument: 'Taken over', note: null, proposedBy: 'Program', approvedBy: 'Program', withdrawnBy: null, ...over });

it('says a rule in words', () => {
  expect(ruleText('by_price', shoes)).toBe('5% up to ₹2,500.00, 18% above');
  expect(ruleText('hotel_rooms', [{ upToMinor: 750_000, taxRate: 500 }, { upToMinor: null, taxRate: 1800 }])).toBe('5% up to ₹7,500.00, 18% above');
  expect(ruleText('rates', [0, 25, 1800])).toBe('0%, 0.25%, 18%');
});

it('approving needs the notification, and says that it cannot be taken back once it counts', async () => {
  stored = { today: indiaDay(), items: [rule({ id: 'r2', state: 'proposed', from: indiaDay(), instrument: null, approvedBy: null }), rule({})] };
  show(<GstRulesPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
  const box = within(screen.getByRole('alertdialog'));
  const go = box.getByRole<HTMLButtonElement>('button', { name: 'Approve for all businesses' });
  expect(go.disabled).toBe(true);
  expect(box.getByText(/not taken back/)).toBeTruthy();
  fireEvent.change(box.getByLabelText('Notification or Act'), { target: { value: 'Notification 1/2027' } });
  fireEvent.click(go);
  await waitFor(() => expect(sent).toEqual([{ url: expect.stringContaining('/gst-rules/r2/approve') as string, body: { from: indiaDay(), instrument: 'Notification 1/2027' } }]));
});

it('an operator reads the rules and changes nothing; a rule that counts has no buttons for anybody', async () => {
  stored = { today: indiaDay(), items: [rule({}), rule({ id: 'r2', state: 'proposed', approvedBy: null })] };
  usePlatform.setState({ user: { role: 'operator' } as never });
  show(<GstRulesPage />);
  expect(await screen.findByText('Counts today')).toBeTruthy();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  cleanup();
  usePlatform.setState({ user: { role: 'super_admin' } as never });
  stored = { today: indiaDay(), items: [rule({})] };
  show(<GstRulesPage />);
  await screen.findByText('Counts today');
  expect(screen.queryByRole('button', { name: 'Take back' })).toBeNull();
});

function Changer({ saved, onSent }: { saved: string | null; onSent: (v: object) => void }) {
  const [entered, setEntered] = useState(saved ?? '');
  const change = useGstinChange({ gstin: saved }, { gstin: entered });
  onSent(change.sent);
  return <><input aria-label="number" value={entered} onChange={(e) => setEntered(e.target.value)} /><GstinChangeFields change={change} /></>;
}

it('a changed GSTIN asks from which day, or whether the old one was a mistake', () => {
  let out: object = {};
  render(<Changer saved="33AAKCA1234F1Z5" onSent={(v) => { out = v; }} />);
  expect(out).toEqual({});
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.change(screen.getByLabelText('number'), { target: { value: '33aakca1234f1z5' } });
  expect(out).toEqual({});
  fireEvent.change(screen.getByLabelText('number'), { target: { value: '33ABCDE1234F1Z5' } });
  expect(out).toEqual({ gstinFrom: indiaDay() });
  fireEvent.change(screen.getByLabelText('This change counts from'), { target: { value: '2026-12-01' } });
  expect(out).toEqual({ gstinFrom: '2026-12-01' });
  fireEvent.click(screen.getByRole('checkbox', { name: /was a mistake/ }));
  expect(out).toEqual({ gstinCorrection: true });
  fireEvent.click(screen.getByRole('checkbox', { name: /was a mistake/ }));
  fireEvent.change(screen.getByLabelText('number'), { target: { value: '' } });
  expect(screen.getByLabelText('Not registered from')).toBeTruthy();
});

it('a first GSTIN cannot be a correction', () => {
  let out: object = {};
  render(<Changer saved={null} onSent={(v) => { out = v; }} />);
  fireEvent.change(screen.getByLabelText('number'), { target: { value: '33ABCDE1234F1Z5' } });
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(out).toEqual({ gstinFrom: indiaDay() });
});

it('the history shows only when there is one', async () => {
  stored = { items: [] };
  const { container } = show(<GstinHistoryPanel />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container.textContent).toBe('');
  cleanup();
  stored = { items: [{ id: '1', branchId: null, branchName: null, gstin: null, from: null, until: '2026-12-01', corrected: false, enteredBy: 'Asha', enteredAt: '2026-12-02T05:00:00Z' }] };
  show(<GstinHistoryPanel />);
  expect(await screen.findByText('Not registered')).toBeTruthy();
  expect(screen.getByText('The start')).toBeTruthy();
});
