import type { GstScheme } from '@godevsflow/shared/billing';

export interface Address {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  gstin?: string;
  phone?: string;
  address?: Address;
  isDefault: boolean;
  archivedAt?: string;
  warehouseCount: number;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  branchId: string;
  type: 'store' | 'warehouse' | 'kitchen' | 'transit' | 'production';
}

export interface Role {
  id: string;
  name: string;
  key: string;
  description?: string;
  permissions: string[];
  system: boolean;
  locked: boolean;
  userCount: number;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  phone?: string;
  roleIds: string[];
  branchAccess: { all: boolean; branchIds: string[] };
  status: 'active' | 'disabled';
  lastLoginAt?: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  actorType: 'user' | 'platform' | 'system';
  actorName?: string;
  action: string;
  entity?: string;
  entityId?: string;
  summary?: string;
  changes?: Record<string, { from: unknown; to: unknown }>;
  ip?: string;
  at: string;
}

export interface ModuleRow {
  moduleId: string;
  name: string;
  description: string;
  category: string;
  version: string;
  dependencies: string[];
  priceMonthlyMinor: number;
  entitlement: { status: 'available' | 'activated' | 'suspended' | 'deactivated'; source: string; activatedAt?: string } | null;
  missingDependencies: string[];
}

export interface Organization {
  gstScheme: GstScheme;
  id: string;
  name: string;
  legalName?: string;
  gstin?: string;
  pan?: string;
  phone?: string;
  email?: string;
  industry: string;
  timezone: string;
  currency: string;
  address?: Address;
  slug: string;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
