import type {
  CatalogItemDoc,
  EmployeeDoc,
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
  registeredTrialCount: 5,
  supportWhatsapp: '51987654321',
  updatedAt: '2026-12-22T15:00:00.000Z',
};

export const INITIAL_GOOGLE_ACCOUNTS = [
  { email: 'juliocporrasp1985@gmail.com', name: 'Julio Porras' },
  { email: 'bodega.elsol.lima@gmail.com', name: 'Rosa Huamán' },
  { email: 'modas.gamarranorte@gmail.com', name: 'Carlos Quispe' },
];

export interface SeedDataset {
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  catalog: CatalogItemDoc[];
}

export const PLACEHOLDER_HASH_OWNER =
  'pbkdf2$100000$a1b2c3d4e5f60718293a4b5c6d7e8f90$0000000000000000000000000000000000000000000000000000000000000000';

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function isoDaysAgo(days: number, hour = 11): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 20, 0, 0);
  return d.toISOString();
}

export function buildSeedDataset(ownerPinHash: string, empPinHash: string): SeedDataset {
  const stores: StoreDoc[] = [
    {
      id: 'store_donaclara',
      code: 'BDC-482K',
      name: 'Bodega Doña Clara',
      category: 'Alimentos y bebidas',
      subCategory: 'Bodega / Minimarket',
      rubricId: 'food_retail',
      accentColor: '#0E7C5B',
      ownerEmail: 'juliocporrasp1985@gmail.com',
      whatsapp: '51994112233',
      pinHash: ownerPinHash,
      licenseStatus: 'active',
      licensePlan: 'free_trial',
      isAdminBlocked: false,
      trialCapSnapshot: 100,
      createdAt: isoDaysAgo(16, 9),
      updatedAt: isoHoursAgo(2),
    },
    {
      id: 'store_modasgamarra',
      code: 'MGN-719R',
      name: 'Modas Gamarra Norte',
      category: 'Moda y calzado',
      subCategory: 'Tienda de ropa',
      rubricId: 'fashion',
      accentColor: '#1D4E89',
      ownerEmail: 'modas.gamarranorte@gmail.com',
      whatsapp: '51981554422',
      pinHash: ownerPinHash,
      licenseStatus: 'active',
      licensePlan: 'free_trial',
      isAdminBlocked: false,
      trialCapSnapshot: 100,
      createdAt: isoDaysAgo(12, 11),
      updatedAt: isoHoursAgo(5),
    },
    {
      id: 'store_barberia',
      code: 'BRB-214S',
      name: 'Barbería Estilo Lima',
      category: 'Peluquería y belleza',
      subCategory: 'Barbería',
      rubricId: 'beauty',
      accentColor: '#7E2257',
      ownerEmail: 'estilo.lima.barber@gmail.com',
      whatsapp: '51961123456',
      pinHash: ownerPinHash,
      licenseStatus: 'active',
      licensePlan: 'free_trial',
      isAdminBlocked: false,
      trialCapSnapshot: 100,
      createdAt: isoDaysAgo(9, 10),
      updatedAt: isoHoursAgo(4),
    },
    {
      id: 'store_elsol',
      code: 'BES-305M',
      name: 'Bodega El Sol',
      category: 'Alimentos y bebidas',
      subCategory: 'Bodega / Minimarket',
      rubricId: 'food_retail',
      accentColor: '#0E7C5B',
      ownerEmail: 'bodega.elsol.lima@gmail.com',
      whatsapp: '51972338811',
      pinHash: ownerPinHash,
      licenseStatus: 'suspended',
      licensePlan: 'free_trial',
      isAdminBlocked: true,
      trialCapSnapshot: 100,
      createdAt: isoDaysAgo(18, 8),
      updatedAt: isoDaysAgo(2, 17),
    },
    {
      id: 'store_santarosa',
      code: 'MSR-881N',
      name: 'Minimarket Santa Rosa',
      category: 'Alimentos y bebidas',
      subCategory: 'Bodega / Minimarket',
      rubricId: 'food_retail',
      accentColor: '#0E7C5B',
      ownerEmail: 'santarosa.mercado@gmail.com',
      whatsapp: '51955220099',
      pinHash: ownerPinHash,
      licenseStatus: 'expired',
      licensePlan: 'free_trial',
      isAdminBlocked: false,
      trialCapSnapshot: 100,
      createdAt: isoDaysAgo(25, 8),
      updatedAt: isoDaysAgo(4, 20),
    },
  ];

  const employees: EmployeeDoc[] = [
    {
      id: 'emp_lucia',
      storeId: 'store_donaclara',
      name: 'Lucía',
      pinHash: empPinHash,
      active: true,
      createdAt: isoDaysAgo(14, 10),
    },
    {
      id: 'emp_mateo',
      storeId: 'store_donaclara',
      name: 'Mateo',
      pinHash: empPinHash,
      active: true,
      createdAt: isoDaysAgo(12, 10),
    },
    {
      id: 'emp_andrea',
      storeId: 'store_modasgamarra',
      name: 'Andrea',
      pinHash: empPinHash,
      active: true,
      createdAt: isoDaysAgo(11, 12),
    },
    {
      id: 'emp_diego',
      storeId: 'store_elsol',
      name: 'Diego',
      pinHash: empPinHash,
      active: false,
      createdAt: isoDaysAgo(14, 9),
    },
  ];

  const shifts: ShiftDoc[] = [
    {
      id: 'shift_demo_today',
      storeId: 'store_donaclara',
      employeeId: 'emp_lucia',
      employeeName: 'Lucía',
      openedAt: isoHoursAgo(4),
      closedAt: null,
      totalSales: 62.5,
      saleCount: 3,
      sentWhatsapp: false,
    },
    {
      id: 'shift_demo_week',
      storeId: 'store_donaclara',
      employeeId: 'emp_mateo',
      employeeName: 'Mateo',
      openedAt: isoDaysAgo(3, 9),
      closedAt: isoDaysAgo(3, 18),
      totalSales: 108.0,
      saleCount: 2,
      sentWhatsapp: true,
      closedWithoutWhatsapp: false,
    },
    {
      id: 'shift_demo_month',
      storeId: 'store_donaclara',
      employeeId: 'emp_lucia',
      employeeName: 'Lucía',
      openedAt: isoDaysAgo(12, 8),
      closedAt: isoDaysAgo(12, 17),
      totalSales: 48.0,
      saleCount: 1,
      sentWhatsapp: false,
      closedWithoutWhatsapp: true,
    },
    {
      id: 'shift_demo_ropa',
      storeId: 'store_modasgamarra',
      employeeId: 'emp_andrea',
      employeeName: 'Andrea',
      openedAt: isoHoursAgo(3),
      closedAt: null,
      totalSales: 245.0,
      saleCount: 4,
      sentWhatsapp: false,
    },
  ];

  const sales: SaleDoc[] = [
    {
      id: 'sale_today_1',
      storeId: 'store_donaclara',
      rawVoiceText: 'gaseosa tres litros, doce cincuenta',
      itemName: 'Gaseosa tres litros',
      amount: 12.5,
      employeeId: 'emp_lucia',
      employeeName: 'Lucía',
      shiftId: 'shift_demo_today',
      barcode: '7750885012041',
      createdAt: isoHoursAgo(3),
    },
    {
      id: 'sale_today_2',
      storeId: 'store_donaclara',
      rawVoiceText: 'arroz cinco kilos, veintidós soles',
      itemName: 'Arroz cinco kilos',
      amount: 22.0,
      employeeId: 'emp_lucia',
      employeeName: 'Lucía',
      shiftId: 'shift_demo_today',
      barcode: null,
      createdAt: isoHoursAgo(2),
    },
    {
      id: 'sale_today_3',
      storeId: 'store_donaclara',
      rawVoiceText: 'aceite botella grande, veintiocho soles',
      itemName: 'Aceite botella grande',
      amount: 28.0,
      employeeId: 'emp_lucia',
      employeeName: 'Lucía',
      shiftId: 'shift_demo_today',
      barcode: null,
      createdAt: isoHoursAgo(1),
    },
    {
      id: 'sale_week_1',
      storeId: 'store_donaclara',
      rawVoiceText: 'buzo escolar, ochenta soles',
      itemName: 'Buzo escolar',
      amount: 80.0,
      employeeId: 'emp_mateo',
      employeeName: 'Mateo',
      shiftId: 'shift_demo_week',
      barcode: null,
      createdAt: isoDaysAgo(3, 12),
    },
    {
      id: 'sale_week_2',
      storeId: 'store_donaclara',
      rawVoiceText: 'aceite botella grande, veintiocho soles',
      itemName: 'Aceite botella grande',
      amount: 28.0,
      employeeId: 'emp_mateo',
      employeeName: 'Mateo',
      shiftId: 'shift_demo_week',
      barcode: null,
      createdAt: isoDaysAgo(3, 15),
    },
    {
      id: 'sale_month_1',
      storeId: 'store_donaclara',
      rawVoiceText: 'leche caja, cuarenta y ocho soles',
      itemName: 'Leche caja',
      amount: 48.0,
      employeeId: 'emp_lucia',
      employeeName: 'Lucía',
      shiftId: 'shift_demo_month',
      barcode: null,
      createdAt: isoDaysAgo(12, 11),
    },
    {
      id: 'sale_ropa_1',
      storeId: 'store_modasgamarra',
      rawVoiceText: 'buzo, ochenta soles',
      itemName: 'Buzo',
      amount: 80.0,
      employeeId: 'emp_andrea',
      employeeName: 'Andrea',
      shiftId: 'shift_demo_ropa',
      barcode: null,
      createdAt: isoHoursAgo(2.5),
    },
    {
      id: 'sale_ropa_2',
      storeId: 'store_modasgamarra',
      rawVoiceText: 'dos polos, sesenta soles',
      itemName: 'Dos polos',
      amount: 60.0,
      employeeId: 'emp_andrea',
      employeeName: 'Andrea',
      shiftId: 'shift_demo_ropa',
      barcode: null,
      createdAt: isoHoursAgo(2),
    },
    {
      id: 'sale_ropa_3',
      storeId: 'store_modasgamarra',
      rawVoiceText: 'gorra negra, veinticinco soles',
      itemName: 'Gorra negra',
      amount: 25.0,
      employeeId: 'emp_andrea',
      employeeName: 'Andrea',
      shiftId: 'shift_demo_ropa',
      barcode: '7750123400129',
      createdAt: isoHoursAgo(1.5),
    },
    {
      id: 'sale_ropa_4',
      storeId: 'store_modasgamarra',
      rawVoiceText: 'buzo, ochenta soles',
      itemName: 'Buzo',
      amount: 80.0,
      employeeId: 'emp_andrea',
      employeeName: 'Andrea',
      shiftId: 'shift_demo_ropa',
      barcode: null,
      createdAt: isoHoursAgo(0.8),
    },
  ];

  const catalog: CatalogItemDoc[] = [
    {
      id: 'cat_gaseosa',
      storeId: 'store_donaclara',
      name: 'Gaseosa tres litros',
      normalizedKey: 'gaseosa tres litros',
      barcode: '7750885012041',
      referencePrice: 12.5,
      note: 'Inca Kola / Coca',
      trackStock: true,
      stock: 8,
      lowStockThreshold: 3,
      salesCount: 1,
      totalRevenue: 12.5,
      updatedAt: isoHoursAgo(3),
    },
    {
      id: 'cat_arroz',
      storeId: 'store_donaclara',
      name: 'Arroz cinco kilos',
      normalizedKey: 'arroz cinco kilos',
      barcode: '7750998123456',
      referencePrice: 22.0,
      note: 'Bolsa 5kg',
      trackStock: true,
      stock: 2,
      lowStockThreshold: 3,
      salesCount: 1,
      totalRevenue: 22.0,
      updatedAt: isoHoursAgo(2),
    },
    {
      id: 'cat_gorra',
      storeId: 'store_modasgamarra',
      name: 'Gorra negra',
      normalizedKey: 'gorra negra',
      barcode: '7750123400129',
      referencePrice: 25.0,
      note: 'Talla única / Negro',
      trackStock: true,
      stock: 5,
      lowStockThreshold: 2,
      salesCount: 1,
      totalRevenue: 25.0,
      updatedAt: isoHoursAgo(1.5),
    },
  ];

  return { stores, employees, shifts, sales, catalog };
}
