export type LicenseStatus = 'active' | 'suspended' | 'expired';
export type LicensePlan = 'free_trial' | 'free';

export interface StoreDoc {
  id: string;
  code: string;
  name: string;
  category: string;
  subCategory?: string;
  rubricId?: string;
  accentColor?: string;
  ownerEmail: string;
  whatsapp: string;
  pinHash: string; // Formato: pbkdf2$saltHex$hashHex (nunca texto plano)
  licenseStatus: LicenseStatus;
  licensePlan: LicensePlan;
  isAdminBlocked: boolean;
  trialCapSnapshot: number;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeDoc {
  id: string;
  storeId: string;
  name: string;
  role?: string;
  staffUid?: string;
  staffEmail?: string;
  pinHash: string; // Formato: pbkdf2$saltHex$hashHex
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type ExpenseCategory = 'Mercadería' | 'Personal' | 'Servicios' | 'Otros';
export type ExpensePaymentSource = 'caja' | 'externo';

export interface ShiftDoc {
  id: string;
  storeId: string;
  employeeId: string;
  employeeName: string;
  openedAt: string;
  closedAt: string | null;
  totalSales: number;
  saleCount: number;
  totalExpenses?: number;
  expenseCount?: number;
  sentWhatsapp: boolean;
  closedWithoutWhatsapp?: boolean;
  pendingSync?: boolean;
}

export interface SaleDoc {
  id: string;
  storeId: string;
  rawVoiceText: string;
  itemName: string;
  amount: number;
  employeeId: string;
  employeeName: string;
  shiftId: string;
  barcode: string | null;
  note?: string;
  createdAt: string;
  pendingSync?: boolean;
}

export interface ExpenseDoc {
  id: string;
  storeId: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  paymentSource: ExpensePaymentSource;
  employeeId: string;
  employeeName: string;
  shiftId: string;
  rawVoiceText?: string;
  note?: string;
  createdAt: string;
  pendingSync?: boolean;
}

export interface CatalogItemDoc {
  id: string;
  storeId: string;
  name: string;
  normalizedKey: string;
  barcode: string;
  referencePrice: number;
  note?: string;
  trackStock?: boolean;
  stock?: number;
  lowStockThreshold?: number;
  photoUrl?: string;
  salesCount: number;
  totalRevenue: number;
  updatedAt: string;
  pendingSync?: boolean;
}

export interface TrialConfigDoc {
  trialCap: number;
  registeredTrialCount: number;
  supportWhatsapp: string;
  updatedAt: string;
}

export interface StoreBackupPayload {
  version: number;
  exportedAt: string;
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  expenses?: ExpenseDoc[];
  catalog: CatalogItemDoc[];
}

export type SimulatorScreen =
  | 'role_selector'
  | 'owner_auth'
  | 'employee_auth'
  | 'shift_pos'
  | 'catalog_cleanup'
  | 'history'
  | 'my_store'
  | 'super_admin'
  | 'license_blocked';

export type ActiveSession =
  | {
      role: 'owner';
      storeId: string;
      userEmail: string;
      displayName: string;
      shiftId: string | null;
    }
  | {
      role: 'employee';
      storeId: string;
      employeeId: string;
      displayName: string;
      shiftId: string;
    };

export type AppTab = 'simulator' | 'cloud' | 'code' | 'schema' | 'admin';

export type AndroidFileCategory = 'gradle' | 'security' | 'data' | 'ui';

export interface AndroidFile {
  path: string;
  name: string;
  language: 'kotlin' | 'gradle' | 'rules' | 'yaml' | 'xml' | 'json' | 'toml' | 'markdown' | 'properties';
  category: AndroidFileCategory;
  summary: string;
  content: string;
}
