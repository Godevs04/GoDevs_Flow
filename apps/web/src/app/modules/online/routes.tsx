import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { CouponsPage } from './CouponsPage';
import { OnlineCataloguePage } from './OnlineCataloguePage';
import { OnlineOrdersPage } from './OnlineOrdersPage';
import { OrderStatusPage, StorefrontPage } from './StorefrontPage';

/** E-commerce back office, mounted under /app. */
export const onlineRoutes: RouteObject[] = [
  { path: 'online-orders', element: <Gate permission="ecommerce.order.view"><OnlineOrdersPage /></Gate> },
  { path: 'online-catalogue', element: <Gate permission="ecommerce.listing.view"><OnlineCataloguePage /></Gate> },
  { path: 'coupons', element: <Gate permission="ecommerce.coupon.view"><CouponsPage /></Gate> },
];

/** Public storefront (no sign-in), mounted at the top level. */
export const storefrontRoutes: RouteObject[] = [
  { path: '/shop/:slug', element: <StorefrontPage /> },
  { path: '/shop/:slug/order/:token', element: <OrderStatusPage /> },
];
