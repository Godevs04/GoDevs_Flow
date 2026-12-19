import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { AttendancePage } from './AttendancePage';
import { EmployeeDetailPage, EmployeesPage } from './EmployeesPage';
import { LeavePage } from './LeavePage';
import { ExitDetailPage, ExitsPage } from './ExitsPage';
import { PayrollPage, PayrollRunPage, PayslipPage } from './PayrollPage';
import { ReimbursementsPage } from './ReimbursementsPage';
import { ReviewsPage } from './ReviewsPage';

/** Routes for the "people" area (HRM & payroll), mounted under /app. */
export const peopleRoutes: RouteObject[] = [
  { path: 'employees', element: <Gate permission="hrm.employee.view"><EmployeesPage /></Gate> },
  { path: 'employees/:id', element: <Gate permission="hrm.employee.view"><EmployeeDetailPage /></Gate> },
  { path: 'attendance', element: <Gate permission="hrm.attendance.view"><AttendancePage /></Gate> },
  { path: 'leave', element: <Gate permission="hrm.leave.view"><LeavePage /></Gate> },
  { path: 'payroll', element: <Gate permission="payroll.run.view"><PayrollPage /></Gate> },
  { path: 'payroll/runs/:id', element: <Gate permission="payroll.run.view"><PayrollRunPage /></Gate> },
  { path: 'payroll/payslips/:id', element: <Gate permission="payroll.payslip.view"><PayslipPage /></Gate> },
  // HR completeness: expense claims, performance reviews, exits and final settlement.
  { path: 'reimbursements', element: <Gate permission="hrm.reimbursement.create"><ReimbursementsPage /></Gate> },
  { path: 'reviews', element: <Gate permission="hrm.review.view"><ReviewsPage /></Gate> },
  { path: 'exits', element: <Gate permission="hrm.exit.view"><ExitsPage /></Gate> },
  { path: 'exits/:id', element: <Gate permission="hrm.exit.view"><ExitDetailPage /></Gate> },
];
