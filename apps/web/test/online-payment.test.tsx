// @vitest-environment jsdom
/** What a customer sees while paying, and that the page never calls something paid by itself. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentNote, useOnlinePayment } from '../src/app/online-payment';
import { ApiError, tenantApi } from '../src/lib/api';

const OPEN = { state: 'open', keyId: 'rzp_test_x', orderId: 'order_1', amountMinor: 118_000, currency: 'INR', invoiceNumber: 'TGD/1', test: true, prefill: { name: 'Asha', email: 'asha@example.test' } };
const ANSWER = { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig', extra: 'not sent' };
type Options = { handler: (a: object) => void; modal: { ondismiss: () => void }; order_id: string; amount: number };
let options: Options | null = null;
let failed: ((r: object) => void) | null = null;
let opened = 0;
const done = vi.fn();
const post = vi.spyOn(tenantApi, 'post');
const get = vi.spyOn(tenantApi, 'get');
const scripts = () => document.querySelectorAll('script[src="https://checkout.razorpay.com/v1/checkout.js"]');

function Page() {
  const online = useOnlinePayment(done, 1);
  return <><button onClick={() => void online.pay('inv-1')} disabled={online.busy}>Pay online</button>{online.view}</>;
}
const start = () => { render(<Page />); fireEvent.click(screen.getByText('Pay online')); };
/** The script tag is there; the file has arrived (or not). */
const arrive = async (ok = true) => {
  await waitFor(() => expect(scripts().length).toBe(1));
  scripts()[0]!.dispatchEvent(new Event(ok ? 'load' : 'error'));
};
const windowOpen = async () => { start(); if (!options) await arrive().catch(() => undefined); await waitFor(() => expect(opened).toBe(1)); };

beforeEach(async () => {
  opened = 0; options = null; failed = null;
  done.mockReset(); post.mockReset(); get.mockReset();
  (window as unknown as { Razorpay: unknown }).Razorpay = class {
    constructor(o: Options) { options = o; }
    on(_e: string, fn: (r: object) => void) { failed = fn; }
    open() { opened++; }
  };
});
afterEach(cleanup);

describe('paying online', () => {
  it('says so when the window cannot be loaded, and loads nothing before somebody pays', async () => {
    render(<Page />);
    expect(scripts()).toHaveLength(0);
    post.mockResolvedValue(OPEN);
    fireEvent.click(screen.getByText('Pay online'));
    expect(await screen.findByText('Opening the payment window')).toBeTruthy();
    await arrive(false);
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
    expect(scripts()).toHaveLength(0);
    fireEvent.click(screen.getByText('Try again'));
    await arrive();
    await waitFor(() => expect(opened).toBe(1));
    // The server's order and amount; our own dialog is out of the way of Razorpay's.
    expect(options).toMatchObject({ order_id: 'order_1', amount: 118_000 });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((screen.getByText('Pay online') as HTMLButtonElement).disabled).toBe(true);
  });

  it('is paid only when the server says so', async () => {
    post.mockResolvedValueOnce(OPEN);
    await windowOpen();
    let answer!: (r: object) => void;
    post.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    options!.handler(ANSWER);
    expect(await screen.findByText('Waiting for confirmation')).toBeTruthy();
    expect(done).not.toHaveBeenCalled();
    expect(post).toHaveBeenLastCalledWith('/billing/invoices/inv-1/checkout/verify', { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
    answer({ state: 'paid' });
    expect(await screen.findByText('Payment received')).toBeTruthy();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('waits for a bank that takes longer, and shows when the money arrives or does not', async () => {
    const run = async (last: object) => {
      cleanup(); opened = 0;
      post.mockResolvedValueOnce(OPEN);
      await windowOpen();
      post.mockResolvedValueOnce({ state: 'pending' });
      get.mockResolvedValueOnce({ status: 'due', payments: [{ method: 'razorpay', status: 'submitted' }] }).mockResolvedValue(last);
      options!.handler(ANSWER);
    };
    await run({ status: 'paid', payments: [] });
    expect(await screen.findByText('Payment received')).toBeTruthy();
    await run({ status: 'due', payments: [{ method: 'razorpay', status: 'rejected', rejectReason: 'The bank said no' }] });
    expect(await screen.findByText('The bank said no')).toBeTruthy();
    await run({ status: 'void', payments: [{ method: 'razorpay', status: 'confirmed', attention: 'invoice_void' }] });
    expect(await screen.findByText('Your payment needs a look')).toBeTruthy();
    await run({ status: 'due', payments: [{ method: 'razorpay', status: 'submitted' }] });
    expect(await screen.findByText('Your payment is on its way')).toBeTruthy();
    expect(screen.getByText(/do not pay again/)).toBeTruthy();
  });

  it('closed without paying, failed inside the window, and paid although it was closed', async () => {
    post.mockResolvedValue(OPEN);
    await windowOpen();
    options!.modal.ondismiss();
    expect(await screen.findByText('You closed the payment window')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    await waitFor(() => expect(opened).toBe(2));
    failed!({ error: { description: 'Card declined' } });
    options!.modal.ondismiss();
    expect(await screen.findByText('Card declined')).toBeTruthy();
    fireEvent.click(screen.getByText('Try again'));
    await waitFor(() => expect(opened).toBe(3));
    post.mockResolvedValue({ state: 'paid' });
    options!.modal.ondismiss();
    expect(await screen.findByText('Payment received')).toBeTruthy();
  });

  it('shows the words of the server when it refuses, and opens nothing for an invoice that is paid', async () => {
    post.mockRejectedValueOnce(new ApiError(409, 'INVALID_STATE', 'Online payment is not available yet. Your invoice stays open.'));
    start();
    expect(await screen.findByText(/not available yet/)).toBeTruthy();
    cleanup();
    post.mockResolvedValueOnce({ state: 'paid' });
    start();
    expect(await screen.findByText('Payment received')).toBeTruthy();
    expect(opened).toBe(0);
  });

  it('beside the button: not available yet, or test mode', () => {
    expect(render(<PaymentNote online={{ ready: false, test: false }} />).container.textContent).toContain('not available yet');
    expect(render(<PaymentNote online={{ ready: true, test: true }} />).container.textContent).toContain('no real money');
    expect(render(<PaymentNote online={{ ready: true, test: false }} />).container.textContent).toBe('');
  });
});
