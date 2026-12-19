import { Navigate, type RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { ConsultationPage } from './ConsultationPage';
import { PatientProfilePage, PatientsPage } from './PatientsPage';
import { QueuePage } from './QueuePage';
import { ReceptionPage } from './ReceptionPage';
import { ClinicReportsPage } from './ReportsPage';
import { ClinicSetupPage } from './SetupPage';

/** Clinic (healthcare pack) routes under /app. Clinical screens need `healthcare.record.view`. */
export const clinicRoutes: RouteObject[] = [
  { path: 'clinic', element: <Navigate to="/app/clinic/reception" replace /> },
  { path: 'clinic/reception', element: <Gate permission="healthcare.appointment.view"><ReceptionPage /></Gate> },
  { path: 'clinic/queue', element: <Gate permission="healthcare.record.view"><QueuePage /></Gate> },
  { path: 'clinic/visits/:id', element: <Gate permission="healthcare.record.view"><ConsultationPage /></Gate> },
  { path: 'clinic/patients', element: <Gate permission="healthcare.patient.view"><PatientsPage /></Gate> },
  { path: 'clinic/patients/:id', element: <Gate permission="healthcare.patient.view"><PatientProfilePage /></Gate> },
  { path: 'clinic/setup', element: <Gate permission="healthcare.doctor.view"><ClinicSetupPage /></Gate> },
  { path: 'clinic/reports', element: <Gate permission="healthcare.report.view"><ClinicReportsPage /></Gate> },
];
