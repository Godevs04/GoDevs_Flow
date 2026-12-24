import type { FeatureValues } from '@godevsflow/shared/entitlements';

export interface TenantRow {
  id: string;
  name: string;
  slug: string;
  industry: string;
  status: 'active' | 'suspended';
  gstin?: string;
  createdAt: string;
  address?: { city?: string; state?: string };
  activeUsers: number;
  subscription: { planCode: string; status: string; trialEndsAt?: string; currentPeriodEnd: string; standing: 'good' | 'grace' | 'lapsed' } | null;
}

export interface Plan {
  id: string;
  code: string;
  name: string;
  description?: string;
  priceMonthlyMinor: number;
  priceAnnualMinor: number;
  setupFeeMinor: number;
  trialDays: number;
  includedModules: string[];
  limits: { users: number; branches: number; warehouses: number };
  status: 'draft' | 'active' | 'archived';
  features: FeatureValues;
  selfService: boolean;
  publishedAt: string | null;
  subscribers: number;
}

export interface ModuleDef {
  id: string;
  moduleId: string;
  name: string;
  description: string;
  category: string;
  version: string;
  dependencies: string[];
  industries: string[];
  implemented: boolean;
  lifecycle: 'draft' | 'published' | 'retired';
  priceMonthlyMinor: number;
  priceAnnualMinor: number;
  activeTenants: number;
}

export interface TenantDetail {
  organization: TenantRow & { extraIndustryChanges: number; suspendedReason?: string; legalName?: string; phone?: string; currency: string; timezone: string };
  owner: { name: string; email: string } | null;
  subscription: {
    id: string;
    planId: string;
    planCode: string;
    status: string;
    interval: 'monthly' | 'annual';
    currentPeriodStart: string;
    currentPeriodEnd: string;
    trialEndsAt?: string;
    standing: 'good' | 'grace' | 'lapsed';
    limits: { users: number; branches: number; warehouses: number };
  } | null;
  entitlements: { moduleId: string; status: string; source: string; activatedAt?: string }[];
  usage: { users: number; branches: number; warehouses: number };
  industryChanges: { id: string; from: string; to: string; basis: string; at: string }[];
}

export interface PlatformEvent {
  id: string;
  actorName?: string;
  action: string;
  summary?: string;
  organizationId?: string;
  changes?: Record<string, { from: unknown; to: unknown }>;
  ip?: string;
  at: string;
}
