import type { CreditMatch, GstRule, GstScheme, TaxAmounts } from '@godevsflow/shared/billing';
import type { Entitlements } from '@godevsflow/shared/entitlements';
import type { ProductDetails } from '@godevsflow/shared/industry';
/** Response shapes of the existing API, limited to the fields the app reads. Money is in paise, quantities in thousandths. */
export interface NavEntry { path: string; label: string; icon: string; permission: string; moduleId: string }
/** `chargesGst`: its bills carry GST. `gstCredit`: the GST it pays is kept apart, not part of the cost. */
export interface Branch { id: string; name: string; code: string; isDefault: boolean; chargesGst?: boolean; gstCredit?: boolean }
export interface Session {
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string; slug: string; industry: string; currency: string; status: string; gstScheme?: GstScheme };
  subscription: { planCode: string; status: string; trialEndsAt?: string | null; currentPeriodEnd: string; standing: 'good' | 'grace' | 'lapsed' } | null;
  /** The GST rules of today, and those already approved for later. */
  gstRules?: GstRule[];
  grants: string[];
  activeModules: string[];
  branchAccess: { all: boolean; branchIds: string[] };
  heldBack?: string[];
  entitlements?: Entitlements;
  requirePurchaseOrder?: boolean;
  /** The person runs the business and has not confirmed the email address yet. */
  confirmEmail?: boolean;
  branches: Branch[];
  navigation: NavEntry[];
}

export interface Page<T> { items: T[]; total: number; page: number; limit: number }

export interface Dashboard {
  days: { date: string; salesMinor: number; bills: number; marginMinor: number }[];
  today: { salesMinor: number; bills: number };
  yesterday: { salesMinor: number; bills: number };
  topItems: { id: string | null; name: string; qty: number; amount: number }[];
  paymentMix: { id: string; amount: number }[];
  receivable: { total: number; n: number };
  payable: { total: number; overdue: number };
  lowStock: { id: string; name: string; unit: string; qtyMilli: number; reorderLevelMilli: number }[];
  recent: { id: string; number: string; date: string; totalMinor: number; kind: string; status: string; customer: { name: string } | null }[];
  openShifts: { id: string; register: string; openedByName: string; openedAt: string }[];
}

export interface Payment { method: string; amountMinor: number; reference?: string }
export interface Invoice {
  id: string; number: string; kind: 'invoice' | 'credit_note'; date: string; branchId: string; status: string;
  customerId: string | null; customer: { name?: string; phone?: string; gstin?: string; address?: string } | null;
  subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number;
  roundOffMinor: number; totalMinor: number; paidMinor: number; balanceMinor: number; changeMinor: number | null;
  createdByName: string | null; voidReason: string | null; originalNumber: string | null; /** Only on a print. */ originalDate?: string; payments: Payment[];
}
/** How a line was bought or sold when it was in packs, such as a case of 24. */
export interface PackedLine { packName?: string | null; packQtyMilli?: number | null; packPriceMinor?: number | null }
export interface InvoiceLine extends PackedLine { lineNo: number; productId: string; name: string; sku: string; hsn?: string | null; unit: string; qtyMilli: number; unitPriceMinor: number; discountMinor: number; offerDiscountMinor?: number; taxRate: number; totalMinor: number; serialNos: string[]; nonReturnable?: boolean; returnedQtyMilli?: number }
export interface OfferGiven { name: string; times: number; savingMinor: number }
export type FullInvoice = Invoice & { lines: InvoiceLine[]; offers?: OfferGiven[] };
export interface InvoicePrint {
  invoice: FullInvoice;
  seller: { name?: string; tradeName?: string; gstin?: string | null; composition?: boolean; phone?: string | null; address?: { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string } | null; branchName?: string };
  upiId?: string | null; terms?: string;
}

export interface Pack { id: string; name: string; sizeMilli: number; barcode?: string | null; salePriceMinor?: number | null; mrpMinor?: number | null; forSale: boolean; forPurchase: boolean }
export interface Product {
  id: string; name: string; sku: string; barcode: string | null; kind: string; unit: string; taxRate: number; priceIncludesTax: boolean;
  salePriceMinor: number; wholesalePriceMinor?: number | null; offer?: { priceMinor?: number | null; from?: string | null; to?: string | null } | null; mrpMinor: number | null; mrpExempt?: boolean; packs?: Pack[]; tracking: 'none' | 'batch' | 'serial'; trackInventory: boolean; isWeighed: boolean;
  reorderLevelMilli: number; brand: string | null; hsn: string | null; description: string | null; attributes: Record<string, string> | null;
  drug: { genericName?: string; schedule?: string; manufacturer?: string; composition?: string; packSize?: string } | null; menu?: { station?: string; foodType?: string; modifiers?: { name: string; priceMinor: number }[] } | null; stockMilli?: number;
  status?: 'active' | 'archived'; categoryId?: string | null; imageUrl?: string | null; /** Only on the item itself, the first one first. */ photos?: { id: string; url: string; first: boolean }[]; variantGroupId?: string | null; /** Only in the list of styles: how many sizes and colours it has. */ variantCount?: number; details?: ProductDetails | null; minAdvertisedMinor?: number | null; reorderQtyMilli?: number; pluCode?: string | null; warrantyMonths?: number | null; nonReturnable?: boolean; custom?: Record<string, unknown> | null;
  /** Left out by the server for people who may not see what goods cost. */
  purchasePriceMinor?: number; avgCostMinor?: number;
}
export interface Category { id: string; name: string; parentId?: string | null; productCount?: number }
export interface ProductDetail {
  product: Product;
  stock: { warehouseId: string; batchId: string | null; qtyMilli: number }[];
  reserved: { id: string; warehouseId: string; qtyMilli: number }[];
  batches: { id: string; batchNo: string; expiryDate: string | null; bestBeforeDate?: string | null; status?: BatchStatus; mrpMinor: number | null }[];
  serials: { id: string; serialNo: string; warehouseId: string }[];
  variants: { id: string; name: string; sku: string; salePriceMinor: number; unit?: string; attributes?: Record<string, string> | null; trackInventory?: boolean; stockMilli?: number; imageUrl?: string | null }[];
}
export interface Warehouse { id: string; name: string; code: string; branchId: string; type: string }
export interface StockRow { id: string; name: string; sku: string; unit: string; tracking: string; qtyMilli: number; reservedMilli: number; availableMilli: number; reorderLevelMilli: number; low: boolean; byWarehouse: Record<string, number> }
export interface StockPage extends Page<StockRow> { summary: { items: number; low: number; out: number }; warehouses: Warehouse[] }
export interface Movement { id: string; date: string; type: string; qtyMilli: number; balanceAfterMilli: number; reason: string | null; ref: { kind: string; id?: string; number?: string } | null; product?: { id: string; name: string; sku: string; unit: string }; batchNo?: string; warehouseName?: string }
export type BatchStatus = 'active' | 'quarantined' | 'recalled';
export interface BatchRow { status?: BatchStatus; statusReason?: string | null; bestBeforeDate?: string | null; quarantinedMilli?: number; batchId: string; batchNo: string; expiryDate: string | null; daysLeft: number | null; qtyMilli: number; warehouseId: string; warehouseName: string; product?: { id: string; name: string; unit: string } }
export type TransferStatus = 'requested' | 'approved' | 'rejected' | 'in_transit' | 'received' | 'cancelled';
export interface Transfer {
  id: string; number: string; date: string; status: TransferStatus; fromWarehouseId: string; toWarehouseId: string; note: string | null;
  /** Names come with the transfer, since a person may not see the other location. */
  fromName?: string; toName?: string; mySide?: { from: boolean; to: boolean };
  lines: { productId: string; name?: string; productName?: string; batchNo?: string | null; serialNos?: string[]; qtyMilli: number; receivedQtyMilli?: number; damagedQtyMilli?: number }[];
}
/** Goods that are here but not for sale until somebody has decided. */
export interface Hold {
  id: string; number: string; createdAt: string; status: 'open' | 'released' | 'written_off' | 'returned_to_supplier'; qtyMilli: number; reason: string; note?: string | null; resultNumber?: string | null;
  product: { id: string; name: string; sku: string; unit: string }; warehouse: { id: string; name: string }; batch?: { id: string; batchNo: string; expiryDate?: string | null } | null;
}

export type SalesOrderStatus = 'draft' | 'confirmed' | 'part_fulfilled' | 'fulfilled' | 'closed' | 'cancelled';
export interface SalesOrder { id: string; number: string; date: string; status: SalesOrderStatus; branchId: string; warehouseId: string; customerId: string; customerName: string; customerPhone?: string | null; customerRef?: string | null; promisedAt?: string | null; note?: string | null; endReason?: string | null; creditApprovedByName?: string | null; totalMinor: number }
export interface SalesOrderRow extends SalesOrder { orderedMilli: number; deliveredMilli: number; keptMilli: number }
export interface SalesOrderLine { productId: string; name: string; sku: string; unit: string; qtyMilli: number; fulfilledQtyMilli: number; returnedQtyMilli?: number; heldQtyMilli: number; freeMilli: number; unitPriceMinor: number; totalMinor: number; tracking: 'none' | 'batch' | 'serial' }
export interface SalesOrderDetail {
  order: SalesOrder & { subtotalMinor: number; discountMinor: number; taxMinor: number; lines: SalesOrderLine[] };
  bills: { id: string; number: string; date: string; totalMinor: number; balanceMinor: number; status: string }[];
  challans?: { id: string; number: string; dispatchedAt: string | null; deliveredAt: string | null; receivedBy: string | null; transporter: string | null; vehicleNo: string | null }[];
  /** Only with advanced wholesale. */
  credit?: { owedMinor: number; onOrderMinor: number; limitMinor: number; leftMinor: number | null } | null;
  history?: { id: string; at: string; summary: string; actorName: string | null }[];
  customer: { id: string; name: string; phone: string | null; balanceMinor: number; creditLimitMinor: number } | null;
}

export interface Party { id: string; name: string; phone: string | null; email: string | null; gstin: string | null; balanceMinor: number; address: { line1?: string; city?: string; state?: string; postalCode?: string } | null }
export interface Supplier extends Party { paymentTermsDays: number; notes?: string | null; custom?: Record<string, unknown> | null }
export interface Customer extends Party { creditLimitMinor: number; loyaltyPoints: number; group: string | null; priceTier: string }
/** A bill or an advance from before the business started here. */
export interface OldBill { id: string; kind: 'bill' | 'advance'; number: string; date: string; dueDate: string | null; amountMinor: number; paidMinor: number; balanceMinor: number }
export interface CustomerDetail { /** Bills and payments are those of this person's branches; what is owed in all is on the customer. */ branches?: { limited: boolean; dueMinor: number }; customer: Customer; /** From before the business started here. */ oldBills?: OldBill[]; invoices: { id: string; number: string; kind: string; date: string; totalMinor: number; balanceMinor: number; status: string }[]; receipts: { id: string; number: string; date: string; amountMinor: number; method: string; voidedAt?: string | null }[]; stats: { spent: number; visits: number; last?: string } }

export interface PurchaseDoc { id: string; number: string; date: string; status: string; supplierId: string; supplier: { name?: string; phone?: string; gstin?: string }; branchId: string; totalMinor: number; taxableMinor: number; taxMinor: number; /** Where the GST of a receipt went: input credit, or the cost of a branch without a GSTIN. */ taxUse?: 'credit' | 'cost'; balanceMinor?: number; expectedDate?: string | null; dueDate?: string | null; note: string | null; kind?: string; supplierInvoiceNo?: string | null; warehouseId?: string | null; purchaseOrderId?: string | null; createdBy?: string; voidReason?: string | null; updatedAt?: string }
export interface PurchaseLine extends PackedLine { productId: string; name: string; sku?: string; unit?: string; qtyMilli: number; receivedQtyMilli?: number; unitPriceMinor: number; totalMinor: number; batchNo?: string | null; expiryDate?: string | null; serialNos?: string[]; freeQtyMilli?: number; packUnitId?: string | null; discountRate?: number; taxRate?: number }

export interface Expense { id: string; number: string; date: string; payee: string | null; amountMinor: number; taxMinor: number; method: string; note: string | null; status: string; account?: { id: string; name: string; code: string } }
export interface Account { id: string; code: string; name: string; type: string; subtype: string | null; archivedAt: string | null; balanceMinor: number }

export interface Dues { totalMinor: number; count: number; top: { id: string; name: string; amountMinor: number }[] }
export interface MoneySummary {
  from: string; to: string; wholeBusiness: boolean; moneyInMinor: number; moneyOutMinor: number; moneyIn: { kind: string; label: string; amountMinor: number }[]; moneyOut: { kind: string; label: string; amountMinor: number }[];
  cashMinor: number | null; bankMinor: number | null; expensesMinor: number; owedToYou: Dues; youOwe: Dues; gst: { outputTaxMinor: number; inputTaxMinor: number; waitingTaxMinor?: number; netPayableMinor: number; expenseTaxMinor: number };
}
/** GST paid on one supplier bill, and where it stands. */
export interface GstCredit {
  id: string; receiptId: string | null; number: string; billDate: string; supplierName: string; supplierGstin: string | null; supplierInvoiceNo: string | null; bill: TaxAmounts;
  waitingMinor: number; claimedMinor: number; givenBackMinor: number; lostMinor: number; claimableMinor: number; toGiveBackMinor: number; claimAgainMinor: number; unpaidMinor: number | null; claimUntil: string; late: boolean; match: CreditMatch;
}
export interface GstCreditEntry { id: string; step: string; returnMonth: string | null; totalMinor: number; reason: string | null; takenBack: boolean; createdAt: string; createdByName: string | null }
export interface GstCreditPage extends Page<GstCredit> { summary: { waitingMinor: number; claimedMinor: number; givenBackMinor: number; late: { count: number; amountMinor: number }; soon: { count: number; amountMinor: number; until: string | null } } }

export interface Employee { id: string; code: string; name: string; phone: string | null; email: string | null; designation: string | null; department: string | null; joinDate: string; status: string; leaveBalance?: Record<string, number> }
export interface Leave { id: string; employeeId: string; employeeName: string | null; type: string; from: string; to: string; halfDay: boolean; daysMilli: number; reason: string; status: string; decidedBy: string | null; decisionNote: string | null; createdAt: string }
export interface AttendanceMark { status: string; checkIn: string | null; checkOut: string | null; overtimeMinutes: number; note: string | null }
export interface AttendanceDay { date: string; holiday: { name: string } | null; rows: { employee: { id: string; name: string; code: string; designation: string | null }; mark: AttendanceMark | null; suggested: string | null }[] }
export interface Claim { id: string; number: string; employeeName: string | null; employeeUserId: string | null; category: string; expenseDate: string; description: string; amountMinor: number; approvedMinor: number | null; status: string; decidedByName: string | null; decisionNote: string | null; bills: number }

export interface ApprovalTask { id: string; kind: 'approval' | 'task'; status: string; workflowName: string; entity: string; entityId: string; entityLabel: string; link: string | null; summary: string; note: string | null; payload: Record<string, unknown>; branchId: string | null; requestedByName: string | null; decidedByName: string | null; decidedAt: string | null; comment: string | null; createdAt: string; escalatedAt: string | null; assignee: { name: string | null }; canDecide?: boolean }
export interface ApprovalPage extends Page<ApprovalTask> { counts: { mine: number; tasks: number } }
export interface AppNotification { id: string; event: string | null; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }
export interface Report { columns: { key: string; label: string; money?: boolean; qty?: boolean }[]; rows: Record<string, unknown>[]; /** For a report that comes in pages: all rows of the period, their sums, and where the next page starts. */ count?: number; totals?: Record<string, number>; next?: string | null }
