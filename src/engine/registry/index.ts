import { navigationActions } from './actions/navigation.actions';
import { ordersActions } from './actions/orders.actions';
import { paymentsActions } from './actions/payments.actions';
import { productsActions } from './actions/products.actions';
import { reportsActions } from './actions/reports.actions';
import { ActionRegistry } from './registry';

export const registry = new ActionRegistry([
  ...navigationActions,
  ...productsActions,
  ...paymentsActions,
  ...ordersActions,
  ...reportsActions,
]);
