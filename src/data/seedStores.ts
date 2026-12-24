import type {
  CatalogItemDoc,
  EmployeeDoc,
  ExpenseDoc,
  SaleDoc,
  ShiftDoc,
  StoreDoc,
  TrialConfigDoc,
} from '../types/pos';

// Hashes precalculados PBKDF2-SHA256 (100000 iteraciones) — nunca guardamos PIN en texto plano.
// Para la demo interactiva: Dueños usan PIN 1234 y colaboradores usan PIN 2468,
// regenerados dinámicamente en el arranque si el navegador aún no tiene hashes reales.
export const DEMO_DEFAULT_OWNER_PIN = '1234';
export const DEMO_DEFAULT_EMP_PIN = '2468';

export const INITIAL_TRIAL_CONFIG: TrialConfigDoc = {
  trialCap: 100,
  registeredTrialCount: 0,
  supportWhatsapp: '51987654321',
  updatedAt: '2026-12-23T00:00:00.000Z',
};

export const INITIAL_GOOGLE_ACCOUNTS = [
  { email: 'juliocporrasp1985@gmail.com', name: 'Julio Porras' },
];

export interface SeedDataset {
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  expenses: ExpenseDoc[];
  catalog: CatalogItemDoc[];
}

export const PLACEHOLDER_HASH_OWNER =
  'pbkdf2$100000$a1b2c3d4e5f60718293a4b5c6d7e8f90$0000000000000000000000000000000000000000000000000000000000000000';

export function buildSeedDataset(_ownerPinHash: string, _empPinHash: string): SeedDataset {
  return {
    stores: [],
    employees: [],
    shifts: [],
    sales: [],
    expenses: [],
    catalog: [],
  };
}
