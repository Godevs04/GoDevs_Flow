/** Adding and changing items: what is sent, what is refused, and what each role sees. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Product, Session } from '@/api/types';
import EditItem from '@/app/products/edit/[id]';
import ItemPage from '@/app/products/[id]';
import Products from '@/app/products/index';
import NewItem from '@/app/products/new';
import Variants from '@/app/products/variants/[id]';
import { blankItem, changesOf, formOf, gstOf, readAttributes, readItem, signedMinor } from '@/features/items/form';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { useToast } from '@/ui/sheet';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: () => null } }));
jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false, canAskAgain: false }, jest.fn()] }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, limit: 30 });
type Reply = { status: number; body?: unknown } | 'network';
const open = async (el: ReactElement, replies: (c: Call) => Reply | undefined, over: Partial<Session> = {}) => {
  server((c) => {
    if (c.path === '/auth/login') return { status: 200, body: tokens(1, session(over)) };
    return replies(c) ?? (c.path === '/custom-fields/product' ? { status: 200, body: { fields: [] } } : { status: 200, body: page([]) });
  });
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => { mockParams = {}; offline(false); jest.clearAllMocks(); });
afterEach(async () => { await signOut(); });

const shirt = { id: 'p1', name: 'Shirt', sku: 'SH-1', barcode: '96385074', kind: 'standard', unit: 'pcs', taxRate: 500, priceIncludesTax: true, salePriceMinor: 50_000, mrpMinor: 60_000, tracking: 'none', trackInventory: true, isWeighed: false, reorderLevelMilli: 5000, brand: 'Ramraj', hsn: '6205', description: null, attributes: null, drug: null, purchasePriceMinor: 30_000, status: 'active', packs: [] } as unknown as Product;
const detail = (p: object, more: object = {}) => ({ status: 200, body: { product: { ...shirt, ...p }, stock: [], reserved: [], batches: [], serials: [], variants: [], ...more } });
const sent = (method: string, path: RegExp) => calls.filter((c) => c.method === method && path.test(c.path));
const only = (...grants: string[]) => ({ grants, activeModules: ['core', 'catalog', 'inventory', 'purchasing', 'documents'] });

test('ITEM-001 typed values become exact amounts, and mistakes are named', () => {
  const f = { ...blankItem('retail'), name: ' Mug ', salePrice: '99.50', reorderLevel: '2.5', cost: '' };
  expect(readItem(f)).toMatchObject({ errors: {}, body: { name: 'Mug', salePriceMinor: 9950, reorderLevelMilli: 2500, purchasePriceMinor: 0, mrpMinor: null, tracking: 'none' } });
  expect(Object.keys(readItem({ ...f, name: 'x', salePrice: '9.999', hsn: '123', isWeighed: true, pluCode: '12', warrantyMonths: '1.5', reorderLevel: '-1' }).errors).sort()).toEqual(['hsn', 'name', 'pluCode', 'reorderLevelMilli', 'salePriceMinor', 'warrantyMonths']);
  expect(readItem({ ...f, kind: 'service', tracking: 'batch' }).body).toMatchObject({ tracking: 'none', trackInventory: false });
  expect(blankItem('electronics').tracking).toBe('serial');
  expect([signedMinor(''), signedMinor('+50'), signedMinor('-20.5'), signedMinor('x')]).toEqual([0, 5000, -2050, null]);
});

test('ITEM-002 an edit sends only what changed, and clearing a detail is a change', () => {
  const edited = (p: Partial<Product>, f: object) => { const was = { ...shirt, ...p }; return changesOf(readItem(formOf(was), [], was).body, readItem({ ...formOf(was), ...f }, [], was).body); };
  expect(edited({}, {})).toEqual({});
  expect(edited({}, { salePrice: '550', brand: '' })).toEqual({ salePriceMinor: 55_000, brand: '' });
  // The cost was withheld from this person, so saving must not set it to nothing.
  expect(edited({ purchasePriceMinor: undefined }, { name: 'Shirt blue' })).toEqual({ name: 'Shirt blue' });
  // What the form does not show is kept.
  expect(edited({ drug: { genericName: 'A', packSize: '10s' } }, { schedule: 'H' })).toEqual({ drug: { genericName: 'A', packSize: '10s', schedule: 'H' } });
});

test('ITEM-022 the GST of shoes follows the price: chosen, kept, and undone', () => {
  expect(blankItem('footwear')).toMatchObject({ taxRate: 500, details: { gstByPrice: true } });
  expect(blankItem('hardware').details.gstByPrice).toBeUndefined();
  const p = shirt as unknown as Product;
  const body = (f: ReturnType<typeof formOf>) => readItem(f, [], p).body;
  const byPrice = { ...formOf(p), ...gstOf('price', formOf(p).details) };
  expect(changesOf(body(formOf(p)), body(byPrice))).toEqual({ details: { gstByPrice: true } });
  const saved = { ...p, details: { gstByPrice: true } } as Product;
  // Changing something else leaves it alone; choosing 5% says so.
  expect(changesOf(body(formOf(saved)), body({ ...formOf(saved), name: 'Runner' }))).toEqual({ name: 'Runner' });
  expect(changesOf(body(formOf(saved)), body({ ...formOf(saved), ...gstOf('500', formOf(saved).details) }))).toEqual({ details: { gstByPrice: false } });
  // Another item does not mention it, so a server that does not know it yet is not bothered.
  expect(body(formOf(p)).details).toBeNull();
});

test('ITEM-003 combinations are counted before anything is made', () => {
  expect(readAttributes([{ name: 'Size', values: 'S, M, M,' }, { name: 'Colour', values: 'Red' }])).toMatchObject({ attributes: { Size: ['S', 'M'], Colour: ['Red'] }, combos: [['S', 'Red'], ['M', 'Red']], problem: null });
  expect(readAttributes([{ name: '', values: 'S' }]).problem).toMatch(/name/);
  expect(readAttributes([{ name: 'Size', values: 'S' }, { name: 'size', values: 'M' }]).problem).toMatch(/same name/);
  const many = Array.from({ length: 15 }, (_, i) => `v${i}`).join(',');
  expect(readAttributes([{ name: 'A', values: many }, { name: 'B', values: many }]).problem).toMatch(/225/);
  expect(readAttributes([]).combos).toEqual([]);
});

test('ITEM-004 a new item is created once: a lost reply is retried with the same key', async () => {
  let n = 0;
  await open(<NewItem />, (c) => (c.method === 'POST' && c.path === '/products' ? (++n === 1 ? 'network' : { status: 201, body: { ...shirt, id: 'new' } }) : undefined));
  await fireEvent.changeText(await screen.findByLabelText('Name'), 'Mug');
  await fireEvent.changeText(screen.getByLabelText('Selling price'), '120');
  await fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText(/may already be saved/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Save'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/products/[id]', params: { id: 'new' } }));
  const [a, b] = sent('POST', /^\/products$/);
  expect(a!.body).toMatchObject({ name: 'Mug', salePriceMinor: 12_000 });
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
});

test('ITEM-005 mistakes stay beside the field and nothing is sent', async () => {
  await open(<NewItem />, () => undefined);
  await fireEvent.changeText(await screen.findByLabelText('Selling price'), 'abc');
  await fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText('At least 2 characters')).toBeTruthy();
  expect(screen.getByText('Enter an amount such as 120 or 99.50')).toBeTruthy();
  expect(sent('POST', /^\/products$/)).toHaveLength(0);
});

test('ITEM-006 a scanned code that is taken names the item that has it', async () => {
  mockParams = { barcode: '96385074' };
  await open(<NewItem />, (c) => (c.path.startsWith('/products/barcode-check') ? { status: 200, body: { code: '96385074', problem: null, usedBy: { id: 'p9', name: 'Old mug', status: 'archived' }, available: false, suggestion: null } } : undefined));
  expect(await screen.findByText(/This code is on Old mug, which is archived/, {}, { timeout: 3000 })).toBeTruthy();
  await fireEvent.press(screen.getByText('Open that item'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/products/[id]', params: { id: 'p9' } });
});

test('ITEM-007 found details are offered, never filled in unasked, and never replace what was typed', async () => {
  mockParams = { barcode: '96385074' };
  await open(<NewItem />, (c) => (c.path.startsWith('/products/barcode-check') ? { status: 200, body: { code: '96385074', problem: null, usedBy: null, available: true, suggestion: { name: 'Tea 250 g', brand: 'Tata', source: 'Test list' } } } : undefined));
  await fireEvent.changeText(await screen.findByLabelText('Name'), 'My tea');
  await screen.findByText(/Test list knows this code/, {}, { timeout: 3000 });
  expect(screen.getByLabelText('Brand (optional)').props.value).toBe('');
  await fireEvent.press(screen.getByText('Use these details'));
  expect(screen.getByLabelText('Brand (optional)').props.value).toBe('Tata');
  expect(screen.getByLabelText('Name').props.value).toBe('My tea');
});

test('ITEM-008 without a product service nothing is claimed about the code', async () => {
  mockParams = { barcode: '96385074' };
  await open(<NewItem />, (c) => (c.path.startsWith('/products/barcode-check') ? { status: 200, body: { code: '96385074', problem: null, usedBy: null, available: false, suggestion: null } } : undefined));
  await waitFor(() => expect(sent('GET', /barcode-check/)).toHaveLength(1), { timeout: 3000 });
  expect(screen.queryByText(/knows this code|No details were found/)).toBeNull();
});

test('ITEM-009 a photo is made smaller and sent after the item; a failed photo does not lose the item', async () => {
  await open(<NewItem />, (c) => (c.method === 'POST' ? { status: 201, body: { ...shirt, id: 'new' } } : c.method === 'PUT' ? fail(500, 'INTERNAL') : undefined));
  await fireEvent.changeText(await screen.findByLabelText('Name'), 'Mug');
  await fireEvent.press(screen.getByText('Add photo'));
  await fireEvent.press(await screen.findByText('Take a photo'));
  await screen.findByText('Change photo');
  await fireEvent.press(screen.getByText('Save'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/products/[id]', params: { id: 'new' } }));
  expect(useToast.getState().toast?.text).toMatch(/Mug|Shirt/);
  expect(useToast.getState().toast?.text).toMatch(/its photo was not/);
  expect((globalThis as unknown as { __resize: jest.Mock }).__resize).toHaveBeenCalledWith({ width: 1200 });
  const put = sent('PUT', /photo/)[0]!;
  expect([put.path, put.headers['content-type']]).toEqual(['/products/new/photo', 'image/jpeg']);
  expect(put.body).toBeInstanceOf(Uint8Array);
});

test('ITEM-010 refusing the camera explains what to do', async () => {
  (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false });
  await open(<NewItem />, () => undefined);
  await fireEvent.press(await screen.findByText('Add photo'));
  await fireEvent.press(await screen.findByText('Take a photo'));
  expect(await screen.findByText(/Camera access is off/)).toBeTruthy();
  expect(screen.getByText('Open settings')).toBeTruthy();
});

test('ITEM-011 editing sends the change alone; the server message lands on its field', async () => {
  mockParams = { id: 'p1' };
  await open(<EditItem />, (c) => (c.method === 'PATCH' ? fail(422, 'VALIDATION_FAILED', 'Above the MRP', { fields: { salePriceMinor: 'Above MRP' } }) : c.path === '/products/p1' ? detail({}) : undefined));
  expect(await screen.findByText('Nothing changed yet')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Selling price'), '700');
  await fireEvent.press(screen.getByText('Save changes'));
  expect(await screen.findByText('Above MRP')).toBeTruthy();
  expect(sent('PATCH', /p1/)[0]!.body).toEqual({ salePriceMinor: 70_000 });
  expect(router.back).not.toHaveBeenCalled();
});

test('ITEM-012 roles: no add, edit, price or cost without the right', async () => {
  mockParams = { id: 'p1' };
  await open(<NewItem />, () => undefined, only('catalog.product.view'));
  expect(await screen.findByText('No access')).toBeTruthy();
});
test('ITEM-013 a role that edits but not prices sees no price fields', async () => {
  mockParams = { id: 'p1' };
  await open(<EditItem />, (c) => (c.path === '/products/p1' ? detail({ purchasePriceMinor: undefined }) : undefined), only('catalog.product.view', 'catalog.product.edit'));
  expect(await screen.findByText('Your role cannot change prices.')).toBeTruthy();
  expect(screen.queryByLabelText('Selling price')).toBeNull();
  expect(screen.queryByLabelText('Purchase price (optional)')).toBeNull();
});
test('ITEM-014 a viewer gets the details without any action', async () => {
  mockParams = { id: 'p1' };
  await open(<ItemPage />, (c) => (c.path === '/products/p1' ? detail({ purchasePriceMinor: undefined }) : undefined), only('catalog.product.view'));
  expect(await screen.findByText('Shirt')).toBeTruthy();
  for (const x of ['Add photo', 'Archive this item', 'Add pack', 'Add sizes, colours or other variants', 'Purchase price']) expect(screen.queryByText(x)).toBeNull();
});

test('ITEM-015 variants: prices per value, and the main item only', async () => {
  mockParams = { id: 'p1' };
  await open(<Variants />, (c) => (c.method === 'POST' ? { status: 201, body: { created: 2, items: [] } } : c.path === '/products/p1' ? detail({}) : undefined));
  expect((await screen.findAllByLabelText('What differs')).map((x) => x.props.value)).toEqual(['Size', 'Colour']);
  await fireEvent.changeText(screen.getAllByLabelText('Values, with commas between')[0]!, 'M, XL');
  await fireEvent.press(await screen.findByText('Set different prices'));
  await fireEvent.changeText(await screen.findByLabelText('XL'), '50');
  expect(screen.getByText('₹550.00')).toBeTruthy();
  await fireEvent.press(screen.getByText('Add 2 variants'));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  expect(sent('POST', /variants/)[0]!.body).toEqual({ attributes: { Size: ['M', 'XL'] }, priceDeltaMinor: { XL: 5000 } });
});
test('ITEM-016 a variant does not offer variants of itself, and an archived item can come back', async () => {
  mockParams = { id: 'p1' };
  await open(<ItemPage />, (c) => (c.path === '/products/p1/archive' ? { status: 200, body: shirt } : c.path === '/products/p1' ? detail({ variantGroupId: 'main', status: 'archived' }) : undefined));
  await fireEvent.press(await screen.findByText('Use this item again'));
  await fireEvent.press(await screen.findByText('Use again'));
  await waitFor(() => expect(sent('POST', /archive/)[0]?.body).toEqual({ restore: true }));
  expect(screen.queryByText('Add sizes, colours or other variants')).toBeNull();
});

test('ITEM-017 the list asks the server for each filter and loads page by page', async () => {
  await open(<Products />, (c) => (c.path.startsWith('/products?') ? { status: 200, body: { items: [{ ...shirt, stockMilli: 3000 }], total: 90, page: 1, limit: 30 } } : undefined));
  expect(await screen.findByText('Low')).toBeTruthy();
  expect(sent('GET', /^\/products\?/)[0]!.path).toMatch(/limit=30/);
  await fireEvent.press(screen.getByText('Low stock'));
  await waitFor(() => expect(sent('GET', /low=true/)).not.toHaveLength(0));
  await fireEvent.press(screen.getByText('Archived'));
  await waitFor(() => expect(sent('GET', /status=archived/)).not.toHaveLength(0));
});
test('ITEM-018 an unknown barcode leads to adding it, for those who may', async () => {
  await open(<Products />, (c) => (c.path.startsWith('/products/lookup') ? fail(404, 'NOT_FOUND', 'Nothing matches') : undefined));
  await fireEvent.press(await screen.findByLabelText('Scan barcode'));
  await fireEvent.changeText(await screen.findByLabelText('Or type the code'), '4006381333931');
  await fireEvent.press(screen.getByText('Find item'));
  await fireEvent.press(await screen.findByText('Add design with this barcode'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/products/new', params: { barcode: '4006381333931' } });
});

test('ITEM-040 a shoe price between the two clean ones and an HSN the rule is not for are pointed out, and can be saved', async () => {
  const shoe = { name: 'Shoe', taxRate: 500, details: { gstByPrice: true }, salePriceMinor: 270_000, mrpMinor: null, hsn: '6406' };
  const show = async (p: object, chargesGst: boolean) => {
    queryClient.clear();
    mockParams = { id: 'p1' };
    await open(<EditItem />, (c) => (c.path === '/products/p1' ? detail({ ...shoe, ...p }) : undefined), { branches: [{ id: 'b1', name: 'Main', code: 'MN', isDefault: true, chargesGst }] });
    await screen.findByDisplayValue('Shoe');
  };
  await show({}, true);
  expect(screen.getByText(/₹2,625 or less has 5%/)).toBeTruthy();
  expect(screen.getByText(/not for parts of shoes/)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Selling price'), '2600');
  await fireEvent.changeText(screen.getByLabelText('HSN (optional)'), '6403');
  await waitFor(() => expect(screen.queryByText(/₹2,625 or less has 5%/)).toBeNull());
  expect(screen.queryByText(/Check HSN/)).toBeNull();
  await screen.unmount();
  // A shop that charges no GST has no use for the price notice.
  await show({ hsn: '6403' }, false);
  expect(screen.queryByText(/₹2,625 or less has 5%/)).toBeNull();
});
