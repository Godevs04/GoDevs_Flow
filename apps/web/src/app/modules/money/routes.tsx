import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { AccountLedgerPage, AccountsPage } from './AccountsPage';
import { ExpensesPage } from './ExpensesPage';
import { FinancialsPage } from './FinancialsPage';
import { JournalsPage } from './JournalsPage';

/** Routes for the "money" area (accounting), mounted under /app. */
export const moneyRoutes: RouteObject[] = [
  { path: 'accounts', element: <Gate permission="accounting.account.view"><AccountsPage /></Gate> },
  { path: 'accounts/:id', element: <Gate permission="accounting.journal.view"><AccountLedgerPage /></Gate> },
  { path: 'journals', element: <Gate permission="accounting.journal.view"><JournalsPage /></Gate> },
  { path: 'expenses', element: <Gate permission="accounting.expense.view"><ExpensesPage /></Gate> },
  { path: 'financials', element: <Gate permission="accounting.report.view"><FinancialsPage /></Gate> },
];
