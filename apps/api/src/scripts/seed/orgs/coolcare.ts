import type { OrgSpec } from '../types';

/** Suspended tenant: set up but not trading, so the platform console shows a suspension. */
export const coolcare: OrgSpec = {
  key: 'coolcare', seed: 808, name: 'CoolCare Services', legalName: 'CoolCare Services', industry: 'services', plan: 'growth',
  modules: ['pos', 'accounting', 'services'],
  ownerEmail: 'owner@coolcare.demo', ownerName: 'Joseph Mathew', phone: '0484 2401 234', email: 'office@coolcare.demo', pan: 'AAKFC1357R', gstin: '32AAKFC1357R1Z6',
  address: { line1: 'Door 41/2210, Chittoor Road', city: 'Kochi', state: 'Kerala', postalCode: '682035' },
  mainBranchName: 'Kochi workshop',
  branches: [],
  staff: [{ name: 'Anjali Menon', email: 'auditor@coolcare.demo', role: 'auditor', branches: 'all' }],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'owner@coolcare.demo',
  categories: ['Services'],
  products: [
    { name: 'AC general service', cat: 'Services', kind: 'service', price: 650, gst: 18, cost: 0, hsn: '998719' },
    { name: 'Washing machine repair visit', cat: 'Services', kind: 'service', price: 450, gst: 18, cost: 0, hsn: '998719' },
  ],
  customers: [{ name: 'Thomas Varghese', phone: '9847012345' }],
  suppliers: [],
  employees: [],
  capital: 0,
  expenses: [],
  suspended: true,
  noHistory: true,
};
