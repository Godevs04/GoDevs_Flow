import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { CustomerDetailPage, CustomersPage } from './CustomersPage';
import { BackOrdersPage, DealersPage } from './DealersPage';
import { DispatchPage } from './DispatchPage';
import { ChallanPrintPage } from './print/ChallanPrintPage';
import { PrintDesignerPage } from './print/PrintDesignerPage';
import { PrintSalePage } from './print/PrintSalePage';
import { OffersPage } from './OffersPage';
import { QuotationsPage } from './QuotationsPage';
import { RegistersPage } from './RegistersPage';
import { ReportsPage } from './ReportsPage';
import { PriceListsPage } from './PriceListsPage';
import { SaleDetailPage, SalesPage } from './SalesPages';
import { SalesOrdersPage } from './SalesOrdersPage';

/** Routes for the "sell" area, mounted under /app. Each entry wraps its page in <Gate permission>. Add new screens (e.g. pos) to this array. */
export const sellRoutes: RouteObject[] = [
  { path: 'sales', element: <Gate permission="pos.sale.view"><SalesPage /></Gate> },
  { path: 'sales/:id', element: <Gate permission="pos.sale.view"><SaleDetailPage /></Gate> },
  { path: 'print/sale/:id', element: <Gate permission="pos.sale.view"><PrintSalePage /></Gate> },
  { path: 'quotations', element: <Gate permission="pos.quotation.view"><QuotationsPage /></Gate> },
  { path: 'print/quotation/:id', element: <Gate permission="pos.quotation.view"><PrintSalePage source="quotation" /></Gate> },
  { path: 'offers', element: <Gate permission="pos.promotion.view"><OffersPage /></Gate> },
  { path: 'sales-orders', element: <Gate permission="wholesale.order.view"><SalesOrdersPage /></Gate> },
  { path: 'price-lists', element: <Gate permission="wholesale.pricelist.view"><PriceListsPage /></Gate> },
  { path: 'dealers', element: <Gate permission="wholesale.dealer.view"><DealersPage /></Gate> },
  { path: 'back-orders', element: <Gate permission="wholesale.backorder.view"><BackOrdersPage /></Gate> },
  { path: 'dispatch', element: <Gate permission="wholesale.dispatch.view"><DispatchPage /></Gate> },
  { path: 'print/challan/:id', element: <Gate permission="wholesale.dispatch.view"><ChallanPrintPage /></Gate> },
  { path: 'registers', element: <Gate permission="pos.register.view"><RegistersPage /></Gate> },
  { path: 'reports', element: <Gate permission="pos.report.view"><ReportsPage /></Gate> },
  { path: 'customers', element: <Gate permission="crm.customer.view"><CustomersPage /></Gate> },
  { path: 'customers/:id', element: <Gate permission="crm.customer.view"><CustomerDetailPage /></Gate> },
  { path: 'print-designer', element: <Gate permission="pos.template.view"><PrintDesignerPage /></Gate> },
];
