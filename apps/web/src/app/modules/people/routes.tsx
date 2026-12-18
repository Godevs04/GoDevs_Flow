import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { AttendancePage } from './AttendancePage';
import { EmployeeDetailPage, EmployeesPage } from './EmployeesPage';
import { LeavePage } from './LeavePage';
import { PayrollPage, PayrollRunPage, PayslipPage } from './PayrollPage';

/** Routes for the "people" area (HRM & payroll), mounted under /app. */
export const peopleRoutes: RouteObject[] = [
  { path: 'employees', element: <Gate permission="hrm.employee.view"><EmployeesPage /></Gate> },
  { path: 'employees/:id', element: <Gate permission="hrm.employee.view"><EmployeeDetailPage /></Gate> },
  { path: 'attendance', element: <Gate permission="hrm.attendance.view"><AttendancePage /></Gate> },
  { path: 'leave', element: <Gate permission="hrm.leave.view"><LeavePage /></Gate> },
  { path: 'payroll', element: <Gate permission="payroll.run.view"><PayrollPage /></Gate> },
  { path: 'payroll/runs/:id', element: <Gate permission="payroll.run.view"><PayrollRunPage /></Gate> },
  { path: 'payroll/payslips/:id', element: <Gate permission="payroll.payslip.view"><PayslipPage /></Gate> },
];
