import type { Href } from 'expo-router';
import { BadgeCheck, Boxes, ClipboardList, ShieldAlert, CalendarCheck, CalendarDays, CalendarX2, ChartColumn, FileText, HandCoins, Handshake, IndianRupee, Landmark, PackageCheck, PackagePlus, Percent, PackageSearch, PartyPopper, ReceiptText, ScanBarcode, ShoppingBasket, ShoppingCart, Tags, Truck, Undo2, Users, UsersRound, Wallet, WalletCards, ArrowLeftRight, type LucideIcon } from 'lucide-react-native';

export interface Entry { label: string; about: string; href: Href; icon: LucideIcon; needs: string | string[]; /** Shown only when the website's menu has this page too. */ menu?: string }
/** Everything the app can open. An entry appears only when its module is active and the role allows it. */
export const GROUPS: { title: string; entries: Entry[] }[] = [
  { title: 'Sell', entries: [
    { label: 'New sale', about: 'Bill items and take payment', href: '/pos', icon: ScanBarcode, needs: 'pos.sale.create' },
    { label: 'Sales', about: 'Invoices, returns and sharing', href: '/sales', icon: ReceiptText, needs: 'pos.sale.view' },
    { label: 'Sales orders', about: 'Orders of dealers, delivered in parts', href: '/sales-orders', icon: ClipboardList, needs: 'wholesale.order.view' },
    { label: 'Price lists', about: 'Prices agreed with dealers', href: '/price-lists', icon: Tags, needs: 'wholesale.pricelist.view' },
    { label: 'Dealer classes', about: 'Common terms for groups of dealers', href: '/dealers', icon: Handshake, needs: 'wholesale.dealer.view' },
    { label: 'Back orders', about: 'What orders still wait for', href: '/back-orders', icon: PackageSearch, needs: 'wholesale.backorder.view' },
    { label: 'Cash shift', about: 'Open, count and close your drawer', href: '/shift', icon: Wallet, needs: 'pos.register.view' },
    { label: 'Customers', about: 'Contacts, balances and receipts', href: '/customers', icon: Users, needs: 'crm.customer.view' },
  ] },
  { title: 'Stock', entries: [
    { label: 'Products', about: 'Add items, prices, barcodes and photos', href: '/products', icon: Tags, needs: 'catalog.product.view' },
    { label: 'Stock', about: 'Quantities by location, low stock', href: '/stock', icon: Boxes, needs: 'inventory.stock.view' },
    { label: 'Batches and expiry', about: 'What expires soon', href: '/stock/expiring', icon: CalendarX2, needs: 'inventory.stock.view' },
    { label: 'Quarantine', about: 'Goods that are here but not for sale', href: '/stock/quarantine', icon: ShieldAlert, needs: 'inventory.hold.view' },
    { label: 'Transfers', about: 'Ask, send and receive between locations', href: '/stock/transfers', icon: ArrowLeftRight, needs: 'inventory.transfer.view' },
  ] },
  { title: 'Buy', entries: [
    { label: 'What to reorder', about: 'Items at or below their reorder level', href: { pathname: '/reports/[key]', params: { key: 'reorder' } }, icon: ShoppingBasket, needs: 'inventory.stock.view' },
    { label: 'Purchase orders', about: 'Make, approve and follow orders', href: '/purchase-orders', icon: ShoppingCart, needs: 'purchasing.order.view' },
    { label: 'Receive goods', about: 'Check in a delivery, with or without an order', href: '/receiving', icon: PackagePlus, needs: 'purchasing.receipt.create' },
    { label: 'Goods received', about: 'Supplier bills and receipts', href: '/purchases', icon: PackageCheck, needs: 'purchasing.receipt.view' },
    { label: 'Suppliers', about: 'Contacts, terms and what you owe', href: '/suppliers', icon: Truck, needs: 'purchasing.supplier.view' },
  ] },
  { title: 'Service', entries: [
    { label: 'Warranty lookup', about: 'Scan a unit to see its cover', href: '/warranty', icon: BadgeCheck, needs: 'electronics.warranty.view' },
    { label: 'Supplier claims', about: 'Faulty units sent back', href: '/supplier-claims', icon: Undo2, needs: 'electronics.claim.view' },
  ] },
  { title: 'Money', entries: [
    { label: 'Money', about: 'In, out, dues and GST', href: '/money', icon: IndianRupee, needs: 'accounting.summary.view' },
    { label: 'GST on purchases', about: 'What waits and what was claimed', href: '/gst-credit', icon: Percent, needs: 'accounting.gst.view', menu: '/app/gst-credit' },
    { label: 'Expenses', about: 'Record and review spending', href: '/expenses', icon: WalletCards, needs: 'accounting.expense.view' },
    { label: 'Financial summary', about: 'Profit, cash and bank', href: '/finance', icon: Landmark, needs: 'accounting.report.view' },
    { label: 'Reports', about: 'Sales, payments and stock', href: '/reports', icon: ChartColumn, needs: ['pos.report.view', 'purchasing.receipt.view', 'inventory.valuation.view', 'crm.customer.view', 'wholesale.report.view'] },
  ] },
  { title: 'People', entries: [
    { label: 'Employees', about: 'Staff directory', href: '/employees', icon: UsersRound, needs: 'hrm.employee.view' },
    { label: 'Attendance', about: 'Mark and review the day', href: '/attendance', icon: CalendarCheck, needs: 'hrm.attendance.view' },
    { label: 'Leave', about: 'Requests and balances', href: '/leave', icon: CalendarDays, needs: 'hrm.leave.view' },
    { label: 'Expense claims', about: 'Reimbursements and their bills', href: '/claims', icon: HandCoins, needs: 'hrm.reimbursement.view' },
    { label: 'Holidays', about: 'Holiday calendar', href: '/holidays', icon: PartyPopper, needs: 'hrm.holiday.view' },
  ] },
  { title: 'Files', entries: [{ label: 'Documents', about: 'Open and share stored files', href: '/documents', icon: FileText, needs: 'documents.document.view' }] },
];
