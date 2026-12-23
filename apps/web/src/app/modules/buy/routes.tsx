import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { PurchaseOrderDetailPage, PurchaseOrderEditorPage, PurchaseOrdersPage } from './PurchaseOrdersPage';
import { NewPurchasePage, PurchaseDetailPage, PurchasesPage } from './PurchasesPage';
import { ReorderPage } from './ReorderPage';
import { SupplierDetailPage, SuppliersPage } from './SuppliersPage';

/** Routes for the "buy" area, mounted under /app. Each entry wraps its page in <Gate permission>. */
export const buyRoutes: RouteObject[] = [
  { path: 'reorder', element: <Gate permission="inventory.stock.view"><ReorderPage /></Gate> },
  { path: 'suppliers', element: <Gate permission="purchasing.supplier.view"><SuppliersPage /></Gate> },
  { path: 'suppliers/:id', element: <Gate permission="purchasing.supplier.view"><SupplierDetailPage /></Gate> },
  { path: 'purchase-orders', element: <Gate permission="purchasing.order.view"><PurchaseOrdersPage /></Gate> },
  { path: 'purchase-orders/new', element: <Gate permission="purchasing.order.create"><PurchaseOrderEditorPage /></Gate> },
  { path: 'purchase-orders/:id', element: <Gate permission="purchasing.order.view"><PurchaseOrderDetailPage /></Gate> },
  { path: 'purchase-orders/:id/edit', element: <Gate permission="purchasing.order.edit"><PurchaseOrderEditorPage /></Gate> },
  { path: 'purchases', element: <Gate permission="purchasing.receipt.view"><PurchasesPage /></Gate> },
  { path: 'purchases/new', element: <Gate permission="purchasing.receipt.create"><NewPurchasePage /></Gate> },
  { path: 'purchases/:id', element: <Gate permission="purchasing.receipt.view"><PurchaseDetailPage /></Gate> },
];
