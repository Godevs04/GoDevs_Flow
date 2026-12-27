import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { AdjustmentsPage } from './AdjustmentsPage';
import { CategoriesPage } from './CategoriesPage';
import { CountDetailPage, CountsPage } from './CountsPage';
import { ExpiryPage } from './ExpiryPage';
import { MovementsPage } from './MovementsPage';
import { ProductDetailPage, ProductsPage } from './ProductsPage';
import { StockPage } from './StockPage';
import { TransfersPage } from './TransfersPage';
import { WarrantyPage } from './WarrantyPage';
import { LabelsPage } from './LabelsPage';
import { QuarantinePage } from './QuarantinePage';
import { useCan } from '../../../lib/session';
import { ClaimsPage } from '../electronics/ClaimsPage';
import { WarrantyCardPage } from '../electronics/WarrantyCardPage';

/** Batches belong to the pharmacy and to every shop that keeps stock by batch. */
function ExpiryGate() {
  return <Gate permission={useCan()('pharmacy.batch.view') ? 'pharmacy.batch.view' : 'inventory.stock.view'}><ExpiryPage /></Gate>;
}

/** Routes for the "stock" area, mounted under /app. Each entry wraps its page in <Gate permission>. */
export const stockRoutes: RouteObject[] = [
  { path: 'products', element: <Gate permission="catalog.product.view"><ProductsPage /></Gate> },
  { path: 'products/labels', element: <Gate permission="catalog.product.view"><LabelsPage /></Gate> },
  { path: 'products/:id', element: <Gate permission="catalog.product.view"><ProductDetailPage /></Gate> },
  { path: 'categories', element: <Gate permission="catalog.category.view"><CategoriesPage /></Gate> },
  { path: 'stock', element: <Gate permission="inventory.stock.view"><StockPage /></Gate> },
  { path: 'stock/movements', element: <Gate permission="inventory.stock.view"><MovementsPage /></Gate> },
  { path: 'stock/adjustments', element: <Gate permission="inventory.adjustment.view"><AdjustmentsPage /></Gate> },
  { path: 'stock/transfers', element: <Gate permission="inventory.transfer.view"><TransfersPage /></Gate> },
  { path: 'stock/counts', element: <Gate permission="inventory.count.view"><CountsPage /></Gate> },
  { path: 'stock/counts/:id', element: <Gate permission="inventory.count.view"><CountDetailPage /></Gate> },
  { path: 'stock/quarantine', element: <Gate permission="inventory.hold.view"><QuarantinePage /></Gate> },
  { path: 'expiry', element: <ExpiryGate /> },
  { path: 'warranty', element: <Gate permission="electronics.warranty.view"><WarrantyPage /></Gate> },
  { path: 'print/warranty/:serial', element: <Gate permission="electronics.warranty.view"><WarrantyCardPage /></Gate> },
  { path: 'claims', element: <Gate permission="electronics.claim.view"><ClaimsPage /></Gate> },
];
