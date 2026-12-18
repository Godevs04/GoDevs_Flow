import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { FloorPage } from './FloorPage';
import { KitchenPage } from './KitchenPage';
import { OrderPage } from './OrderPage';
import { RecipesPage } from './RecipesPage';

/** Routes for the "restaurant" area, mounted under /app. Each entry wraps its page in <Gate permission>. */
export const restaurantRoutes: RouteObject[] = [
  { path: 'restaurant', element: <Gate permission="restaurant.order.view"><FloorPage /></Gate> },
  { path: 'restaurant/order/:id', element: <Gate permission="restaurant.order.view"><OrderPage /></Gate> },
  { path: 'kitchen', element: <Gate permission="restaurant.kitchen.view"><KitchenPage /></Gate> },
  { path: 'recipes', element: <Gate permission="restaurant.recipe.view"><RecipesPage /></Gate> },
];
