import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { AccountLedgerPage, AccountsPage } from './AccountsPage';
import { BankReconciliationPage, FixedAssetsPage, PeriodsPage } from './BooksPages';
import { ExpensesPage } from './ExpensesPage';
import { FinancialsPage } from './FinancialsPage';
import { GstCreditPage } from './GstCreditPage';
import { JournalsPage } from './JournalsPage';
import { MoneyPage } from './MoneyPage';

/** Routes for the "money" area (accounting), mounted under /app. */
export const moneyRoutes: RouteObject[] = [
  { path: 'money', element: <Gate permission="accounting.summary.view"><MoneyPage /></Gate> },
  { path: 'accounts', element: <Gate permission="accounting.account.view"><AccountsPage /></Gate> },
  { path: 'accounts/:id', element: <Gate permission="accounting.journal.view"><AccountLedgerPage /></Gate> },
  { path: 'journals', element: <Gate permission="accounting.journal.view"><JournalsPage /></Gate> },
  { path: 'expenses', element: <Gate permission="accounting.expense.view"><ExpensesPage /></Gate> },
  { path: 'gst-credit', element: <Gate permission="accounting.gst.view"><GstCreditPage /></Gate> },
  { path: 'financials', element: <Gate permission="accounting.report.view"><FinancialsPage /></Gate> },
  { path: 'bank', element: <Gate permission="accounting.bank.view"><BankReconciliationPage /></Gate> },
  { path: 'assets', element: <Gate permission="accounting.asset.view"><FixedAssetsPage /></Gate> },
  { path: 'periods', element: <Gate permission="accounting.period.view"><PeriodsPage /></Gate> },
];
