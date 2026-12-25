import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { AdminPanelView } from './components/AdminPanelView';
import { CloudFirebaseView } from './components/CloudFirebaseView';
import { CodeExplorer } from './components/CodeExplorer';
import { FirestoreInspector } from './components/FirestoreInspector';
import { PhoneSimulator } from './components/PhoneSimulator';
import { SecuritySchemaView } from './components/SecuritySchemaView';
import {
  buildSeedDataset,
  DEMO_DEFAULT_EMP_PIN,
  DEMO_DEFAULT_OWNER_PIN,
  INITIAL_GOOGLE_ACCOUNTS,
  INITIAL_TRIAL_CONFIG,
} from './data/seedStores';
import type {
  ActiveSession,
  AppTab,
  CatalogItemDoc,
  EmployeeDoc,
  ExpenseCategory,
  ExpenseDoc,
  ExpensePaymentSource,
  LicenseStatus,
  SaleDoc,
  ShiftDoc,
  SimulatorScreen,
  StoreBackupPayload,
  StoreDoc,
  TrialConfigDoc,
} from './types/pos';
import { downloadAndroidProjectZip } from './utils/exportZip';
import { generateStoreCode, hashPin, verifyPin } from './utils/pinHash';
import type { User } from 'firebase/auth';
import {
  deleteCloudExpense,
  deleteCloudSale,
  fetchOwnerCloudData,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  fullResetFirebaseAndAuth,
  releaseCloudAuthAccount,
  resetOwnerCredentialsAndPin,
  sendOwnerPinResetEmail,
  sendOwnerVerificationEmailIfNeeded,
  signInWithGoogle,
  signOutCloud,
  subscribeAuth,
  syncStoreToCloud,
  updateCloudSale,
  wipeAllCloudStores,
} from './firebase';

const LAST_EMAIL_KEY = 'vozcaja_last_owner_email';

const STORAGE_KEY = 'vozcaja_pos_workspace_v2';
const LEGACY_STORAGE_KEY = 'vozcaja_pos_workspace_v1';

interface PersistedWorkspace {
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  expenses?: ExpenseDoc[];
  catalog: CatalogItemDoc[];
  trialConfig: TrialConfigDoc;
  googleAccounts: { email: string; name: string }[];
}

function loadSavedWorkspace(): PersistedWorkspace | null {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedWorkspace;
    if (!Array.isArray(parsed.stores)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'simulator', label: 'Simulador' },
  { id: 'cloud', label: 'Nube Firebase' },
  { id: 'code', label: 'Código fuente' },
  { id: 'schema', label: 'Reglas y esquema' },
  { id: 'admin', label: 'Panel admin' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('simulator');
  const [selectedCodePath, setSelectedCodePath] = useState<string>(
    'app/src/main/java/pe/vozcaja/pos/data/repository/FirestoreRepository.kt'
  );
  const [zipBusy, setZipBusy] = useState(false);

  const [ready, setReady] = useState(false);
  const [stores, setStores] = useState<StoreDoc[]>([]);
  const [employees, setEmployees] = useState<EmployeeDoc[]>([]);
  const [shifts, setShifts] = useState<ShiftDoc[]>([]);
  const [sales, setSales] = useState<SaleDoc[]>([]);
  const [expenses, setExpenses] = useState<ExpenseDoc[]>([]);
  const [catalog, setCatalog] = useState<CatalogItemDoc[]>([]);
  const [trialConfig, setTrialConfig] = useState<TrialConfigDoc>(INITIAL_TRIAL_CONFIG);
  const [googleAccounts, setGoogleAccounts] = useState(INITIAL_GOOGLE_ACCOUNTS);

  const [screen, setScreen] = useState<SimulatorScreen>('role_selector');
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [lastOwnerEmail, setLastOwnerEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_EMAIL_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudFeedback, setCloudFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    return subscribeAuth((u) => setCloudUser(u));
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Initialize workspace from localStorage or seed with real PBKDF2-SHA256 hashes
  useEffect(() => {
    let cancelled = false;
    async function init() {
      const saved = loadSavedWorkspace();
      if (saved) {
        if (cancelled) return;
        setStores(saved.stores);
        setEmployees(saved.employees);
        setShifts(saved.shifts);
        setSales(saved.sales);
        setExpenses(saved.expenses ?? []);
        setCatalog(saved.catalog);
        setTrialConfig(saved.trialConfig ?? INITIAL_TRIAL_CONFIG);
        setGoogleAccounts(saved.googleAccounts ?? INITIAL_GOOGLE_ACCOUNTS);
        setReady(true);
        return;
      }

      const [ownerHash, empHash] = await Promise.all([
        hashPin(DEMO_DEFAULT_OWNER_PIN),
        hashPin(DEMO_DEFAULT_EMP_PIN),
      ]);
      if (cancelled) return;
      const seed = buildSeedDataset(ownerHash, empHash);
      setStores(seed.stores);
      setEmployees(seed.employees);
      setShifts(seed.shifts);
      setSales(seed.sales);
      setExpenses(seed.expenses);
      setCatalog(seed.catalog);
      setTrialConfig({
        ...INITIAL_TRIAL_CONFIG,
        registeredTrialCount: seed.stores.filter((s) => s.licensePlan === 'free_trial').length,
      });
      setReady(true);
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist workspace mutations (keeps offline PIN & catalog cache ready)
  useEffect(() => {
    if (!ready) return;
    const payload: PersistedWorkspace = {
      stores,
      employees,
      shifts,
      sales,
      expenses,
      catalog,
      trialConfig,
      googleAccounts,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [catalog, employees, expenses, googleAccounts, ready, sales, shifts, stores, trialConfig]);

  const activeStore = useMemo(() => {
    if (session) {
      return stores.find((s) => s.id === session.storeId) ?? null;
    }
    return stores[0] ?? null;
  }, [session, stores]);

  const pendingSyncCount = useMemo(() => {
    if (!activeStore) return 0;
    const storeId = activeStore.id;
    return (
      sales.filter((s) => s.storeId === storeId && s.pendingSync).length +
      expenses.filter((e) => e.storeId === storeId && e.pendingSync).length +
      shifts.filter((sh) => sh.storeId === storeId && sh.pendingSync).length +
      catalog.filter((c) => c.storeId === storeId && c.pendingSync).length
    );
  }, [activeStore, catalog, expenses, sales, shifts]);

  // Auto-flush offline queue markers when connectivity returns
  useEffect(() => {
    if (!isOnline || !ready) return;
    const hasPending =
      sales.some((s) => s.pendingSync) ||
      expenses.some((e) => e.pendingSync) ||
      shifts.some((sh) => sh.pendingSync) ||
      catalog.some((c) => c.pendingSync);
    if (!hasPending) return;
    setSales((prev) => prev.map((s) => (s.pendingSync ? { ...s, pendingSync: false } : s)));
    setExpenses((prev) => prev.map((e) => (e.pendingSync ? { ...e, pendingSync: false } : e)));
    setShifts((prev) => prev.map((sh) => (sh.pendingSync ? { ...sh, pendingSync: false } : sh)));
    setCatalog((prev) => prev.map((c) => (c.pendingSync ? { ...c, pendingSync: false } : c)));
    notify('Conexión recuperada: movimientos offline sincronizados.');
  }, [catalog, expenses, isOnline, notify, ready, sales, shifts]);

  // Enforce license gate whenever activeStore switches to suspended/expired
  useEffect(() => {
    if (!session || !activeStore) return;
    const canOperate = activeStore.licenseStatus === 'active' && !activeStore.isAdminBlocked;
    if (
      !canOperate &&
      (screen === 'shift_pos' || screen === 'catalog_cleanup' || screen === 'history')
    ) {
      setScreen('license_blocked');
    } else if (canOperate && screen === 'license_blocked') {
      setScreen('shift_pos');
    }
  }, [activeStore, screen, session]);

  const handleDownloadZip = useCallback(async () => {
    setZipBusy(true);
    try {
      await downloadAndroidProjectZip();
      notify('Proyecto Android descargado en vozcaja-pos-android.zip');
    } finally {
      setZipBusy(false);
    }
  }, [notify]);

  const handleRegisterOwner = useCallback(
    async (payload: {
      email: string;
      storeName: string;
      category: string;
      subCategory?: string;
      rubricId?: string;
      accentColor?: string;
      whatsapp: string;
      pin: string;
    }) => {
      const currentTrialCount = stores.filter((s) => s.licensePlan === 'free_trial').length;
      if (currentTrialCount >= trialConfig.trialCap) {
        return {
          ok: false,
          error: `Se alcanzó el límite de ${trialConfig.trialCap} tiendas de prueba.`,
        };
      }

      const duplicate = stores.find(
        (s) => s.ownerEmail.toLowerCase() === payload.email.toLowerCase()
      );
      if (duplicate) {
        return {
          ok: false,
          error: `Ya existe una tienda (${duplicate.code}) registrada con este correo.`,
        };
      }

      const pinHash = await hashPin(payload.pin);
      const code = generateStoreCode(
        payload.storeName,
        new Set(stores.map((s) => s.code))
      );
      const now = new Date().toISOString();
      const newStore: StoreDoc = {
        id: `store_${Date.now()}`,
        code,
        name: payload.storeName,
        category: payload.category,
        subCategory: payload.subCategory,
        rubricId: payload.rubricId,
        accentColor: payload.accentColor,
        ownerEmail: payload.email,
        whatsapp: payload.whatsapp.replace(/\D/g, '') || '51900000000',
        pinHash,
        licenseStatus: 'active',
        licensePlan: 'free_trial',
        isAdminBlocked: false,
        trialCapSnapshot: trialConfig.trialCap,
        createdAt: now,
        updatedAt: now,
      };

      const newShift: ShiftDoc = {
        id: `shift_${Date.now()}`,
        storeId: newStore.id,
        employeeId: 'owner',
        employeeName: 'Dueño',
        openedAt: now,
        closedAt: null,
        totalSales: 0,
        saleCount: 0,
        sentWhatsapp: false,
      };

      setStores((prev) => [newStore, ...prev]);
      setShifts((prev) => [newShift, ...prev]);
      setTrialConfig((prev) => ({
        ...prev,
        registeredTrialCount: currentTrialCount + 1,
        updatedAt: now,
      }));
      if (!googleAccounts.some((a) => a.email.toLowerCase() === payload.email.toLowerCase())) {
        setGoogleAccounts((prev) => [
          ...prev,
          { email: payload.email, name: payload.email.split('@')[0] },
        ]);
      }
      try {
        localStorage.setItem(LAST_EMAIL_KEY, payload.email);
      } catch {
        // Ignore
      }
      setLastOwnerEmail(payload.email);

      setSession({
        role: 'owner',
        storeId: newStore.id,
        userEmail: payload.email,
        displayName: 'Dueño',
        shiftId: newShift.id,
      });
      setScreen('shift_pos');
      let welcomeEmailSent = false;
      if (isOnline && cloudUser && cloudUser.email?.toLowerCase() === payload.email.toLowerCase()) {
        welcomeEmailSent = await sendOwnerVerificationEmailIfNeeded(cloudUser).catch(() => false);
      }
      notify(
        welcomeEmailSent
          ? `Tienda ${newStore.code} creada. Correo de bienvenida enviado a ${payload.email}.`
          : `Tienda ${newStore.code} creada. Acceso offline con PIN habilitado.`
      );
      return { ok: true, store: newStore, welcomeEmailSent };
    },
    [cloudUser, googleAccounts, isOnline, notify, stores, trialConfig.trialCap]
  );

  const handleLoginOwner = useCallback(
    async (payload: { email: string; pin: string }) => {
      const store = stores.find(
        (s) => s.ownerEmail.toLowerCase() === payload.email.toLowerCase()
      );
      if (!store) {
        return {
          ok: false,
          error: `No hay una tienda asociada a ${payload.email}.`,
        };
      }
      const valid = await verifyPin(payload.pin, store.pinHash);
      if (!valid) {
        return {
          ok: false,
          error: 'PIN de negocio incorrecto (demo: 1234).',
        };
      }

      const existingShift = shifts.find(
        (sh) => sh.storeId === store.id && sh.closedAt === null
      );
      const shiftId = existingShift?.id ?? `shift_${Date.now()}`;
      if (!existingShift) {
        setShifts((prev) => [
          {
            id: shiftId,
            storeId: store.id,
            employeeId: 'owner',
            employeeName: 'Dueño',
            openedAt: new Date().toISOString(),
            closedAt: null,
            totalSales: 0,
            saleCount: 0,
            sentWhatsapp: false,
          },
          ...prev,
        ]);
      }

      try {
        localStorage.setItem(LAST_EMAIL_KEY, store.ownerEmail);
      } catch {
        // Ignore
      }
      setLastOwnerEmail(store.ownerEmail);

      setSession({
        role: 'owner',
        storeId: store.id,
        userEmail: store.ownerEmail,
        displayName: 'Dueño',
        shiftId,
      });

      if (store.licenseStatus !== 'active' || store.isAdminBlocked) {
        setScreen('license_blocked');
      } else {
        setScreen('shift_pos');
      }
      return { ok: true, store };
    },
    [shifts, stores]
  );

  const handleLoginEmployee = useCallback(
    async (payload: { storeCode: string; employeeName: string; pin: string }) => {
      const store = stores.find(
        (s) => s.code.toUpperCase() === payload.storeCode.toUpperCase()
      );
      if (!store) {
        return { ok: false, error: 'Código de tienda no encontrado.' };
      }

      if (store.licenseStatus !== 'active' || store.isAdminBlocked) {
        setSession({
          role: 'employee',
          storeId: store.id,
          employeeId: 'blocked',
          displayName: payload.employeeName,
          shiftId: 'blocked',
        });
        setScreen('license_blocked');
        return { ok: true, store };
      }

      const employee = employees.find(
        (e) =>
          e.storeId === store.id &&
          e.name.toLowerCase() === payload.employeeName.toLowerCase()
      );
      if (!employee) {
        return { ok: false, error: 'Colaborador no registrado en esta tienda.' };
      }
      if (!employee.active) {
        return { ok: false, error: 'Este colaborador tiene el acceso revocado.' };
      }

      const valid = await verifyPin(payload.pin, employee.pinHash);
      if (!valid) {
        return { ok: false, error: 'PIN personal incorrecto (demo: 2468).' };
      }

      const shiftId = `shift_${Date.now()}`;
      const newShift: ShiftDoc = {
        id: shiftId,
        storeId: store.id,
        employeeId: employee.id,
        employeeName: employee.name,
        openedAt: new Date().toISOString(),
        closedAt: null,
        totalSales: 0,
        saleCount: 0,
        sentWhatsapp: false,
      };
      setShifts((prev) => [newShift, ...prev]);
      setSession({
        role: 'employee',
        storeId: store.id,
        employeeId: employee.id,
        displayName: employee.name,
        shiftId,
      });
      setScreen('shift_pos');
      notify(`Turno iniciado para ${employee.name} en ${store.code}.`);
      return { ok: true, store };
    },
    [employees, notify, stores]
  );

  const handleRecordSale = useCallback(
    (payload: {
      rawVoiceText: string;
      itemName: string;
      amount: number;
      barcode?: string | null;
      note?: string;
    }) => {
      if (!activeStore) return;
      if (activeStore.licenseStatus !== 'active' || activeStore.isAdminBlocked) {
        setScreen('license_blocked');
        return;
      }
      const now = new Date().toISOString();
      const shiftId = session?.shiftId ?? `shift_quick_${activeStore.id}`;
      const normalizedItem = payload.itemName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
      const sale: SaleDoc = {
        id: `sale_${Date.now()}`,
        storeId: activeStore.id,
        rawVoiceText: payload.rawVoiceText,
        itemName: payload.itemName,
        amount: payload.amount,
        employeeId: session?.role === 'employee' ? session.employeeId : 'owner',
        employeeName: session?.displayName ?? 'Dueño',
        shiftId,
        barcode: payload.barcode ?? null,
        note: payload.note?.trim() || undefined,
        createdAt: now,
        pendingSync: !isOnline,
      };
      setSales((prev) => [sale, ...prev]);
      setShifts((prev) =>
        prev.map((sh) =>
          sh.id === shiftId
            ? {
                ...sh,
                totalSales: Number((sh.totalSales + payload.amount).toFixed(2)),
                saleCount: sh.saleCount + 1,
                pendingSync: sh.pendingSync || !isOnline,
              }
            : sh
        )
      );
      // Descuento automático progresivo de stock si el producto está registrado con control de stock
      setCatalog((prev) =>
        prev.map((c) => {
          if (c.storeId === activeStore.id && c.normalizedKey === normalizedItem) {
            const nextStock =
              c.trackStock && typeof c.stock === 'number' ? Math.max(0, c.stock - 1) : c.stock;
            return {
              ...c,
              stock: nextStock,
              salesCount: c.salesCount + 1,
              totalRevenue: Number((c.totalRevenue + payload.amount).toFixed(2)),
              updatedAt: now,
              pendingSync: c.pendingSync || !isOnline,
            };
          }
          return c;
        })
      );
    },
    [activeStore, isOnline, session]
  );

  const handleRecordExpense = useCallback(
    (payload: {
      rawVoiceText?: string;
      description: string;
      amount: number;
      category: ExpenseCategory;
      paymentSource: ExpensePaymentSource;
      note?: string;
    }) => {
      if (!activeStore) return;
      if (activeStore.licenseStatus !== 'active' || activeStore.isAdminBlocked) {
        setScreen('license_blocked');
        return;
      }
      const now = new Date().toISOString();
      const shiftId = session?.shiftId ?? `shift_quick_${activeStore.id}`;
      const isEmployee = session?.role === 'employee';
      const safeCategory: ExpenseCategory =
        isEmployee && payload.category === 'Personal' ? 'Otros' : payload.category;

      const expense: ExpenseDoc = {
        id: `exp_${Date.now()}`,
        storeId: activeStore.id,
        description: payload.description.trim(),
        amount: payload.amount,
        category: safeCategory,
        paymentSource: payload.paymentSource,
        employeeId: isEmployee ? session.employeeId : 'owner',
        employeeName: session?.displayName ?? 'Dueño',
        shiftId,
        rawVoiceText: payload.rawVoiceText,
        note: payload.note?.trim() || undefined,
        createdAt: now,
        pendingSync: !isOnline,
      };
      setExpenses((prev) => [expense, ...prev]);
      setShifts((prev) =>
        prev.map((sh) =>
          sh.id === shiftId
            ? {
                ...sh,
                totalExpenses: Number(((sh.totalExpenses ?? 0) + payload.amount).toFixed(2)),
                expenseCount: (sh.expenseCount ?? 0) + 1,
                pendingSync: sh.pendingSync || !isOnline,
              }
            : sh
        )
      );
      notify(`Egreso guardado: -S/ ${payload.amount.toFixed(2)}`);
    },
    [activeStore, isOnline, notify, session]
  );

  const handleUpdateSale = useCallback(
    (saleId: string, patch: { itemName: string; amount: number; note?: string }) => {
      if (session?.role === 'employee') {
        notify('Solo el dueño puede editar ingresos.');
        return;
      }
      const cleanName = patch.itemName.trim().slice(0, 120);
      const nextAmount = Number(patch.amount);
      if (!cleanName || !Number.isFinite(nextAmount) || nextAmount <= 0 || nextAmount >= 100000) {
        notify('Ingresa un detalle válido y un monto mayor a 0.');
        return;
      }
      const cleanNote = patch.note?.trim() ? patch.note.trim().slice(0, 160) : undefined;
      const target = sales.find((s) => s.id === saleId);
      if (!target) return;
      const delta = nextAmount - target.amount;
      setSales((prev) =>
        prev.map((s) =>
          s.id === saleId
            ? {
                ...s,
                itemName: cleanName,
                amount: nextAmount,
                note: cleanNote,
                pendingSync: s.pendingSync || !isOnline,
              }
            : s
        )
      );
      setShifts((prev) =>
        prev.map((sh) =>
          sh.id === target.shiftId
            ? {
                ...sh,
                totalSales: Math.max(0, Number((sh.totalSales + delta).toFixed(2))),
              }
            : sh
        )
      );
      if (cloudUser && isOnline && activeStore) {
        updateCloudSale(activeStore.id, saleId, {
          itemName: cleanName,
          amount: nextAmount,
          note: cleanNote ?? null,
        }).catch(() => undefined);
      }
      notify(`Ingreso actualizado: ${cleanName} (S/ ${nextAmount.toFixed(2)}).`);
    },
    [activeStore, cloudUser, isOnline, notify, sales, session?.role]
  );

  const handleDeleteSale = useCallback(
    (saleId: string) => {
      if (session?.role === 'employee') {
        notify('Solo el dueño puede eliminar ingresos.');
        return;
      }
      const target = sales.find((s) => s.id === saleId);
      setSales((prev) => prev.filter((s) => s.id !== saleId));
      if (target) {
        setShifts((prev) =>
          prev.map((sh) =>
            sh.id === target.shiftId
              ? {
                  ...sh,
                  totalSales: Math.max(0, Number((sh.totalSales - target.amount).toFixed(2))),
                  saleCount: Math.max(0, sh.saleCount - 1),
                }
              : sh
          )
        );
      }
      if (cloudUser && isOnline && activeStore) {
        deleteCloudSale(activeStore.id, saleId).catch(() => undefined);
      }
      notify('Ingreso eliminado por el dueño.');
    },
    [activeStore, cloudUser, isOnline, notify, sales, session?.role]
  );

  const handleDeleteExpense = useCallback(
    (expenseId: string) => {
      if (session?.role === 'employee') {
        notify('Solo el dueño puede eliminar egresos.');
        return;
      }
      const target = expenses.find((e) => e.id === expenseId);
      setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      if (target) {
        setShifts((prev) =>
          prev.map((sh) =>
            sh.id === target.shiftId
              ? {
                  ...sh,
                  totalExpenses: Math.max(
                    0,
                    Number(((sh.totalExpenses ?? 0) - target.amount).toFixed(2))
                  ),
                  expenseCount: Math.max(0, (sh.expenseCount ?? 0) - 1),
                }
              : sh
          )
        );
      }
      if (cloudUser && isOnline && activeStore) {
        deleteCloudExpense(activeStore.id, expenseId).catch(() => undefined);
      }
      notify('Egreso eliminado.');
    },
    [activeStore, cloudUser, expenses, isOnline, notify, session?.role]
  );

  const handleCloseShift = useCallback(
    (sentWhatsapp: boolean, closedWithoutWhatsapp = false) => {
      if (!session?.shiftId) return;
      setShifts((prev) =>
        prev.map((sh) =>
          sh.id === session.shiftId
            ? {
                ...sh,
                closedAt: new Date().toISOString(),
                sentWhatsapp,
                closedWithoutWhatsapp,
              }
            : sh
        )
      );
      notify(
        closedWithoutWhatsapp
          ? 'Turno cerrado sin WhatsApp (registrado en historial).'
          : 'Turno cerrado y resumen preparado para WhatsApp.'
      );
    },
    [notify, session]
  );

  const handleVerifyOwnerPin = useCallback(
    async (storeId: string, pin: string) => {
      const store = stores.find((s) => s.id === storeId);
      if (!store) return false;
      return verifyPin(pin, store.pinHash);
    },
    [stores]
  );

  const handleAssignBarcode = useCallback(
    (payload: {
      itemId?: string;
      normalizedKey: string;
      itemName: string;
      barcode: string;
      referencePrice: number;
      note?: string;
      trackStock?: boolean;
      stock?: number;
      lowStockThreshold?: number;
      photoUrl?: string;
    }) => {
      if (!activeStore) return;
      const now = new Date().toISOString();
      const nextNormalizedKey = payload.itemName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
      setCatalog((prev) => {
        const exists = payload.itemId
          ? prev.find((c) => c.id === payload.itemId)
          : prev.find(
              (c) =>
                c.storeId === activeStore.id &&
                (c.normalizedKey === payload.normalizedKey ||
                  c.normalizedKey === nextNormalizedKey)
            );
        if (exists) {
          return prev.map((c) =>
            c.id === exists.id
              ? {
                  ...c,
                  name: payload.itemName,
                  normalizedKey: nextNormalizedKey || c.normalizedKey,
                  barcode: payload.barcode,
                  referencePrice: payload.referencePrice,
                  note: payload.note,
                  trackStock: payload.trackStock ?? c.trackStock ?? false,
                  stock: payload.trackStock ? payload.stock ?? c.stock ?? 0 : undefined,
                  lowStockThreshold: payload.lowStockThreshold ?? c.lowStockThreshold ?? 3,
                  photoUrl: payload.photoUrl === '' ? undefined : payload.photoUrl ?? c.photoUrl,
                  updatedAt: now,
                }
              : c
          );
        }
        return [
          {
            id: `cat_${Date.now()}`,
            storeId: activeStore.id,
            name: payload.itemName,
            normalizedKey: nextNormalizedKey || payload.normalizedKey,
            barcode: payload.barcode,
            referencePrice: payload.referencePrice,
            note: payload.note,
            trackStock: payload.trackStock ?? false,
            stock: payload.trackStock ? payload.stock ?? 0 : undefined,
            lowStockThreshold: payload.lowStockThreshold ?? 3,
            photoUrl: payload.photoUrl || undefined,
            salesCount: 1,
            totalRevenue: payload.referencePrice,
            updatedAt: now,
          },
          ...prev,
        ];
      });
      setSales((prev) =>
        prev.map((s) => {
          const k = s.itemName
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
          if (s.storeId === activeStore.id && k === payload.normalizedKey) {
            return { ...s, barcode: payload.barcode || s.barcode, itemName: payload.itemName };
          }
          return s;
        })
      );
      notify(`Guardado en catálogo: ${payload.itemName}.`);
    },
    [activeStore, notify]
  );

  const handleDeleteCatalogItem = useCallback(
    (itemId: string) => {
      setCatalog((prev) => prev.filter((c) => c.id !== itemId));
      notify('Producto eliminado del catálogo.');
    },
    [notify]
  );

  const handleSetStock = useCallback(
    (itemId: string, nextStock: number) => {
      const clamped = Number.isFinite(nextStock)
        ? Math.max(0, Math.min(999999, Math.round(nextStock)))
        : 0;
      const now = new Date().toISOString();
      setCatalog((prev) =>
        prev.map((c) =>
          c.id === itemId
            ? {
                ...c,
                trackStock: true,
                stock: clamped,
                updatedAt: now,
              }
            : c
        )
      );
      notify(`Stock actualizado a ${clamped}.`);
    },
    [notify]
  );

  const handleUpdateStore = useCallback(
    (
      storeId: string,
      patch: Partial<
        Pick<
          StoreDoc,
          | 'name'
          | 'whatsapp'
          | 'category'
          | 'subCategory'
          | 'rubricId'
          | 'accentColor'
          | 'licenseStatus'
          | 'licensePlan'
          | 'isAdminBlocked'
        >
      >
    ) => {
      setStores((prev) =>
        prev.map((s) =>
          s.id === storeId
            ? { ...s, ...patch, updatedAt: new Date().toISOString() }
            : s
        )
      );
      notify('Cambios de tienda actualizados.');
    },
    [notify]
  );

  const handleExportBackup = useCallback(
    (storeId: string) => {
      const store = stores.find((s) => s.id === storeId);
      const payload: StoreBackupPayload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        stores: store ? [store] : stores,
        employees: employees.filter((e) => !store || e.storeId === storeId),
        shifts: shifts.filter((sh) => !store || sh.storeId === storeId),
        sales: sales.filter((s) => !store || s.storeId === storeId),
        expenses: expenses.filter((ex) => !store || ex.storeId === storeId),
        catalog: catalog.filter((c) => !store || c.storeId === storeId),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vozcaja-respaldo-${(store?.code ?? 'tienda').toLowerCase()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Copia de seguridad descargada en JSON.');
    },
    [catalog, employees, expenses, notify, sales, shifts, stores]
  );

  const handleRestoreBackup = useCallback(
    (rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson) as StoreBackupPayload;
        if (!Array.isArray(parsed.stores) || !Array.isArray(parsed.sales)) {
          return { ok: false, error: 'El archivo no es un respaldo válido de VozCaja.' };
        }
        const mergeById = <T extends { id: string }>(current: T[], incoming: T[]): T[] => {
          const map = new Map<string, T>();
          current.forEach((item) => map.set(item.id, item));
          incoming.forEach((item) => map.set(item.id, item));
          return Array.from(map.values());
        };
        setStores((prev) => mergeById(prev, parsed.stores));
        setEmployees((prev) => mergeById(prev, parsed.employees ?? []));
        setShifts((prev) => mergeById(prev, parsed.shifts ?? []));
        setSales((prev) => mergeById(prev, parsed.sales ?? []));
        setExpenses((prev) => mergeById(prev, parsed.expenses ?? []));
        setCatalog((prev) => mergeById(prev, parsed.catalog ?? []));
        notify('Copia de seguridad restaurada correctamente.');
        return { ok: true };
      } catch {
        return { ok: false, error: 'No se pudo leer el archivo JSON.' };
      }
    },
    [notify]
  );

  const handleExportCsv = useCallback(
    (storeId: string) => {
      const store = stores.find((s) => s.id === storeId);
      const storeSales = sales.filter((s) => s.storeId === storeId);
      const header = 'Fecha,Producto,Monto_Soles,Responsable,Texto_Voz,Codigo\n';
      const rows = storeSales
        .map((s) =>
          [
            new Date(s.createdAt).toLocaleString('es-PE'),
            s.itemName,
            s.amount.toFixed(2),
            s.employeeName,
            s.rawVoiceText,
            s.barcode ?? '',
          ]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(',')
        )
        .join('\n');
      const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ventas-${(store?.code ?? 'tienda').toLowerCase()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Ventas exportadas en CSV (Excel).');
    },
    [notify, sales, stores]
  );

  const handleUpdateLicense = useCallback(
    (storeId: string, status: LicenseStatus) => {
      handleUpdateStore(storeId, {
        licenseStatus: status,
        isAdminBlocked: status !== 'active',
      });
    },
    [handleUpdateStore]
  );

  const handleAddEmployee = useCallback(
    async (storeId: string, name: string, pin: string, role?: string) => {
      const cleanName = name.trim();
      const cleanRole = role?.trim() || 'Cajero';
      if (cleanName.length < 2) {
        return { ok: false, error: 'Ingresa el nombre del colaborador.' };
      }
      if (!/^\d{4,6}$/.test(pin.trim())) {
        return { ok: false, error: 'El PIN debe tener entre 4 y 6 dígitos.' };
      }
      const duplicate = employees.some(
        (e) =>
          e.storeId === storeId &&
          e.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        return { ok: false, error: 'Ya existe un colaborador con ese nombre en esta tienda.' };
      }
      const pinHash = await hashPin(pin);
      const now = new Date().toISOString();
      const newEmp: EmployeeDoc = {
        id: `emp_${Date.now()}`,
        storeId,
        name: cleanName,
        role: cleanRole,
        pinHash,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      setEmployees((prev) => [newEmp, ...prev]);
      notify(`${cleanName} (${cleanRole}) agregado con PIN protegido.`);
      return { ok: true };
    },
    [employees, notify]
  );

  const handleUpdateEmployee = useCallback(
    async (
      employeeId: string,
      patch: { name: string; role?: string; pin?: string }
    ) => {
      const cleanName = patch.name.trim();
      const cleanRole = patch.role?.trim() || 'Cajero';
      if (cleanName.length < 2) {
        return { ok: false, error: 'El nombre debe tener al menos 2 caracteres.' };
      }
      const cleanPin = patch.pin?.trim() ?? '';
      if (cleanPin && !/^\d{4,6}$/.test(cleanPin)) {
        return { ok: false, error: 'El nuevo PIN debe tener entre 4 y 6 dígitos.' };
      }
      const newPinHash = cleanPin ? await hashPin(cleanPin) : null;
      const now = new Date().toISOString();
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === employeeId
            ? {
                ...e,
                name: cleanName,
                role: cleanRole,
                pinHash: newPinHash ?? e.pinHash,
                updatedAt: now,
              }
            : e
        )
      );
      notify(
        newPinHash
          ? `Colaborador ${cleanName} y su PIN actualizados.`
          : `Datos de ${cleanName} actualizados.`
      );
      return { ok: true };
    },
    [notify]
  );

  const handleToggleEmployeeActive = useCallback(
    (employeeId: string, active: boolean) => {
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === employeeId
            ? { ...e, active, updatedAt: new Date().toISOString() }
            : e
        )
      );
      notify(active ? 'Colaborador habilitado.' : 'Acceso de colaborador revocado.');
    },
    [notify]
  );

  const handleDeleteEmployee = useCallback(
    (employeeId: string) => {
      setEmployees((prev) => prev.filter((e) => e.id !== employeeId));
      notify('Colaborador eliminado. Sus ventas y turnos anteriores permanecen intactos.');
    },
    [notify]
  );

  const handleDeleteStore = useCallback(
    (storeId: string) => {
      setStores((prev) => prev.filter((s) => s.id !== storeId));
      setEmployees((prev) => prev.filter((e) => e.storeId !== storeId));
      setSales((prev) => prev.filter((s) => s.storeId !== storeId));
      setExpenses((prev) => prev.filter((ex) => ex.storeId !== storeId));
      setShifts((prev) => prev.filter((sh) => sh.storeId !== storeId));
      setCatalog((prev) => prev.filter((c) => c.storeId !== storeId));
      if (session?.storeId === storeId) {
        setSession(null);
        setScreen('role_selector');
      }
      notify('Tienda eliminada y accesos revocados.');
    },
    [notify, session]
  );

  const handleDeleteAllStores = useCallback(() => {
    setStores([]);
    setEmployees([]);
    setShifts([]);
    setSales([]);
    setExpenses([]);
    setCatalog([]);
    setTrialConfig((prev) => ({
      ...prev,
      registeredTrialCount: 0,
      updatedAt: new Date().toISOString(),
    }));
    setSession(null);
    setScreen('role_selector');
    notify('Todos los negocios registrados fueron borrados.');
  }, [notify]);

  const openCodeFile = useCallback((path: string) => {
    setSelectedCodePath(path);
    setActiveTab('code');
  }, []);

  const freeTrialCount = useMemo(
    () => stores.filter((s) => s.licensePlan === 'free_trial').length,
    [stores]
  );

  const handleCloudSignIn = useCallback(async () => {
    setCloudBusy(true);
    setCloudFeedback(null);
    try {
      const u = await signInWithGoogle();
      setCloudUser(u);
      const msg = `Conectado a la nube: ${u.email ?? 'Google'}`;
      setCloudFeedback({ type: 'ok', text: msg });
      notify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.';
      setCloudFeedback({ type: 'error', text: msg });
      notify(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [notify]);

  const handleCloudSignOut = useCallback(async () => {
    await signOutCloud();
    setCloudUser(null);
    setCloudFeedback({ type: 'ok', text: 'Sesión de nube cerrada.' });
    notify('Sesión de nube cerrada.');
  }, [notify]);

  const handleCloudPush = useCallback(async () => {
    if (!cloudUser || !activeStore) return;
    setCloudBusy(true);
    setCloudFeedback(null);
    try {
      const storeCatalog = catalog.filter((c) => c.storeId === activeStore.id);
      const storeSales = sales.filter((s) => s.storeId === activeStore.id);
      const storeEmployees = employees.filter((e) => e.storeId === activeStore.id);
      const storeExpenses = expenses.filter((ex) => ex.storeId === activeStore.id);
      const res = await syncStoreToCloud(
        cloudUser,
        activeStore,
        storeCatalog,
        storeSales,
        storeEmployees,
        storeExpenses
      );
      const msg = `Nube actualizada: ${res.syncedCatalog} productos, ${res.syncedSales} ventas, ${res.syncedExpenses} egresos y ${res.syncedEmployees} colaboradores.`;
      setCloudFeedback({ type: 'ok', text: msg });
      notify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al subir datos a la nube.';
      setCloudFeedback({ type: 'error', text: msg });
      notify(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [activeStore, catalog, cloudUser, employees, expenses, notify, sales]);

  const handleCloudPull = useCallback(async () => {
    if (!cloudUser) return;
    setCloudBusy(true);
    setCloudFeedback(null);
    try {
      const data = await fetchOwnerCloudData(cloudUser.uid);
      if (data.stores.length === 0) {
        const msg = 'Aún no hay tiendas guardadas en la nube para esta cuenta.';
        setCloudFeedback({ type: 'ok', text: msg });
        notify(msg);
        return;
      }
      const mergeById = <T extends { id: string }>(current: T[], incoming: T[]): T[] => {
        const map = new Map<string, T>();
        current.forEach((item) => map.set(item.id, item));
        incoming.forEach((item) => map.set(item.id, item));
        return Array.from(map.values());
      };
      setStores((prev) => mergeById(prev, data.stores));
      setEmployees((prev) => mergeById(prev, data.employees));
      setShifts((prev) => mergeById(prev, data.shifts));
      setSales((prev) => mergeById(prev, data.sales));
      setExpenses((prev) => mergeById(prev, data.expenses));
      setCatalog((prev) => mergeById(prev, data.catalog));
      const msg = `Recuperados ${data.stores.length} negocios, ${data.catalog.length} productos, ${data.sales.length} ventas y ${data.expenses.length} egresos.`;
      setCloudFeedback({ type: 'ok', text: msg });
      notify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al recuperar datos de la nube.';
      setCloudFeedback({ type: 'error', text: msg });
      notify(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [cloudUser, notify]);

  const handleCloudWipeStores = useCallback(async () => {
    if (!cloudUser) return;
    setCloudBusy(true);
    setCloudFeedback(null);
    try {
      const deleted = await wipeAllCloudStores(cloudUser);
      setStores([]);
      setEmployees([]);
      setShifts([]);
      setSales([]);
      setExpenses([]);
      setCatalog([]);
      setTrialConfig((prev) => ({
        ...prev,
        registeredTrialCount: 0,
        updatedAt: new Date().toISOString(),
      }));
      setSession(null);
      setScreen('role_selector');
      const msg = `Nube limpiada: ${deleted} negocios borrados en Firebase y entorno local.`;
      setCloudFeedback({ type: 'ok', text: msg });
      notify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo vaciar Firebase.';
      setCloudFeedback({ type: 'error', text: msg });
      notify(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [cloudUser, notify]);

  const handleCloudResetPin = useCallback(
    async (newPin: string) => {
      if (!cloudUser) return;
      setCloudBusy(true);
      setCloudFeedback(null);
      try {
        const res = await resetOwnerCredentialsAndPin(cloudUser, newPin);
        const targetEmail = (cloudUser.email ?? '').trim().toLowerCase();
        if (targetEmail) {
          setStores((prev) =>
            prev.map((s) =>
              s.ownerEmail.trim().toLowerCase() === targetEmail
                ? { ...s, pinHash: res.newPinHash, updatedAt: new Date().toISOString() }
                : s
            )
          );
        }
        const msg =
          res.updatedStores > 0
            ? `Claves reiniciadas: Firebase Auth y ${res.updatedStores} negocio(s) en Firestore ya usan tu nuevo PIN.`
            : 'Clave vinculada en Firebase Auth. Ya puedes entrar o registrar tu negocio en el APK con ese correo y tu nuevo PIN.';
        setCloudFeedback({ type: 'ok', text: msg });
        notify(msg);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'No se pudo reiniciar la clave en Firebase.';
        setCloudFeedback({ type: 'error', text: msg });
        notify(msg);
      } finally {
        setCloudBusy(false);
      }
    },
    [cloudUser, notify]
  );

  const handleCloudReleaseAuth = useCallback(async () => {
    setCloudBusy(true);
    setCloudFeedback(null);
    try {
      await releaseCloudAuthAccount();
      setCloudUser(null);
      const msg = 'Correo liberado en Firebase Auth. Ya puedes registrarte con Correo + PIN en el APK.';
      setCloudFeedback({ type: 'ok', text: msg });
      notify(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo liberar el correo en Firebase Auth.';
      setCloudFeedback({ type: 'error', text: msg });
      notify(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [notify]);

  const handleCloudFullReset = useCallback(async () => {
    if (!cloudUser) return;
    setCloudBusy(true);
    setCloudFeedback(null);
    try {
      const deleted = await fullResetFirebaseAndAuth(cloudUser);
      setCloudUser(null);
      setStores([]);
      setEmployees([]);
      setShifts([]);
      setSales([]);
      setExpenses([]);
      setCatalog([]);
      setTrialConfig((prev) => ({
        ...prev,
        registeredTrialCount: 0,
        updatedAt: new Date().toISOString(),
      }));
      setSession(null);
      setScreen('role_selector');
      const msg = `Reinicio total completado (${deleted} negocios eliminados y correo Auth liberado). Ya puedes registrarte de nuevo en el APK.`;
      setCloudFeedback({ type: 'ok', text: msg });
      notify(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo completar el reinicio total en Firebase.';
      setCloudFeedback({ type: 'error', text: msg });
      notify(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [cloudUser, notify]);

  const handleSendPinReset = useCallback(
    async (email: string) => {
      const clean = email.trim().toLowerCase();
      if (!clean || !clean.includes('@')) {
        return { ok: false, error: 'Ingresa un correo electrónico válido.' };
      }
      if (!isOnline) {
        return {
          ok: false,
          error:
            'Necesitas conexión a internet para enviar el correo de recuperación. Si ya ingresaste antes en este teléfono, entra con tu PIN actual.',
        };
      }
      try {
        await sendOwnerPinResetEmail(clean);
        notify(`Correo de recuperación enviado a ${clean}.`);
        return {
          ok: true,
          message: `Enviamos un enlace a ${clean}. Al cambiar la clave en el enlace, escribe un PIN de exactamente 6 dígitos para que el APK lo sincronice automático.`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo enviar el correo.';
        return { ok: false, error: msg };
      }
    },
    [isOnline, notify]
  );

  const handleLockCashier = useCallback(() => {
    setSession(null);
    setScreen('role_selector');
    notify('Caja bloqueada. Tu catálogo y PINs locales siguen listos incluso sin señal.');
  }, [notify]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F6F8] text-slate-900">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-5 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('simulator');
          }}
          className="font-bold text-lg tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          VozCaja POS
        </a>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  isActive
                    ? 'text-slate-900 border-[#0E7C5B]'
                    : 'text-slate-500 border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <button
          onClick={handleDownloadZip}
          disabled={zipBusy}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-60 text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          {zipBusy ? 'Generando...' : 'Descargar ZIP'}
        </button>
      </header>

      {/* Mobile Navigation Strip */}
      <nav className="md:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1 overflow-x-auto">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-5 lg:px-8 py-8">
        {!ready ? (
          <div className="py-24 text-center text-sm text-slate-500">
            Preparando hashes PBKDF2-SHA256 y entorno de prueba...
          </div>
        ) : (
          <>
            {activeTab === 'simulator' && (
              <div className="grid grid-cols-1 lg:grid-cols-[410px_1fr] gap-8 lg:gap-12 items-start">
                <PhoneSimulator
                  screen={screen}
                  onScreenChange={setScreen}
                  stores={stores}
                  employees={employees}
                  shifts={shifts}
                  sales={sales}
                  expenses={expenses}
                  catalog={catalog}
                  trialConfig={trialConfig}
                  googleAccounts={googleAccounts}
                  lastOwnerEmail={lastOwnerEmail}
                  isOnline={isOnline}
                  pendingSyncCount={pendingSyncCount}
                  session={session}
                  activeStore={activeStore}
                  onRegisterOwner={handleRegisterOwner}
                  onLoginOwner={handleLoginOwner}
                  onLoginEmployee={handleLoginEmployee}
                  onRecordSale={handleRecordSale}
                  onUpdateSale={handleUpdateSale}
                  onDeleteSale={handleDeleteSale}
                  onRecordExpense={handleRecordExpense}
                  onDeleteExpense={handleDeleteExpense}
                  onCloseShift={handleCloseShift}
                  onVerifyOwnerPin={handleVerifyOwnerPin}
                  onSendPinReset={handleSendPinReset}
                  onLockCashier={handleLockCashier}
                  onAssignBarcode={handleAssignBarcode}
                  onDeleteCatalogItem={handleDeleteCatalogItem}
                  onSetStock={handleSetStock}
                  onUpdateStore={handleUpdateStore}
                  onAddEmployee={handleAddEmployee}
                  onUpdateEmployee={handleUpdateEmployee}
                  onToggleEmployeeActive={handleToggleEmployeeActive}
                  onDeleteEmployee={handleDeleteEmployee}
                  onUpdateLicense={handleUpdateLicense}
                  onDeleteStore={handleDeleteStore}
                  onExportBackup={handleExportBackup}
                  onRestoreBackup={handleRestoreBackup}
                  onExportCsv={handleExportCsv}
                  onLogout={() => {
                    setSession(null);
                    setScreen('role_selector');
                  }}
                />
                <FirestoreInspector
                  stores={stores}
                  employees={employees}
                  shifts={shifts}
                  sales={sales}
                  expenses={expenses}
                  catalog={catalog}
                  trialConfig={trialConfig}
                  activeStore={activeStore}
                  session={session}
                  cloudEmail={cloudUser?.email ?? null}
                  cloudBusy={cloudBusy}
                  cloudProjectId={FIREBASE_PROJECT_ID}
                  cloudDatabaseId={FIRESTORE_DATABASE_ID}
                  cloudFeedback={cloudFeedback}
                  onCloudSignIn={handleCloudSignIn}
                  onCloudSignOut={handleCloudSignOut}
                  onCloudPush={handleCloudPush}
                  onCloudPull={handleCloudPull}
                  onCloudResetPin={handleCloudResetPin}
                  onCloudWipe={handleCloudWipeStores}
                  onCloudReleaseAuth={handleCloudReleaseAuth}
                  onCloudFullReset={handleCloudFullReset}
                  onClearLocalStores={handleDeleteAllStores}
                  onUpdateLicense={handleUpdateLicense}
                  onOpenCodeTab={openCodeFile}
                  onOpenAdminTab={() => setActiveTab('admin')}
                  onOpenCloudTab={() => setActiveTab('cloud')}
                />
              </div>
            )}

            {activeTab === 'cloud' && (
              <CloudFirebaseView
                stores={stores}
                inspectedStore={activeStore}
                cloudEmail={cloudUser?.email ?? null}
                cloudBusy={cloudBusy}
                cloudProjectId={FIREBASE_PROJECT_ID}
                cloudDatabaseId={FIRESTORE_DATABASE_ID}
                cloudFeedback={cloudFeedback}
                onCloudSignIn={handleCloudSignIn}
                onCloudSignOut={handleCloudSignOut}
                onCloudPush={handleCloudPush}
                onCloudPull={handleCloudPull}
                onCloudResetPin={handleCloudResetPin}
                onCloudWipe={handleCloudWipeStores}
                onCloudReleaseAuth={handleCloudReleaseAuth}
                onCloudFullReset={handleCloudFullReset}
                onClearLocalStores={handleDeleteAllStores}
              />
            )}

            {activeTab === 'code' && (
              <CodeExplorer
                selectedPath={selectedCodePath}
                onSelectPath={setSelectedCodePath}
                onDownloadZip={handleDownloadZip}
              />
            )}

            {activeTab === 'schema' && (
              <SecuritySchemaView
                trialCap={trialConfig.trialCap}
                registeredTrialCount={freeTrialCount}
                onOpenRulesFile={() => openCodeFile('firestore.rules')}
              />
            )}

            {activeTab === 'admin' && (
              <AdminPanelView
                stores={stores}
                employees={employees}
                sales={sales}
                trialConfig={trialConfig}
                onUpdateStore={handleUpdateStore}
                onToggleEmployeeActive={handleToggleEmployeeActive}
                onDeleteEmployee={handleDeleteEmployee}
                onDeleteStore={handleDeleteStore}
                onDeleteAllStores={handleDeleteAllStores}
                onUpdateTrialCap={(nextCap) => {
                  setTrialConfig((prev) => ({
                    ...prev,
                    trialCap: nextCap,
                    updatedAt: new Date().toISOString(),
                  }));
                  notify(`Límite trialCap actualizado a ${nextCap} tiendas.`);
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
