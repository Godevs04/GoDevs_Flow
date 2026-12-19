import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { BatchesPage } from './BatchesPage';
import { DuesPage } from './DuesPage';
import { FeeCounterPage } from './FeeCounterPage';
import { StudentProfilePage } from './StudentProfilePage';
import { StudentsPage } from './StudentsPage';

/** Education (coaching institute) screens, mounted under /app. */
export const educationRoutes: RouteObject[] = [
  { path: 'students', element: <Gate permission="education.student.view"><StudentsPage /></Gate> },
  { path: 'students/:id', element: <Gate permission="education.student.view"><StudentProfilePage /></Gate> },
  { path: 'class-batches', element: <Gate permission="education.batch.view"><BatchesPage /></Gate> },
  { path: 'fee-counter', element: <Gate permission="education.fee.create"><FeeCounterPage /></Gate> },
  { path: 'fee-dues', element: <Gate permission="education.fee.view"><DuesPage /></Gate> },
];
