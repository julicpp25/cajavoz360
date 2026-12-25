import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowLeft,
  Barcode,
  Calendar,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Mic,
  MicOff,
  Package,
  Pencil,
  QrCode,
  ScanLine,
  Search,
  Shield,
  ShieldAlert,
  Store,
  Trash2,
  Upload,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import {
  BUSINESS_RUBRICS,
  getRubricById,
  resolveStoreTheme,
  RUBRIC_COLOR_PALETTE,
} from '../data/businessRubrics';
import type {
  ActiveSession,
  CatalogItemDoc,
  EmployeeDoc,
  ExpenseCategory,
  ExpenseDoc,
  ExpensePaymentSource,
  LicenseStatus,
  SaleDoc,
  ShiftDoc,
  SimulatorScreen,
  StoreDoc,
  TrialConfigDoc,
} from '../types/pos';
import { formatPinHashPreview, isValidPinFormat } from '../utils/pinHash';
import {
  buildShiftWhatsappMessage,
  buildWhatsappUrl,
  formatSoles,
  inferExpenseCategory,
  parseVoiceMovement,
} from '../utils/voiceParser';
import {
  exportFilteredSalesCsv,
  exportFilteredSalesPdf,
  exportQrLabelsPdf,
  resizeImageToDataUrl,
} from '../utils/reportExport';
import {
  BarcodeSvg,
  generateInternalBodegaCode,
  isInternalQrCode,
  QrCodeSvg,
} from './BarcodeSvg';

interface PhoneSimulatorProps {
  screen: SimulatorScreen;
  onScreenChange: (screen: SimulatorScreen) => void;
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  expenses: ExpenseDoc[];
  catalog: CatalogItemDoc[];
  trialConfig: TrialConfigDoc;
  googleAccounts: { email: string; name: string }[];
  lastOwnerEmail: string;
  isOnline: boolean;
  pendingSyncCount: number;
  session: ActiveSession | null;
  activeStore: StoreDoc | null;
  onRegisterOwner: (payload: {
    email: string;
    storeName: string;
    category: string;
    subCategory?: string;
    rubricId?: string;
    accentColor?: string;
    whatsapp: string;
    pin: string;
  }) => Promise<{ ok: boolean; error?: string; store?: StoreDoc; welcomeEmailSent?: boolean }>;
  onLoginOwner: (payload: {
    email: string;
    pin: string;
  }) => Promise<{ ok: boolean; error?: string; store?: StoreDoc }>;
  onLoginEmployee: (payload: {
    storeCode: string;
    employeeName: string;
    pin: string;
  }) => Promise<{ ok: boolean; error?: string; store?: StoreDoc }>;
  onRecordSale: (payload: {
    rawVoiceText: string;
    itemName: string;
    amount: number;
    barcode?: string | null;
    note?: string;
  }) => void;
  onUpdateSale: (
    saleId: string,
    patch: { itemName: string; amount: number; note?: string }
  ) => void;
  onDeleteSale: (saleId: string) => void;
  onRecordExpense: (payload: {
    rawVoiceText?: string;
    description: string;
    amount: number;
    category: ExpenseCategory;
    paymentSource: ExpensePaymentSource;
    note?: string;
  }) => void;
  onDeleteExpense: (expenseId: string) => void;
  onCloseShift: (sentWhatsapp: boolean, closedWithoutWhatsapp?: boolean) => void;
  onVerifyOwnerPin: (storeId: string, pin: string) => Promise<boolean>;
  onSendPinReset: (email: string) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onLockCashier: () => void;
  onAssignBarcode: (payload: {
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
  }) => void;
  onDeleteCatalogItem: (itemId: string) => void;
  onSetStock: (itemId: string, nextStock: number) => void;
  onUpdateStore: (
    storeId: string,
    patch: Partial<
      Pick<
        StoreDoc,
        'name' | 'whatsapp' | 'category' | 'subCategory' | 'rubricId' | 'accentColor'
      >
    >
  ) => void;
  onAddEmployee: (
    storeId: string,
    name: string,
    pin: string,
    role?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateEmployee: (
    employeeId: string,
    patch: { name: string; role?: string; pin?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  onToggleEmployeeActive: (employeeId: string, active: boolean) => void;
  onDeleteEmployee: (employeeId: string) => void;
  onUpdateLicense: (storeId: string, status: LicenseStatus) => void;
  onDeleteStore: (storeId: string) => void;
  onExportBackup: (storeId: string) => void;
  onRestoreBackup: (rawJson: string) => { ok: boolean; error?: string };
  onExportCsv: (storeId: string) => void;
  onLogout: () => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function normalizeKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function toDateInputValue(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function PhoneSimulator({
  screen,
  onScreenChange,
  stores,
  employees,
  shifts,
  sales,
  expenses,
  catalog,
  trialConfig,
  googleAccounts,
  lastOwnerEmail,
  isOnline,
  pendingSyncCount,
  session,
  activeStore,
  onRegisterOwner,
  onLoginOwner,
  onLoginEmployee,
  onRecordSale,
  onUpdateSale,
  onDeleteSale,
  onRecordExpense,
  onDeleteExpense,
  onCloseShift,
  onVerifyOwnerPin,
  onSendPinReset,
  onLockCashier,
  onAssignBarcode,
  onDeleteCatalogItem,
  onSetStock,
  onUpdateStore,
  onAddEmployee,
  onUpdateEmployee,
  onToggleEmployeeActive,
  onDeleteEmployee,
  onUpdateLicense,
  onDeleteStore,
  onExportBackup,
  onRestoreBackup,
  onExportCsv,
  onLogout,
}: PhoneSimulatorProps) {
  const theme = useMemo(() => resolveStoreTheme(activeStore), [activeStore]);
  const { rubric } = theme;
  const isOwner = session?.role !== 'employee';
  const isEmployee = session?.role === 'employee';

  // Owner auth form state
  const [ownerMode, setOwnerMode] = useState<'register' | 'login'>('register');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedEmail, setSelectedEmail] = useState(
    lastOwnerEmail || googleAccounts[0]?.email || ''
  );
  const [customEmail, setCustomEmail] = useState('');
  const [storeName, setStoreName] = useState('');
  const [selectedRubricId, setSelectedRubricId] = useState(BUSINESS_RUBRICS[0].id);
  const [selectedSubCategory, setSelectedSubCategory] = useState(
    BUSINESS_RUBRICS[0].subCategories[0]
  );
  const [whatsapp, setWhatsapp] = useState('994551122');
  const [ownerPin, setOwnerPin] = useState('');
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [welcomeBanner, setWelcomeBanner] = useState<string | null>(null);
  const [pinResetOpen, setPinResetOpen] = useState(false);
  const [pinResetEmail, setPinResetEmail] = useState('');
  const [pinResetBusy, setPinResetBusy] = useState(false);
  const [pinResetFeedback, setPinResetFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const registerRubric = useMemo(() => getRubricById(selectedRubricId), [selectedRubricId]);

  useEffect(() => {
    if (!selectedEmail && lastOwnerEmail) {
      setSelectedEmail(lastOwnerEmail);
    }
  }, [lastOwnerEmail, selectedEmail]);

  // Employee auth form state
  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empPin, setEmpPin] = useState('');
  const [empError, setEmpError] = useState<string | null>(null);
  const [empBusy, setEmpBusy] = useState(false);

  // Shift / Voice sale & expense state
  const [movementMode, setMovementMode] = useState<'sale' | 'expense'>('sale');
  const [voiceInput, setVoiceInput] = useState('');
  const [pendingMovement, setPendingMovement] = useState<{
    type: 'sale' | 'expense';
    rawText: string;
    itemName: string;
    amountText: string;
    barcode?: string | null;
    note: string;
    category: ExpenseCategory;
    paymentSource: ExpensePaymentSource;
  } | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [closeSheetOpen, setCloseSheetOpen] = useState(false);
  const [ownerPinExitOpen, setOwnerPinExitOpen] = useState(false);
  const [exitPinDraft, setExitPinDraft] = useState('');
  const [exitPinError, setExitPinError] = useState<string | null>(null);
  const [quickPickOpen, setQuickPickOpen] = useState(false);
  const [quickPickQuery, setQuickPickQuery] = useState('');
  const [scannerOpen, setScannerOpen] = useState<'pos' | 'catalog' | null>(null);
  const [scannerCodeInput, setScannerCodeInput] = useState('');
  const [lastCreatedNote, setLastCreatedNote] = useState<string | null>(null);
  const [editingSale, setEditingSale] = useState<{
    id: string;
    itemName: string;
    amountText: string;
    note: string;
  } | null>(null);
  const [editingSaleError, setEditingSaleError] = useState<string | null>(null);
  const [confirmDeleteSale, setConfirmDeleteSale] = useState<SaleDoc | null>(null);

  // Products / progressive stock editor state
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [barcodeDraft, setBarcodeDraft] = useState('');
  const [structuredNameDraft, setStructuredNameDraft] = useState('');
  const [priceDraft, setPriceDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [trackStockDraft, setTrackStockDraft] = useState(true);
  const [stockDraft, setStockDraft] = useState('10');
  const [photoDraft, setPhotoDraft] = useState<string>('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [newProductOpen, setNewProductOpen] = useState(false);

  // History filters state (Owner only)
  const [historyRange, setHistoryRange] = useState<'today' | 'week' | 'month' | 'custom'>('week');
  const [historyView, setHistoryView] = useState<'sales' | 'cashiers' | 'shifts'>('sales');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | 'sales' | 'expenses'>('all');
  const [historyEmpFilter, setHistoryEmpFilter] = useState<string>('all');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return toDateInputValue(d);
  });
  const [customTo, setCustomTo] = useState(() => toDateInputValue(new Date()));

  // My Store employee + backup state
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpRole, setNewEmpRole] = useState('Cajero');
  const [newEmpPin, setNewEmpPin] = useState('');
  const [newEmpError, setNewEmpError] = useState<string | null>(null);
  const [editingEmp, setEditingEmp] = useState<EmployeeDoc | null>(null);
  const [editEmpName, setEditEmpName] = useState('');
  const [editEmpRole, setEditEmpRole] = useState('');
  const [editEmpPin, setEditEmpPin] = useState('');
  const [editEmpError, setEditEmpError] = useState<string | null>(null);
  const [deletingEmp, setDeletingEmp] = useState<EmployeeDoc | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null);
  const [showStoreCode, setShowStoreCode] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [stockEdits, setStockEdits] = useState<Record<string, string>>({});
  const [adminPlanFilter, setAdminPlanFilter] = useState<'all' | 'free_trial' | 'free'>('all');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setShowStoreCode(false);
    setCodeCopied(false);
  }, [activeStore?.id]);

  const isSuperAdmin =
    isOwner &&
    (activeStore?.ownerEmail.toLowerCase() === 'juliocporrasp1985@gmail.com' ||
      (session?.role === 'owner' &&
        session.userEmail.toLowerCase() === 'juliocporrasp1985@gmail.com'));

  const showBottomBar =
    screen === 'shift_pos' ||
    screen === 'catalog_cleanup' ||
    screen === 'history' ||
    screen === 'my_store' ||
    screen === 'super_admin';

  const storeSales = useMemo(() => {
    if (!activeStore) return [];
    return sales
      .filter((s) => s.storeId === activeStore.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [activeStore, sales]);

  const storeCatalog = useMemo(() => {
    if (!activeStore) return [];
    return catalog
      .filter((c) => c.storeId === activeStore.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [activeStore, catalog]);

  const storeShifts = useMemo(() => {
    if (!activeStore) return [];
    return shifts
      .filter((sh) => sh.storeId === activeStore.id)
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  }, [activeStore, shifts]);

  const activeShift = useMemo(() => {
    if (!session?.shiftId) return null;
    return shifts.find((sh) => sh.id === session.shiftId) ?? null;
  }, [session, shifts]);

  const shiftSales = useMemo(() => {
    if (!activeStore) return [];
    if (session?.shiftId) {
      return storeSales.filter((s) => s.shiftId === session.shiftId);
    }
    return storeSales;
  }, [activeStore, session, storeSales]);

  const activeEmployeeId = session?.role === 'employee' ? session.employeeId : null;

  const storeExpenses = useMemo(() => {
    if (!activeStore) return [];
    return expenses
      .filter((e) => {
        if (e.storeId !== activeStore.id) return false;
        if (isEmployee) {
          return e.employeeId === activeEmployeeId && e.category !== 'Personal';
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [activeEmployeeId, activeStore, expenses, isEmployee]);

  const shiftExpenses = useMemo(() => {
    if (!activeStore) return [];
    if (session?.shiftId) {
      return storeExpenses.filter((e) => e.shiftId === session.shiftId);
    }
    return storeExpenses;
  }, [activeStore, session?.shiftId, storeExpenses]);

  const shiftTotal = useMemo(
    () => shiftSales.reduce((acc, s) => acc + s.amount, 0),
    [shiftSales]
  );

  const shiftExpensesTotal = useMemo(
    () => shiftExpenses.reduce((acc, e) => acc + e.amount, 0),
    [shiftExpenses]
  );

  const shiftCashExpensesTotal = useMemo(
    () =>
      shiftExpenses
        .filter((e) => e.paymentSource === 'caja')
        .reduce((acc, e) => acc + e.amount, 0),
    [shiftExpenses]
  );

  const shiftNetCash = useMemo(
    () => Number((shiftTotal - shiftCashExpensesTotal).toFixed(2)),
    [shiftCashExpensesTotal, shiftTotal]
  );

  const shiftTimeline = useMemo(() => {
    const items: (
      | { kind: 'sale'; createdAt: string; sale: SaleDoc }
      | { kind: 'expense'; createdAt: string; expense: ExpenseDoc }
    )[] = [
      ...shiftSales.map((sale) => ({ kind: 'sale' as const, createdAt: sale.createdAt, sale })),
      ...shiftExpenses.map((expense) => ({
        kind: 'expense' as const,
        createdAt: expense.createdAt,
        expense,
      })),
    ];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [shiftExpenses, shiftSales]);

  // Voice items NOT yet ordered into Products
  const pendingFromVoice = useMemo(() => {
    if (!activeStore) return [];
    const savedKeys = new Set(storeCatalog.map((c) => c.normalizedKey));
    const grouped = new Map<
      string,
      { key: string; name: string; count: number; totalRevenue: number; avgPrice: number }
    >();
    for (const sale of storeSales) {
      const key = normalizeKey(sale.itemName);
      if (savedKeys.has(key)) continue;
      const prev = grouped.get(key);
      if (prev) {
        const nextCount = prev.count + 1;
        const nextRev = prev.totalRevenue + sale.amount;
        grouped.set(key, {
          ...prev,
          count: nextCount,
          totalRevenue: nextRev,
          avgPrice: nextRev / nextCount,
        });
      } else {
        grouped.set(key, {
          key,
          name: sale.itemName,
          count: 1,
          totalRevenue: sale.amount,
          avgPrice: sale.amount,
        });
      }
    }
    return Array.from(grouped.values()).sort((a, b) => b.count - a.count || b.totalRevenue - a.totalRevenue);
  }, [activeStore, storeCatalog, storeSales]);

  const quickPickItems = useMemo(() => {
    const q = quickPickQuery.trim().toLowerCase();
    if (!q) return storeCatalog;
    return storeCatalog.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.barcode.toLowerCase().includes(q) ||
        (c.note ?? '').toLowerCase().includes(q)
    );
  }, [quickPickQuery, storeCatalog]);

  // History filtered data (Owner only)
  const historyBounds = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    if (historyRange === 'today') {
      return {
        start: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime(),
        end: endOfToday.getTime(),
        label: 'Hoy',
      };
    }
    if (historyRange === 'week') {
      const s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
      return { start: s.getTime(), end: endOfToday.getTime(), label: 'Últimos 7 días' };
    }
    if (historyRange === 'month') {
      const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return { start: s.getTime(), end: endOfToday.getTime(), label: 'Este mes' };
    }
    const [fy, fm, fd] = customFrom.split('-').map(Number);
    const [ty, tm, td] = customTo.split('-').map(Number);
    const start = new Date(fy, (fm || 1) - 1, fd || 1, 0, 0, 0, 0).getTime();
    const end = new Date(ty, (tm || 1) - 1, td || 1, 23, 59, 59, 999).getTime();
    return { start, end, label: `${customFrom} al ${customTo}` };
  }, [customFrom, customTo, historyRange]);

  const historyDateSales = useMemo(() => {
    return storeSales.filter((s) => {
      const ts = new Date(s.createdAt).getTime();
      return ts >= historyBounds.start && ts <= historyBounds.end;
    });
  }, [historyBounds, storeSales]);

  const historyDateExpenses = useMemo(() => {
    return storeExpenses.filter((e) => {
      const ts = new Date(e.createdAt).getTime();
      return ts >= historyBounds.start && ts <= historyBounds.end;
    });
  }, [historyBounds, storeExpenses]);

  const filteredHistorySales = useMemo(() => {
    if (historyEmpFilter === 'all') return historyDateSales;
    return historyDateSales.filter((s) => s.employeeName === historyEmpFilter);
  }, [historyDateSales, historyEmpFilter]);

  const filteredHistoryExpenses = useMemo(() => {
    if (historyEmpFilter === 'all') return historyDateExpenses;
    return historyDateExpenses.filter((e) => e.employeeName === historyEmpFilter);
  }, [historyDateExpenses, historyEmpFilter]);

  const filteredHistoryShifts = useMemo(() => {
    return storeShifts.filter((sh) => {
      const ts = new Date(sh.openedAt).getTime();
      if (ts < historyBounds.start || ts > historyBounds.end) return false;
      if (historyEmpFilter !== 'all' && sh.employeeName !== historyEmpFilter) return false;
      return true;
    });
  }, [historyBounds, historyEmpFilter, storeShifts]);

  const historyTotal = useMemo(
    () => filteredHistorySales.reduce((acc, s) => acc + s.amount, 0),
    [filteredHistorySales]
  );

  const historyExpensesTotal = useMemo(
    () => filteredHistoryExpenses.reduce((acc, e) => acc + e.amount, 0),
    [filteredHistoryExpenses]
  );

  const historyNetBalance = useMemo(
    () => Number((historyTotal - historyExpensesTotal).toFixed(2)),
    [historyExpensesTotal, historyTotal]
  );

  const historyMovements = useMemo(() => {
    const saleItems =
      historyTypeFilter === 'expenses'
        ? []
        : filteredHistorySales.map((sale) => ({
            kind: 'sale' as const,
            id: sale.id,
            createdAt: sale.createdAt,
            sale,
          }));
    const expItems =
      historyTypeFilter === 'sales'
        ? []
        : filteredHistoryExpenses.map((expense) => ({
            kind: 'expense' as const,
            id: expense.id,
            createdAt: expense.createdAt,
            expense,
          }));
    return [...saleItems, ...expItems].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [filteredHistoryExpenses, filteredHistorySales, historyTypeFilter]);

  const cashierSummary = useMemo(() => {
    const grandTotal = historyDateSales.reduce((acc, s) => acc + s.amount, 0);
    const map = new Map<string, { saleCount: number; totalAmount: number }>();
    for (const s of historyDateSales) {
      const key = s.employeeName || 'Dueño';
      const prev = map.get(key) ?? { saleCount: 0, totalAmount: 0 };
      map.set(key, {
        saleCount: prev.saleCount + 1,
        totalAmount: Number((prev.totalAmount + s.amount).toFixed(2)),
      });
    }
    return Array.from(map.entries())
      .map(([employeeName, stats]) => ({
        employeeName,
        saleCount: stats.saleCount,
        totalAmount: stats.totalAmount,
        sharePct: grandTotal > 0 ? (stats.totalAmount / grandTotal) * 100 : 0,
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount);
  }, [historyDateSales]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return storeCatalog;
    return storeCatalog.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.barcode.toLowerCase().includes(q) ||
        (c.note ?? '').toLowerCase().includes(q)
    );
  }, [catalogSearch, storeCatalog]);

  const staffShortLabel = rubric.labelStaff.split(' / ')[0];

  const historyEmployeesList = useMemo(() => {
    const names = new Set<string>();
    storeSales.forEach((s) => names.add(s.employeeName));
    storeShifts.forEach((sh) => names.add(sh.employeeName));
    return Array.from(names);
  }, [storeSales, storeShifts]);

  const freeTrialUsed = stores.filter((s) => s.licensePlan === 'free_trial').length;

  async function handleOwnerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setOwnerError(null);
    if (!selectedEmail.trim()) {
      setOwnerError('Ingresa tu correo electrónico.');
      return;
    }
    if (!isValidPinFormat(ownerPin)) {
      setOwnerError('El PIN debe contener entre 4 y 6 dígitos.');
      return;
    }
    setOwnerBusy(true);
    try {
      if (ownerMode === 'register') {
        if (storeName.trim().length < 2) {
          setOwnerError('Ingresa el nombre de tu negocio.');
          return;
        }
        const res = await onRegisterOwner({
          email: selectedEmail.trim(),
          storeName: storeName.trim(),
          category: registerRubric.category,
          subCategory: selectedSubCategory,
          rubricId: registerRubric.id,
          accentColor: registerRubric.accentHex,
          whatsapp: whatsapp.trim(),
          pin: ownerPin.trim(),
        });
        if (!res.ok) {
          setOwnerError(res.error ?? 'No se pudo registrar el negocio.');
        } else if (res.store) {
          setLastCreatedNote(
            `Negocio ${res.store.code} creado (${formatPinHashPreview(res.store.pinHash)})`
          );
          setWelcomeBanner(
            res.welcomeEmailSent
              ? `Correo de bienvenida enviado a ${selectedEmail.trim()}.`
              : 'Negocio listo con acceso offline mediante PIN.'
          );
          setOwnerPin('');
          setStoreName('');
        }
      } else {
        const res = await onLoginOwner({
          email: selectedEmail.trim(),
          pin: ownerPin.trim(),
        });
        if (!res.ok) {
          setOwnerError(res.error ?? 'Credenciales incorrectas.');
        } else {
          setOwnerPin('');
          setWelcomeBanner(null);
        }
      }
    } finally {
      setOwnerBusy(false);
    }
  }

  async function handleEmployeeSubmit(e: React.FormEvent) {
    e.preventDefault();
    setEmpError(null);
    setEmpBusy(true);
    try {
      const res = await onLoginEmployee({
        storeCode: empCode.trim().toUpperCase(),
        employeeName: empName.trim(),
        pin: empPin.trim(),
      });
      if (!res.ok) {
        setEmpError(res.error ?? 'No se pudo iniciar el turno.');
      } else {
        setLastCreatedNote(null);
      }
    } finally {
      setEmpBusy(false);
    }
  }

  function loadForConfirmation(textToParse: string, forcedMode?: 'sale' | 'expense') {
    const clean = textToParse.trim();
    if (!clean) return;
    const parsed = parseVoiceMovement(clean);
    const resolvedType =
      forcedMode ?? (movementMode === 'expense' ? 'expense' : parsed?.type ?? 'sale');
    const resolvedCategory =
      parsed?.expenseCategory ?? inferExpenseCategory(clean);
    const safeCategory: ExpenseCategory =
      isEmployee && resolvedCategory === 'Personal' ? 'Otros' : resolvedCategory;

    setMovementMode(resolvedType);
    setPendingMovement({
      type: resolvedType,
      rawText: clean,
      itemName: parsed ? parsed.itemName : clean,
      amountText: parsed ? parsed.amount.toFixed(2).replace(/\.00$/, '') : '',
      barcode: null,
      note: '',
      category: safeCategory,
      paymentSource: parsed?.paymentSource ?? 'caja',
    });
    setVoiceInput('');
    if (!parsed) {
      setVoiceError(
        resolvedType === 'expense'
          ? 'Ingresa cuánto salió en S/ y pulsa Guardar egreso.'
          : 'No detecté el monto exacto. Ingresa el precio abajo y pulsa Guardar venta.'
      );
    } else {
      setVoiceError(null);
    }
    setLastCreatedNote('Verifica los datos antes de guardar.');
  }

  function openManualMovement(mode: 'sale' | 'expense') {
    const draft = voiceInput.trim();
    if (draft) {
      loadForConfirmation(draft, mode);
      return;
    }
    setMovementMode(mode);
    setPendingMovement({
      type: mode,
      rawText: '',
      itemName: '',
      amountText: '',
      barcode: null,
      note: '',
      category: mode === 'expense' ? 'Mercadería' : 'Otros',
      paymentSource: 'caja',
    });
    setVoiceError(null);
    setLastCreatedNote(
      mode === 'expense'
        ? 'Completa concepto y monto para guardar tu egreso.'
        : 'Completa el detalle y monto para guardar tu venta.'
    );
  }

  function loadSavedProductIntoReview(item: CatalogItemDoc) {
    setMovementMode('sale');
    setPendingMovement({
      type: 'sale',
      rawText: `${rubric.labelCatalogSingular}: ${item.name}`,
      itemName: item.name,
      amountText: item.referencePrice.toFixed(2).replace(/\.00$/, ''),
      barcode: item.barcode || null,
      note: item.note ?? '',
      category: 'Otros',
      paymentSource: 'caja',
    });
    setQuickPickOpen(false);
    setQuickPickQuery('');
    setScannerOpen(null);
    setScannerCodeInput('');
    setVoiceError(null);
    setLastCreatedNote('Cargado desde tus guardados. Confirma para guardar.');
  }

  function handleSimulatedBarcodeScan(rawCode: string) {
    const code = rawCode.trim();
    if (!code) return;
    if (scannerOpen === 'catalog') {
      setBarcodeDraft(code);
      setScannerOpen(null);
      setScannerCodeInput('');
      setLastCreatedNote(`Código capturado: ${code}`);
      return;
    }
    const found = storeCatalog.find(
      (c) => c.barcode.trim().toLowerCase() === code.toLowerCase()
    );
    if (found) {
      loadSavedProductIntoReview(found);
    } else {
      setMovementMode('sale');
      setPendingMovement({
        type: 'sale',
        rawText: `Escaneo: ${code}`,
        itemName: '',
        amountText: '',
        barcode: code,
        note: '',
        category: 'Otros',
        paymentSource: 'caja',
      });
      setScannerOpen(null);
      setScannerCodeInput('');
      setVoiceError('Código nuevo no encontrado en catálogo. Completa nombre y precio.');
    }
  }

  function confirmPendingMovement() {
    if (!pendingMovement) return;
    const itemName = pendingMovement.itemName.trim();
    const amount = Number(pendingMovement.amountText.trim().replace(',', '.'));
    if (!itemName) {
      setVoiceError(
        pendingMovement.type === 'expense'
          ? 'Ingresa el concepto del egreso (ej. Compra de gaseosas).'
          : `Ingresa el nombre de ${rubric.labelCatalogSingular.toLowerCase()}.`
      );
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setVoiceError('Ingresa un monto válido mayor a 0.');
      return;
    }
    if (pendingMovement.type === 'expense') {
      onRecordExpense({
        rawVoiceText: pendingMovement.rawText || `${itemName}, ${amount} soles`,
        description: itemName,
        amount,
        category: pendingMovement.category,
        paymentSource: pendingMovement.paymentSource,
        note: pendingMovement.note,
      });
      setLastCreatedNote(`Egreso guardado: ${itemName} · -${formatSoles(amount)}`);
    } else {
      onRecordSale({
        rawVoiceText: pendingMovement.rawText || `${itemName}, ${amount} soles`,
        itemName,
        amount,
        barcode: pendingMovement.barcode,
        note: pendingMovement.note,
      });
      setLastCreatedNote(`Guardado: ${itemName} · ${formatSoles(amount)}`);
    }
    setPendingMovement(null);
    setVoiceError(null);
  }

  function toggleSpeechCapture() {
    if (isListening) {
      setIsListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'Tu navegador no permite dictado directo; escribe la frase o elige de tus guardados.'
      );
      return;
    }
    try {
      const recognition = new Ctor();
      recognition.lang = 'es-PE';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setIsListening(true);
      setVoiceError(null);

      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript ?? '';
        if (transcript) {
          loadForConfirmation(transcript);
        }
      };
      recognition.onerror = () => {
        setVoiceError('No se captó audio. Puedes escribir o elegir de tus guardados.');
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceError('Error al abrir el micrófono.');
    }
  }

  function openProductEditor(item: {
    key: string;
    name: string;
    barcode?: string;
    price: number;
    note?: string;
    trackStock?: boolean;
    stock?: number;
    photoUrl?: string;
  }) {
    setNewProductOpen(false);
    setEditingItemKey(item.key);
    setStructuredNameDraft(item.name);
    setPriceDraft(item.price.toFixed(2).replace(/\.00$/, ''));
    setNoteDraft(item.note ?? '');
    setTrackStockDraft(item.trackStock ?? rubric.defaultTrackStock);
    setStockDraft(String(item.stock ?? 5));
    setPhotoDraft(item.photoUrl ?? '');
    if (item.barcode) {
      setBarcodeDraft(item.barcode);
    } else {
      const hash = Math.abs(
        Array.from(item.key).reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
      )
        .toString()
        .padStart(6, '0')
        .slice(0, 6);
      setBarcodeDraft(`7750${hash}9`);
    }
  }

  async function handlePhotoSelected(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256, 0.72);
      setPhotoDraft(dataUrl);
    } catch {
      // Ignore invalid image files
    }
  }

  async function handleConfirmOwnerPinExit() {
    if (!activeStore) return;
    setExitPinError(null);
    const valid = await onVerifyOwnerPin(activeStore.id, exitPinDraft.trim());
    if (!valid) {
      setExitPinError('PIN del dueño incorrecto (demo: 1234).');
      return;
    }
    onCloseShift(false, true);
    setOwnerPinExitOpen(false);
    setCloseSheetOpen(false);
    setExitPinDraft('');
    onLogout();
  }

  const whatsappCloseText = useMemo(() => {
    if (!activeStore) return '';
    return buildShiftWhatsappMessage({
      storeName: activeStore.name,
      storeCode: activeStore.code,
      employeeName: session?.displayName ?? 'Dueño',
      openedAt: activeShift?.openedAt ?? new Date().toISOString(),
      closedAt: new Date().toISOString(),
      totalSales: shiftTotal,
      saleCount: shiftSales.length,
      totalExpenses: shiftExpensesTotal,
      cashExpenses: shiftCashExpensesTotal,
      expenseCount: shiftExpenses.length,
      topLines: [
        ...shiftSales.slice(0, 4).map((s) => `+ ${s.itemName}: ${formatSoles(s.amount)}`),
        ...shiftExpenses.slice(0, 3).map((e) => `- Egreso ${e.description}: -${formatSoles(e.amount)}`),
      ],
    });
  }, [
    activeShift,
    activeStore,
    session,
    shiftCashExpensesTotal,
    shiftExpenses,
    shiftExpensesTotal,
    shiftSales,
    shiftTotal,
  ]);

  const historyWhatsappText = useMemo(() => {
    if (!activeStore) return '';
    const avg = filteredHistorySales.length
      ? historyTotal / filteredHistorySales.length
      : 0;
    return [
      `*Reporte ${activeStore.name}* (${activeStore.code})`,
      `Periodo: ${historyBounds.label}`,
      `Ingresos (${filteredHistorySales.length}): ${formatSoles(historyTotal)} (prom. ${formatSoles(avg)})`,
      `Egresos (${filteredHistoryExpenses.length}): -${formatSoles(historyExpensesTotal)}`,
      `Balance neto: ${formatSoles(historyNetBalance)}`,
      historyEmpFilter !== 'all' ? `${rubric.labelStaff}: ${historyEmpFilter}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [
    activeStore,
    filteredHistoryExpenses.length,
    filteredHistorySales.length,
    historyBounds.label,
    historyEmpFilter,
    historyExpensesTotal,
    historyNetBalance,
    historyTotal,
    rubric.labelStaff,
  ]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.active),
    [employees]
  );

  // Neutral platform accent for Super Admin, dynamic accent for store screens
  const accent = screen === 'super_admin' ? '#0F172A' : theme.accent;
  const soft = screen === 'super_admin' ? '#F1F5F9' : theme.soft;

  return (
    <div className="flex flex-col items-center">
      {/* Compact quick-screen jump strip */}
      <div className="w-full max-w-[390px] mb-3 flex items-center gap-1 overflow-x-auto pb-1">
        {(
          [
            { id: 'role_selector', label: 'Inicio' },
            { id: 'owner_auth', label: 'Dueño' },
            { id: 'employee_auth', label: rubric.labelStaff },
            { id: 'shift_pos', label: 'Caja' },
            { id: 'catalog_cleanup', label: rubric.labelCatalog },
            { id: 'history', label: 'Historial' },
            { id: 'my_store', label: 'Mi tienda' },
            { id: 'super_admin', label: 'Admin' },
            { id: 'license_blocked', label: 'Bloqueo' },
          ] as { id: SimulatorScreen; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => onScreenChange(tab.id)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              screen === tab.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Realistic Android Phone Frame */}
      <div className="w-full max-w-[390px] bg-slate-900 rounded-[40px] p-2.5 shadow-xl shadow-slate-900/15 border border-slate-800">
        <div className="bg-white rounded-[31px] overflow-hidden flex flex-col h-[710px] relative">
          {/* Android Status Bar */}
          <div className="h-7 px-5 flex items-center justify-between bg-white text-[11px] font-medium text-slate-500 shrink-0 select-none">
            <span className="tabular-nums">14:32</span>
            <div className="w-16 h-4 bg-slate-900 rounded-full" aria-hidden="true" />
            <span>{isOnline ? '5G · 92%' : 'Sin red'}</span>
          </div>

          {/* Quiet offline banner — ONLY shown when offline */}
          {!isOnline && (
            <div className="px-4 py-1.5 bg-amber-50 border-b border-amber-200/70 text-[11px] text-amber-900 flex items-center gap-1.5 shrink-0">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Sin conexión · tus ventas se guardan en el teléfono.</span>
            </div>
          )}

          {/* Screen Body */}
          <div className="flex-1 overflow-y-auto slim-scroll flex flex-col bg-[#F8FAFC]">
            {/* 1. ROLE SELECTOR (2 caminos claros y vibrantes) */}
            {screen === 'role_selector' && (
              <div className="flex-1 flex flex-col justify-between p-5 bg-[#F3F6FB]">
                <div className="rounded-3xl p-5 text-white bg-gradient-to-br from-[#0E7C5B] via-[#0B6B65] to-[#3B5BFF] shadow-lg shadow-emerald-950/10">
                  <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center mb-4">
                    <Store className="w-5 h-5 text-white" />
                  </div>
                  <h2 className="text-2xl font-bold tracking-tight">
                    VozCaja POS
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-white/90">
                    Registra ventas hablando en segundos, controla tu equipo con PIN y envía el
                    cierre diario por WhatsApp.
                  </p>
                  <div className="mt-4 pt-3 border-t border-white/20 text-[11px] text-white/85 flex items-center justify-between">
                    <span>Funciona sin señal</span>
                    <span className="font-mono tabular-nums">
                      {freeTrialUsed}/{trialConfig.trialCap} cupos prueba
                    </span>
                  </div>
                </div>

                <div className="space-y-3 pb-2">
                  <button
                    onClick={() => {
                      setOwnerMode('register');
                      onScreenChange('owner_auth');
                    }}
                    className="w-full min-h-[62px] px-4 py-3.5 rounded-2xl bg-[#0E7C5B] hover:bg-[#0B6549] text-white flex items-center justify-between transition-colors text-left shadow-md shadow-emerald-900/15"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                        <Store className="w-4 h-4 text-white" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold">Soy dueño / Mi tienda</div>
                        <div className="text-[11px] text-emerald-100 mt-0.5">
                          Elige tu rubro, correo y PIN
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>

                  <button
                    onClick={() => onScreenChange('employee_auth')}
                    className="w-full min-h-[62px] px-4 py-3.5 rounded-2xl bg-white hover:bg-[#EEF2FF] text-slate-900 border border-[#CBD5E1] flex items-center justify-between transition-colors text-left shadow-sm"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#3B5BFF] flex items-center justify-center shrink-0">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold">Soy colaborador / Turno</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Código de tienda + nombre + PIN
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 shrink-0 text-[#3B5BFF]" />
                  </button>
                </div>
              </div>
            )}

            {/* 2. OWNER AUTH & MULTISTORE RUBRIC REGISTRATION */}
            {screen === 'owner_auth' && (
              <div className="flex-1 flex flex-col p-5 bg-white">
                <button
                  onClick={() => onScreenChange('role_selector')}
                  className="self-start flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 py-1 mb-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Volver
                </button>

                <h2 className="text-xl font-bold text-slate-900">Acceso de dueño</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Personaliza etiquetas y color según tu negocio.
                </p>

                {/* Segmented tabs */}
                <div className="mt-3 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    onClick={() => {
                      setOwnerMode('register');
                      setOwnerError(null);
                    }}
                    className={`py-2 text-xs font-medium rounded-lg transition-colors ${
                      ownerMode === 'register'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Registrar negocio
                  </button>
                  <button
                    onClick={() => {
                      setOwnerMode('login');
                      setOwnerError(null);
                    }}
                    className={`py-2 text-xs font-medium rounded-lg transition-colors ${
                      ownerMode === 'login'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Ya tengo cuenta
                  </button>
                </div>

                <form onSubmit={handleOwnerSubmit} className="mt-3.5 space-y-2.5 flex-1 flex flex-col">
                  {/* Direct editable Email field (remembers last email) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-medium text-slate-600">
                        Tu correo
                      </label>
                      <button
                        type="button"
                        onClick={() => setPickerOpen(true)}
                        className="text-[11px] font-medium hover:underline"
                        style={{ color: registerRubric.accentHex }}
                      >
                        Elegir sugerido
                      </button>
                    </div>
                    <input
                      type="email"
                      value={selectedEmail}
                      onChange={(e) => setSelectedEmail(e.target.value)}
                      placeholder="tunegocio@gmail.com"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  {ownerMode === 'register' && (
                    <>
                      {/* Category + Sub-business */}
                      <div className="grid grid-cols-1 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Categoría del negocio
                          </label>
                          <select
                            value={selectedRubricId}
                            onChange={(e) => {
                              const next = getRubricById(e.target.value);
                              setSelectedRubricId(next.id);
                              setSelectedSubCategory(next.subCategories[0]);
                            }}
                            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none"
                          >
                            {BUSINESS_RUBRICS.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.category}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Sub-rubro
                          </label>
                          <select
                            value={selectedSubCategory}
                            onChange={(e) => setSelectedSubCategory(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none"
                          >
                            {registerRubric.subCategories.map((sub) => (
                              <option key={sub} value={sub}>
                                {sub}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Live preview of adaptive labels & rubric color */}
                      <div
                        className="rounded-xl px-3 py-2 text-[11px] flex items-center justify-between gap-2"
                        style={{ backgroundColor: registerRubric.softHex }}
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900">
                            {registerRubric.labelCatalog}
                          </span>
                          <span className="text-slate-600">
                            {' '}· {registerRubric.labelStaff} · {registerRubric.labelNote}
                          </span>
                        </div>
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-white shadow-sm"
                          style={{ backgroundColor: registerRubric.accentHex }}
                          aria-hidden="true"
                        />
                      </div>

                      <div className="grid grid-cols-[1.2fr_0.9fr] gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Nombre del negocio
                          </label>
                          <input
                            type="text"
                            value={storeName}
                            onChange={(e) => setStoreName(e.target.value)}
                            placeholder="Ej. Mi tienda"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            WhatsApp
                          </label>
                          <input
                            type="tel"
                            value={whatsapp}
                            onChange={(e) => setWhatsapp(e.target.value)}
                            placeholder="994112233"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none tabular-nums"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        PIN de negocio (4 a 6 dígitos)
                      </label>
                      {ownerMode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPinResetEmail(selectedEmail.trim());
                            setPinResetFeedback(null);
                            setPinResetOpen(true);
                          }}
                          className="text-[11px] font-semibold hover:underline flex items-center gap-1"
                          style={{ color: registerRubric.accentHex }}
                        >
                          <KeyRound className="w-3 h-3" />
                          ¿Olvidaste tu PIN?
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={ownerPin}
                      onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ''))}
                      placeholder={ownerMode === 'login' ? 'Tu PIN de 4-6 dígitos' : 'Ej. 4580'}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 font-mono tracking-widest focus:outline-none"
                    />
                  </div>

                  {ownerMode === 'login' && (
                    <div className="text-[10.5px] text-slate-500 bg-slate-50 border border-slate-200/70 rounded-lg px-2.5 py-1.5">
                      También puedes ingresar <strong>sin internet</strong> usando el PIN guardado en este teléfono.
                    </div>
                  )}

                  {welcomeBanner && (
                    <div className="text-[11px] text-[#0B6549] bg-[#ECF7F3] border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>{welcomeBanner}</span>
                    </div>
                  )}

                  {ownerError && (
                    <p className="text-xs text-[#B91C1C] bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                      {ownerError}
                    </p>
                  )}

                  <div className="mt-auto pt-2">
                    <button
                      type="submit"
                      disabled={ownerBusy}
                      className="w-full min-h-[46px] rounded-xl disabled:opacity-60 text-white text-sm font-semibold transition-opacity hover:opacity-95"
                      style={{
                        backgroundColor:
                          ownerMode === 'register' ? registerRubric.accentHex : '#0E7C5B',
                      }}
                    >
                      {ownerBusy
                        ? 'Creando negocio...'
                        : ownerMode === 'register'
                        ? 'Crear negocio y código único'
                        : 'Entrar a mi tienda'}
                    </button>
                  </div>
                </form>

                {/* PIN Recovery Sheet ("¿Olvidaste tu PIN?") */}
                {pinResetOpen && (
                  <div className="absolute inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-30">
                    <div className="w-full bg-white rounded-2xl p-4 space-y-3 shadow-2xl">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <KeyRound className="w-4 h-4 text-[#0E7C5B]" />
                          Recuperar PIN por correo
                        </h3>
                        <button
                          type="button"
                          onClick={() => setPinResetOpen(false)}
                          className="p-1 text-slate-500"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        Te enviaremos un enlace oficial de recuperación a tu correo. En ese enlace define un nuevo <strong>PIN de exactamente 6 dígitos</strong> para que la app lo sincronice automáticamente al entrar.
                      </p>
                      <input
                        type="email"
                        value={pinResetEmail}
                        onChange={(e) => setPinResetEmail(e.target.value)}
                        placeholder="tunegocio@gmail.com"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none"
                      />
                      {pinResetFeedback && (
                        <div
                          className={`rounded-lg px-2.5 py-2 text-[11px] ${
                            pinResetFeedback.type === 'ok'
                              ? 'bg-[#ECF7F3] text-[#0B6549]'
                              : 'bg-red-50 text-[#B91C1C]'
                          }`}
                        >
                          {pinResetFeedback.text}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={pinResetBusy}
                          onClick={async () => {
                            setPinResetBusy(true);
                            setPinResetFeedback(null);
                            try {
                              const res = await onSendPinReset(pinResetEmail);
                              if (res.ok) {
                                setPinResetFeedback({
                                  type: 'ok',
                                  text: res.message ?? 'Enlace enviado a tu correo.',
                                });
                              } else {
                                setPinResetFeedback({
                                  type: 'error',
                                  text: res.error ?? 'No se pudo enviar el correo.',
                                });
                              }
                            } finally {
                              setPinResetBusy(false);
                            }
                          }}
                          className="flex-1 py-2 rounded-xl bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          {pinResetBusy ? 'Enviando...' : 'Enviar enlace'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPinResetOpen(false)}
                          className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs"
                        >
                          Cerrar
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Simulated Google account quick-pick sheet */}
                {pickerOpen && (
                  <div className="absolute inset-0 bg-slate-900/45 flex items-end z-20">
                    <div className="w-full bg-white rounded-t-3xl p-5 space-y-3 shadow-2xl">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">
                          Correos recientes
                        </h3>
                        <button
                          type="button"
                          onClick={() => setPickerOpen(false)}
                          className="p-1.5 text-slate-500"
                          aria-label="Cerrar selector"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        En Android se abre el selector nativo de cuentas Google del celular
                        (funciona incluso sin internet ni Firebase configurado).
                      </p>
                      <div className="divide-y divide-slate-100">
                        {googleAccounts.map((acc) => (
                          <button
                            key={acc.email}
                            type="button"
                            onClick={() => {
                              setSelectedEmail(acc.email);
                              setPickerOpen(false);
                            }}
                            className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 rounded-lg px-2"
                          >
                            <div>
                              <div className="text-xs font-semibold text-slate-900">{acc.name}</div>
                              <div className="text-[11px] text-slate-500">{acc.email}</div>
                            </div>
                            {selectedEmail === acc.email && (
                              <Check className="w-4 h-4" style={{ color: registerRubric.accentHex }} />
                            )}
                          </button>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex gap-2">
                        <input
                          type="email"
                          value={customEmail}
                          onChange={(e) => setCustomEmail(e.target.value)}
                          placeholder="Otro correo..."
                          className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (customEmail.includes('@')) {
                              setSelectedEmail(customEmail.trim());
                              setCustomEmail('');
                              setPickerOpen(false);
                            }
                          }}
                          className="px-3 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg"
                        >
                          Usar
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. EMPLOYEE AUTH */}
            {screen === 'employee_auth' && (
              <div className="flex-1 flex flex-col p-5 bg-[#F3F6FB]">
                <button
                  onClick={() => onScreenChange('role_selector')}
                  className="self-start flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 py-1 mb-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Volver
                </button>

                <div className="rounded-2xl p-4 text-white bg-gradient-to-r from-[#3B5BFF] to-[#0E7C5B] shadow-md">
                  <h2 className="text-lg font-bold">Ingreso de colaborador</h2>
                  <p className="text-[11px] text-white/85 mt-0.5">
                    Usa el código de tienda, tu nombre y tu PIN. También entra sin señal si ya iniciaste antes aquí.
                  </p>
                </div>

                <form onSubmit={handleEmployeeSubmit} className="mt-4 bg-white border border-slate-200 rounded-2xl p-4 space-y-3 flex-1 flex flex-col shadow-sm">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Código de tienda
                    </label>
                    <input
                      type="text"
                      value={empCode}
                      onChange={(e) => setEmpCode(e.target.value.toUpperCase())}
                      placeholder="Ej. BDC-482K"
                      className="w-full px-3 py-2.5 text-sm font-mono uppercase rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Tu nombre
                    </label>
                    <input
                      type="text"
                      value={empName}
                      onChange={(e) => setEmpName(e.target.value)}
                      placeholder="Ej. Lucía"
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      PIN personal
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={empPin}
                      onChange={(e) => setEmpPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="4 a 6 dígitos"
                      className="w-full px-3 py-2.5 text-sm font-mono tracking-widest rounded-xl border border-slate-200"
                    />
                  </div>

                  {empError && (
                    <p className="text-xs text-[#B91C1C] bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                      {empError}
                    </p>
                  )}

                  {activeEmployees.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <div className="text-[11px] text-slate-500 mb-1.5">
                        Accesos rápidos:
                      </div>
                      <div className="space-y-1">
                        {activeEmployees.slice(0, 3).map((emp) => {
                          const st = stores.find((s) => s.id === emp.storeId);
                          if (!st) return null;
                          return (
                            <button
                              key={emp.id}
                              type="button"
                              onClick={() => {
                                setEmpCode(st.code);
                                setEmpName(emp.name);
                                setEmpPin('');
                                setEmpError(null);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-[11px] text-slate-700 flex items-center justify-between"
                            >
                              <span>
                                <span className="font-mono font-medium">{st.code}</span> · {emp.name}
                              </span>
                              <span className="text-[#0E7C5B] font-medium">Usar</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="mt-auto pt-3">
                    <button
                      type="submit"
                      disabled={empBusy}
                      className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <UserCheck className="w-4 h-4" />
                      {empBusy ? 'Validando PIN...' : 'Iniciar turno'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* 4. LICENSE BLOCKED SCREEN */}
            {screen === 'license_blocked' && (
              <div className="flex-1 flex flex-col justify-center p-6 bg-white">
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#B91C1C] flex items-center justify-center mb-4">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">Operación bloqueada</h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  La licencia de{' '}
                  <span className="font-semibold text-slate-900">
                    {activeStore?.name ?? 'tu negocio'}
                  </span>{' '}
                  está{' '}
                  <span className="font-semibold text-[#B91C1C]">
                    {activeStore?.licenseStatus === 'expired' ? 'expirada' : 'suspendida'}
                  </span>
                  . El registro de ventas queda pausado hasta reactivarla.
                </p>
                <a
                  href={buildWhatsappUrl(
                    trialConfig.supportWhatsapp,
                    `Hola, quiero reactivar la licencia de ${activeStore?.name ?? ''} (${activeStore?.code ?? ''})`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-5 w-full min-h-[46px] rounded-xl bg-[#0E7C5B] text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  Contactar soporte por WhatsApp
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  onClick={onLogout}
                  className="mt-2 w-full py-2.5 text-xs font-medium text-slate-600"
                >
                  Volver al inicio
                </button>
              </div>
            )}

            {/* 5. PHASE 1: CAJA (Voice Ingreso/Egreso + Camera Scan + Quick Picker + WA Close) */}
            {screen === 'shift_pos' && !activeStore && (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-[#F3F6FB] space-y-3">
                <div className="text-sm font-bold text-slate-900">No hay negocio activo</div>
                <p className="text-xs text-slate-600">
                  Registra un negocio nuevo o inicia sesión para comenzar a registrar ingresos y egresos.
                </p>
                <button
                  type="button"
                  onClick={() => onScreenChange('owner_auth')}
                  className="px-4 py-2.5 rounded-xl bg-[#0E7C5B] text-white text-xs font-semibold"
                >
                  Ir a Dueño (Registrar / Entrar)
                </button>
              </div>
            )}

            {screen === 'shift_pos' && activeStore && (
              <div className="flex-1 flex flex-col bg-[#F3F6FB] relative">
                {/* Colorful Balance Hero Banner */}
                <div
                  className="mx-3 mt-2.5 rounded-2xl p-3.5 text-white shadow-md"
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${accent}, #3B5BFF)`,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate flex items-center gap-1.5">
                        <span className="truncate">{activeStore.name}</span>
                        {pendingSyncCount > 0 && (
                          <span className="text-[9.5px] font-mono bg-amber-400/25 text-amber-100 px-1.5 py-0.5 rounded shrink-0">
                            {pendingSyncCount} pend.
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-white/85 flex items-center gap-1.5 truncate">
                        <span>{rubric.labelStaff}: {session?.displayName ?? 'Dueño'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {shiftSales.length} ing. / {shiftExpenses.length} egr.
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setScannerCodeInput('');
                          setScannerOpen('pos');
                        }}
                        aria-label="Escanear código"
                        className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25"
                        title="Escanear QR / Barras"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickPickOpen(true)}
                        className="px-2 py-1.5 text-[11px] font-semibold rounded-xl whitespace-nowrap flex items-center gap-1 bg-white/15 hover:bg-white/25 text-white border border-white/25"
                      >
                        <Package className="w-3.5 h-3.5" />
                        {rubric.labelCatalog}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-white/75">
                        Efectivo neto en caja
                      </div>
                      <div className="text-2xl font-bold font-mono tracking-tight tabular-nums">
                        {formatSoles(shiftNetCash)}
                      </div>
                    </div>
                    <div className="text-right text-[10.5px] text-white/90 tabular-nums space-y-0.5">
                      <div>Ingresos: +{formatSoles(shiftTotal)}</div>
                      {shiftExpensesTotal > 0 && (
                        <div className="text-amber-200">
                          Egresos caja: -{formatSoles(shiftCashExpensesTotal)}
                        </div>
                      )}
                      <div className="text-white/75 flex items-center justify-end gap-1">
                        <Clock className="w-3 h-3" />
                        {activeShift
                          ? new Date(activeShift.openedAt).toLocaleTimeString('es-PE', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Hoy'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Movement Toggle + Circular Mic Button + Verification Card */}
                <div className="px-4 pt-2.5 pb-2 space-y-2">
                  {/* Ingreso vs Egreso segmented bar */}
                  <div className="grid grid-cols-2 gap-1 p-1 bg-white border border-slate-200 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setMovementMode('sale');
                        setPendingMovement((prev) =>
                          prev ? { ...prev, type: 'sale' } : null
                        );
                      }}
                      className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors ${
                        movementMode === 'sale'
                          ? 'text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                      style={movementMode === 'sale' ? { backgroundColor: accent } : undefined}
                    >
                      + Venta (Ingreso)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMovementMode('expense');
                        setPendingMovement((prev) =>
                          prev
                            ? {
                                ...prev,
                                type: 'expense',
                                category:
                                  isEmployee && prev.category === 'Personal'
                                    ? 'Otros'
                                    : prev.category,
                              }
                            : null
                        );
                      }}
                      className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors flex items-center justify-center gap-1 ${
                        movementMode === 'expense'
                          ? 'bg-amber-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ArrowDownCircle className="w-3.5 h-3.5" />
                      - Egreso (Gasto)
                    </button>
                  </div>

                  {/* Large circular mic button with soft tonal halo */}
                  <div className="flex flex-col items-center gap-1">
                    <div
                      className="p-1.5 rounded-full transition-colors"
                      style={{
                        backgroundColor: isListening
                          ? '#FEE2E2'
                          : movementMode === 'expense'
                          ? '#FEF3C7'
                          : soft,
                      }}
                    >
                      <button
                        type="button"
                        onClick={toggleSpeechCapture}
                        aria-label={isListening ? 'Detener micrófono' : 'Dictar por voz'}
                        className="w-[62px] h-[62px] rounded-full flex items-center justify-center shadow-lg text-white transition-transform active:scale-95"
                        style={{
                          backgroundColor: isListening
                            ? '#B91C1C'
                            : movementMode === 'expense'
                            ? '#D97706'
                            : accent,
                        }}
                      >
                        {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                      </button>
                    </div>
                    <p
                      className="text-[10.5px] font-medium text-center truncate max-w-full px-2.5 py-0.5 rounded-lg"
                      style={
                        movementMode === 'expense'
                          ? { backgroundColor: '#FEF3C7', color: '#B45309' }
                          : { backgroundColor: soft, color: accent }
                      }
                    >
                      {isListening
                        ? 'Escuchando… habla claro'
                        : movementMode === 'expense'
                        ? 'Dicta egreso (ej. "Compra de gaseosas 200 soles")'
                        : `Toca para dictar (ej. "${rubric.voiceExamples[0]}")`}
                    </p>
                  </div>

                  {/* Verification card BEFORE saving */}
                  {pendingMovement ? (
                    <div
                      className="rounded-xl border p-2.5 space-y-2"
                      style={
                        pendingMovement.type === 'expense'
                          ? { backgroundColor: '#FFFBEB', borderColor: '#F59E0B66' }
                          : { backgroundColor: soft, borderColor: `${accent}40` }
                      }
                    >
                      <div
                        className="text-[11px] font-bold flex items-center justify-between"
                        style={{
                          color: pendingMovement.type === 'expense' ? '#B45309' : accent,
                        }}
                      >
                        <span>
                          {pendingMovement.type === 'expense'
                            ? 'Confirmar Egreso'
                            : 'Verifica antes de guardar'}
                        </span>
                        {pendingMovement.barcode && (
                          <span className="font-mono text-[10px] opacity-80">
                            {pendingMovement.barcode}
                          </span>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={pendingMovement.itemName}
                          onChange={(e) =>
                            setPendingMovement((prev) =>
                              prev ? { ...prev, itemName: e.target.value } : prev
                            )
                          }
                          placeholder={
                            pendingMovement.type === 'expense'
                              ? 'Concepto (ej. Compra gaseosas)'
                              : rubric.labelCatalogSingular
                          }
                          className="flex-[1.5] min-w-0 px-2.5 py-1.5 text-xs bg-white rounded-lg border border-slate-200 focus:outline-none"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={pendingMovement.amountText}
                          onChange={(e) =>
                            setPendingMovement((prev) =>
                              prev ? { ...prev, amountText: e.target.value } : prev
                            )
                          }
                          placeholder="S/"
                          className="w-20 px-2.5 py-1.5 text-xs font-mono bg-white rounded-lg border border-slate-200 focus:outline-none tabular-nums"
                        />
                      </div>

                      {pendingMovement.type === 'expense' && (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1">
                            {(
                              (isOwner
                                ? ['Mercadería', 'Personal', 'Servicios', 'Otros']
                                : ['Mercadería', 'Servicios', 'Otros']) as ExpenseCategory[]
                            ).map((cat) => (
                              <button
                                key={cat}
                                type="button"
                                onClick={() =>
                                  setPendingMovement((prev) =>
                                    prev ? { ...prev, category: cat } : prev
                                  )
                                }
                                className={`px-2 py-1 text-[10px] font-medium rounded-md border ${
                                  pendingMovement.category === cat
                                    ? 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-white text-slate-700 border-slate-200'
                                }`}
                              >
                                {cat}
                              </button>
                            ))}
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setPendingMovement((prev) =>
                                  prev ? { ...prev, paymentSource: 'caja' } : prev
                                )
                              }
                              className={`py-1 text-[10px] font-medium rounded-md border ${
                                pendingMovement.paymentSource === 'caja'
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              Sale de caja
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingMovement((prev) =>
                                  prev ? { ...prev, paymentSource: 'externo' } : prev
                                )
                              }
                              className={`py-1 text-[10px] font-medium rounded-md border ${
                                pendingMovement.paymentSource === 'externo'
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              Pago externo
                            </button>
                          </div>
                        </div>
                      )}

                      <input
                        type="text"
                        value={pendingMovement.note}
                        onChange={(e) =>
                          setPendingMovement((prev) =>
                            prev ? { ...prev, note: e.target.value } : prev
                          )
                        }
                        placeholder={
                          pendingMovement.type === 'expense'
                            ? 'Comprobante o nota (opcional)'
                            : `${rubric.labelNote} (opcional)`
                        }
                        className="w-full px-2.5 py-1.5 text-[11px] bg-white rounded-lg border border-slate-200 focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={confirmPendingMovement}
                          className="flex-1 py-2 text-xs font-semibold rounded-lg text-white flex items-center justify-center gap-1.5"
                          style={{
                            backgroundColor:
                              pendingMovement.type === 'expense' ? '#D97706' : accent,
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          {pendingMovement.type === 'expense' ? 'Guardar egreso' : 'Guardar venta'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingMovement(null);
                            setVoiceError(null);
                          }}
                          className="px-3 py-2 text-xs font-medium rounded-lg bg-white border border-slate-200 text-slate-700"
                        >
                          Descartar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={voiceInput}
                          onChange={(e) => setVoiceInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && voiceInput.trim()) {
                              e.preventDefault();
                              loadForConfirmation(voiceInput);
                            }
                          }}
                          placeholder={
                            movementMode === 'expense'
                              ? 'Ej. Compra mercadería 1000 soles'
                              : `Escribe o escanea ${rubric.labelCatalogSingular.toLowerCase()}`
                          }
                          className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => loadForConfirmation(voiceInput)}
                          disabled={!voiceInput.trim()}
                          className="px-2.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                        >
                          Revisar
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => openManualMovement(movementMode)}
                        className={`w-full py-1.5 text-[11px] font-semibold rounded-xl border transition-colors ${
                          movementMode === 'expense'
                            ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {movementMode === 'expense' ? '+ Anotar egreso manual' : '+ Anotar venta manual'}
                      </button>
                    </div>
                  )}

                  {voiceError && (
                    <p className="text-[11px] text-[#B91C1C] leading-snug">{voiceError}</p>
                  )}
                  {lastCreatedNote && !voiceError && (
                    <div
                      className="text-[11px] rounded-lg px-2.5 py-1.5"
                      style={{ backgroundColor: soft, color: accent }}
                    >
                      {lastCreatedNote}
                    </div>
                  )}
                </div>

                {/* Combined Sales & Expenses Timeline */}
                <div className="flex-1 overflow-y-auto slim-scroll px-4 py-2 space-y-1.5">
                  {shiftTimeline.length === 0 ? (
                    <div className="py-5 text-center text-xs text-slate-500">
                      Aún no hay movimientos guardados en este turno.
                    </div>
                  ) : (
                    shiftTimeline.map((entry) =>
                      entry.kind === 'sale' ? (
                        <div
                          key={entry.sale.id}
                          className="bg-white border border-slate-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                              <span className="truncate">{entry.sale.itemName}</span>
                              {entry.sale.pendingSync && (
                                <span className="text-[9px] font-mono bg-amber-100 text-amber-800 px-1 rounded">
                                  Offline
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-slate-500 truncate">
                              &ldquo;{entry.sale.rawVoiceText}&rdquo; ·{' '}
                              {new Date(entry.sale.createdAt).toLocaleTimeString('es-PE', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <div className="text-xs font-mono font-semibold text-[#0E7C5B] tabular-nums mr-0.5">
                              +{formatSoles(entry.sale.amount)}
                            </div>
                            {isOwner && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingSale({
                                      id: entry.sale.id,
                                      itemName: entry.sale.itemName,
                                      amountText: entry.sale.amount
                                        .toFixed(2)
                                        .replace(/\.00$/, ''),
                                      note: entry.sale.note ?? '',
                                    });
                                    setEditingSaleError(null);
                                  }}
                                  aria-label="Editar ingreso"
                                  className="p-1 text-slate-400 hover:text-slate-700"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSale(entry.sale)}
                                  aria-label="Eliminar ingreso"
                                  className="p-1 text-slate-400 hover:text-[#B91C1C]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          key={entry.expense.id}
                          className="bg-amber-50/70 border border-amber-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                              <span className="truncate">{entry.expense.description}</span>
                              <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium shrink-0">
                                {entry.expense.category}
                              </span>
                            </div>
                            <div className="text-[10.5px] text-slate-500 truncate">
                              {entry.expense.paymentSource === 'caja' ? 'Caja' : 'Externo'} ·{' '}
                              {new Date(entry.expense.createdAt).toLocaleTimeString('es-PE', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="text-xs font-mono font-semibold text-[#B91C1C] tabular-nums">
                              -{formatSoles(entry.expense.amount)}
                            </div>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => onDeleteExpense(entry.expense.id)}
                                aria-label="Eliminar egreso"
                                className="p-1 text-slate-400 hover:text-[#B91C1C]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    )
                  )}
                </div>

                {/* Quick sample phrases + shift close + quick cashier lock */}
                <div className="p-3 bg-white border-t border-slate-200 space-y-2">
                  <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    {(movementMode === 'expense'
                      ? [
                          'Compra de mercadería 500 soles',
                          'Pago de gaseosas 200 soles',
                          ...(isOwner ? ['Pago de personal 1200 soles'] : []),
                        ]
                      : rubric.voiceExamples
                    ).map((phrase) => (
                      <button
                        key={phrase}
                        type="button"
                        onClick={() => loadForConfirmation(phrase, movementMode)}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] text-slate-700 whitespace-nowrap shrink-0"
                      >
                        + {phrase}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCloseSheetOpen(true)}
                      className="flex-1 py-2.5 text-xs font-semibold rounded-xl text-white bg-[#16A34A] hover:bg-[#15803D] transition-colors"
                    >
                      {isEmployee
                        ? 'Cerrar turno y enviar por WhatsApp'
                        : 'Cerrar turno y WhatsApp'}
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={onLockCashier}
                        aria-label="Bloquear caja o cambiar cajero"
                        title="Bloquear caja (mantiene PIN offline)"
                        className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900"
                      >
                        <Lock className="w-4 h-4" />
                      </button>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={onLogout}
                        aria-label="Cerrar sesión"
                        className="p-2.5 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-900"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick Pick Saved Products Bottom Sheet */}
                {quickPickOpen && (
                  <div className="absolute inset-0 bg-slate-900/45 flex items-end z-20">
                    <div className="w-full bg-white rounded-t-3xl p-4 space-y-2.5 shadow-2xl max-h-[75%] flex flex-col">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">
                          Elegir de {rubric.labelCatalog}
                        </h3>
                        <button onClick={() => setQuickPickOpen(false)} className="p-1 text-slate-500">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={quickPickQuery}
                          onChange={(e) => setQuickPickQuery(e.target.value)}
                          placeholder={`Buscar ${rubric.labelCatalogSingular.toLowerCase()}...`}
                          className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200"
                        />
                      </div>
                      <div className="flex-1 overflow-y-auto slim-scroll space-y-1.5">
                        {quickPickItems.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-500">
                            Aún no hay ítems guardados. Ve a {rubric.labelCatalog} para ordenar los
                            más vendidos.
                          </div>
                        ) : (
                          quickPickItems.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => loadSavedProductIntoReview(item)}
                              className="w-full text-left bg-[#F8FAFC] hover:bg-slate-100 rounded-xl px-3 py-2 flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {item.photoUrl ? (
                                  <img
                                    src={item.photoUrl}
                                    alt={item.name}
                                    className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-lg bg-slate-200/70 flex items-center justify-center shrink-0">
                                    <Package className="w-4 h-4 text-slate-400" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {item.name}
                                  </div>
                                  <div className="text-[10.5px] text-slate-500 truncate">
                                    {item.note ? `${item.note} · ` : ''}
                                    {item.trackStock
                                      ? `Stock: ${item.stock ?? 0}`
                                      : 'Sin control de stock'}
                                  </div>
                                </div>
                              </div>
                              <div className="text-xs font-mono font-bold tabular-nums shrink-0" style={{ color: accent }}>
                                {formatSoles(item.referencePrice)}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* WhatsApp Closing Bottom Sheet */}
                {closeSheetOpen && (
                  <div className="absolute inset-0 bg-slate-900/45 flex items-end z-20">
                    <div className="w-full bg-white rounded-t-3xl p-5 space-y-3 shadow-2xl">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">Resumen de cierre</h3>
                        <button onClick={() => setCloseSheetOpen(false)} className="p-1 text-slate-500">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <pre className="text-[11px] leading-relaxed bg-[#F8FAFC] border border-slate-200 rounded-xl p-3 whitespace-pre-wrap font-sans text-slate-700 max-h-40 overflow-y-auto">
                        {whatsappCloseText}
                      </pre>
                      <a
                        href={buildWhatsappUrl(activeStore.whatsapp, whatsappCloseText)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => {
                          onCloseShift(true, false);
                          setCloseSheetOpen(false);
                          if (isEmployee) {
                            onLogout();
                          }
                        }}
                        className="w-full min-h-[46px] rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-2"
                        style={{ backgroundColor: accent }}
                      >
                        Enviar por WhatsApp y cerrar turno
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>

                      {/* Anti-lockout safety valve for employee */}
                      {isEmployee && (
                        <button
                          type="button"
                          onClick={() => {
                            if (shiftSales.length === 0) {
                              onCloseShift(false, true);
                              setCloseSheetOpen(false);
                              onLogout();
                            } else {
                              setOwnerPinExitOpen(true);
                            }
                          }}
                          className="w-full py-1.5 text-[11px] text-slate-500 hover:text-slate-800"
                        >
                          {shiftSales.length === 0
                            ? 'Cerrar turno sin ventas'
                            : 'Salir sin WhatsApp (requiere PIN del dueño)'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Owner PIN Emergency Exit Dialog */}
                {ownerPinExitOpen && (
                  <div className="absolute inset-0 bg-slate-900/55 flex items-center justify-center p-5 z-30">
                    <div className="w-full bg-white rounded-2xl p-4 space-y-3 shadow-2xl">
                      <h3 className="text-sm font-bold text-slate-900">
                        Autorización del dueño
                      </h3>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        Este turno quedará marcado como <strong>cerrado sin WhatsApp</strong> en el
                        historial.
                      </p>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={exitPinDraft}
                        onChange={(e) => setExitPinDraft(e.target.value.replace(/\D/g, ''))}
                        placeholder="PIN del dueño (demo: 1234)"
                        className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200"
                      />
                      {exitPinError && <p className="text-[11px] text-[#B91C1C]">{exitPinError}</p>}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleConfirmOwnerPinExit}
                          className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                        >
                          Autorizar salida
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOwnerPinExitOpen(false);
                            setExitPinError(null);
                            setExitPinDraft('');
                          }}
                          className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 6. PRODUCTS / BODEGA QR + BARCODE SCANNER + PRINTABLE PDF */}
            {screen === 'catalog_cleanup' && activeStore && (
              <div className="flex-1 flex flex-col bg-[#F8FAFC] relative">
                <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">{rubric.labelCatalog}</div>
                    <div className="text-[10.5px] text-slate-500 truncate">
                      {isOwner
                        ? `${storeCatalog.length} guardados · ${pendingFromVoice.length} por ordenar`
                        : `${storeCatalog.length} disponibles · Solo lectura`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {storeCatalog.some((c) => Boolean(c.barcode)) && (
                      <button
                        type="button"
                        onClick={() =>
                          exportQrLabelsPdf({
                            storeName: activeStore.name,
                            storeCode: activeStore.code,
                            items: storeCatalog,
                          })
                        }
                        className="px-2 py-1.5 text-[10.5px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                        title="Descargar hoja A4 con etiquetas QR"
                      >
                        <QrCode className="w-3 h-3" />
                        PDF QR
                      </button>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItemKey(null);
                          setNewProductOpen((v) => !v);
                          setStructuredNameDraft('');
                          setPriceDraft('');
                          setBarcodeDraft('');
                          setNoteDraft('');
                          setPhotoDraft('');
                          setTrackStockDraft(rubric.defaultTrackStock);
                          setStockDraft('5');
                        }}
                        className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg text-white"
                        style={{ backgroundColor: accent }}
                      >
                        + Nuevo
                      </button>
                    )}
                  </div>
                </div>

                <div className="px-4 py-2 bg-white border-b border-slate-100 space-y-2">
                  {!isOwner && (
                    <div className="text-[10.5px] text-slate-600 bg-slate-100 rounded-lg px-2.5 py-1.5">
                      Vista de consulta. Solo el dueño puede crear, editar o cambiar stock.
                    </div>
                  )}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder={`Buscar ${rubric.labelCatalogSingular.toLowerCase()}...`}
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-[#F8FAFC]"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto slim-scroll p-4 space-y-3">
                  {/* Manual create form (Owner only) */}
                  {isOwner && newProductOpen && (
                    <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                      <div className="text-xs font-semibold text-slate-900">
                        Agregar {rubric.labelCatalogSingular.toLowerCase()}
                      </div>
                      <div className="flex items-center gap-2.5">
                        {photoDraft ? (
                          <img
                            src={photoDraft}
                            alt="Vista previa"
                            className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center shrink-0">
                            <Camera className="w-4 h-4 text-slate-400" />
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <label className="cursor-pointer px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50">
                            {photoDraft ? 'Cambiar foto' : 'Subir foto (opcional)'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                handlePhotoSelected(e.target.files?.[0]);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {photoDraft && (
                            <button
                              type="button"
                              onClick={() => setPhotoDraft('')}
                              className="text-[11px] text-[#B91C1C] hover:underline"
                            >
                              Quitar
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={structuredNameDraft}
                          onChange={(e) => setStructuredNameDraft(e.target.value)}
                          placeholder="Nombre"
                          className="flex-[1.5] min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={priceDraft}
                          onChange={(e) => setPriceDraft(e.target.value)}
                          placeholder="S/"
                          className="w-20 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                        />
                      </div>
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder={`${rubric.labelNote} (opcional)`}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                      />
                      <div className="space-y-1.5">
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={barcodeDraft}
                            onChange={(e) => setBarcodeDraft(e.target.value)}
                            placeholder="Código de barra / QR propio"
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setScannerCodeInput('');
                              setScannerOpen('catalog');
                            }}
                            className="px-2 py-1.5 text-[10.5px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1 shrink-0"
                            title="Escanear código con cámara"
                          >
                            <ScanLine className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setBarcodeDraft(
                                generateInternalBodegaCode(
                                  structuredNameDraft,
                                  storeCatalog.map((c) => c.barcode)
                                )
                              )
                            }
                            className="px-2 py-1.5 text-[10.5px] font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 flex items-center gap-1 shrink-0"
                          >
                            <QrCode className="w-3 h-3" />
                            Generar QR
                          </button>
                        </div>
                        {barcodeDraft.trim() && (
                          <div className="flex justify-center pt-1">
                            {isInternalQrCode(barcodeDraft) ? (
                              <QrCodeSvg code={barcodeDraft} size={76} />
                            ) : (
                              <BarcodeSvg code={barcodeDraft} height={24} />
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={trackStockDraft}
                            onChange={(e) => setTrackStockDraft(e.target.checked)}
                          />
                          Controlar stock
                        </label>
                        {trackStockDraft && (
                          <input
                            type="number"
                            min={0}
                            value={stockDraft}
                            onChange={(e) => setStockDraft(e.target.value)}
                            className="w-20 px-2 py-1 text-xs font-mono rounded-lg border border-slate-200"
                            aria-label="Stock inicial"
                          />
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const name = structuredNameDraft.trim();
                            const price = Number(priceDraft.replace(',', '.'));
                            if (!name || !Number.isFinite(price) || price <= 0) return;
                            onAssignBarcode({
                              normalizedKey: normalizeKey(name),
                              itemName: name,
                              barcode: barcodeDraft.trim(),
                              referencePrice: Number(price.toFixed(2)),
                              note: noteDraft.trim() || undefined,
                              trackStock: trackStockDraft,
                              stock: trackStockDraft ? Math.max(0, Number(stockDraft) || 0) : undefined,
                              photoUrl: photoDraft,
                            });
                            setPhotoDraft('');
                            setNewProductOpen(false);
                          }}
                          className="flex-1 py-1.5 rounded-lg text-white text-xs font-semibold"
                          style={{ backgroundColor: accent }}
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewProductOpen(false)}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Section 1: Pending from voice (Owner only) */}
                  {isOwner && pendingFromVoice.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                        Por ordenar (dictados por voz)
                      </div>
                      {pendingFromVoice.map((item) => (
                        <div
                          key={item.key}
                          className="bg-white border border-slate-200 rounded-xl p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold text-slate-900">{item.name}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                {item.count} {item.count === 1 ? 'venta' : 'ventas'} · prom.{' '}
                                {formatSoles(item.avgPrice)}
                              </div>
                            </div>
                            <button
                              onClick={() =>
                                openProductEditor({
                                  key: item.key,
                                  name: item.name,
                                  price: item.avgPrice,
                                })
                              }
                              className="text-[11px] font-semibold hover:underline shrink-0"
                              style={{ color: accent }}
                            >
                              Ordenar y guardar
                            </button>
                          </div>

                          {editingItemKey === item.key && (
                            <div className="pt-2 border-t border-slate-100 space-y-2">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={structuredNameDraft}
                                  onChange={(e) => setStructuredNameDraft(e.target.value)}
                                  className="flex-[1.5] min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                                />
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={priceDraft}
                                  onChange={(e) => setPriceDraft(e.target.value)}
                                  className="w-20 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                                />
                              </div>
                              <input
                                type="text"
                                value={noteDraft}
                                onChange={(e) => setNoteDraft(e.target.value)}
                                placeholder={`${rubric.labelNote} (opcional)`}
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                              />
                              <input
                                type="text"
                                value={barcodeDraft}
                                onChange={(e) => setBarcodeDraft(e.target.value)}
                                placeholder="Código de barra / QR"
                                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                              />
                              <div className="flex items-center justify-between text-[11px] text-slate-700">
                                <label className="flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    checked={trackStockDraft}
                                    onChange={(e) => setTrackStockDraft(e.target.checked)}
                                  />
                                  Controlar stock
                                </label>
                                {trackStockDraft && (
                                  <input
                                    type="number"
                                    min={0}
                                    value={stockDraft}
                                    onChange={(e) => setStockDraft(e.target.value)}
                                    className="w-20 px-2 py-1 text-xs font-mono rounded-lg border border-slate-200"
                                  />
                                )}
                              </div>
                              <div className="flex gap-2">
                                <button
                                  onClick={() => {
                                    onAssignBarcode({
                                      normalizedKey: item.key,
                                      itemName: structuredNameDraft.trim() || item.name,
                                      barcode: barcodeDraft.trim(),
                                      referencePrice: Number(
                                        (Number(priceDraft.replace(',', '.')) || item.avgPrice).toFixed(2)
                                      ),
                                      note: noteDraft.trim() || undefined,
                                      trackStock: trackStockDraft,
                                      stock: trackStockDraft
                                        ? Math.max(0, Number(stockDraft) || 0)
                                        : undefined,
                                    });
                                    setEditingItemKey(null);
                                  }}
                                  className="flex-1 py-1.5 rounded-lg text-white text-xs font-semibold"
                                  style={{ backgroundColor: accent }}
                                >
                                  Guardar
                                </button>
                                <button
                                  onClick={() => setEditingItemKey(null)}
                                  className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Section 2: Saved Products with thumbnail & progressive stock */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                      Guardados ({filteredCatalog.length})
                    </div>
                    {filteredCatalog.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        Aquí irán apareciendo tus {rubric.labelCatalog.toLowerCase()} guardados.
                      </div>
                    ) : (
                      filteredCatalog.map((item) => {
                        const qty = item.stock ?? 0;
                        const low = item.trackStock && qty <= (item.lowStockThreshold ?? 3);
                        const empty = item.trackStock && qty === 0;
                        return (
                          <div
                            key={item.id}
                            className="bg-white border border-slate-200 rounded-xl p-3 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0">
                                {item.photoUrl ? (
                                  <img
                                    src={item.photoUrl}
                                    alt={item.name}
                                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-11 h-11 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                                    <Package className="w-4 h-4 text-slate-400" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {item.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 tabular-nums">
                                    {formatSoles(item.referencePrice)}
                                    {item.note ? ` · ${item.note}` : ''}
                                  </div>
                                </div>
                              </div>
                              {item.trackStock ? (
                                <span
                                  className={`text-[10.5px] font-semibold shrink-0 tabular-nums ${
                                    empty
                                      ? 'text-[#B91C1C]'
                                      : low
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {empty ? 'Agotado' : low ? `Bajo: ${qty}` : `Stock: ${qty}`}
                                </span>
                              ) : (
                                <span className="text-[10.5px] text-slate-400 shrink-0">
                                  Sin stock
                                </span>
                              )}
                            </div>

                            {item.barcode && (
                              <div className="flex justify-center">
                                {isInternalQrCode(item.barcode) ? (
                                  <QrCodeSvg code={item.barcode} size={78} />
                                ) : (
                                  <BarcodeSvg code={item.barcode} height={24} />
                                )}
                              </div>
                            )}

                            {isOwner && (
                              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                                {item.trackStock ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10.5px] text-slate-500">Stock:</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={999999}
                                      value={stockEdits[item.id] ?? String(qty)}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        if (raw.length <= 6 && /^\d*$/.test(raw)) {
                                          setStockEdits((prev) => ({ ...prev, [item.id]: raw }));
                                        }
                                      }}
                                      aria-label={`Stock de ${item.name}`}
                                      className="w-16 px-2 py-1 text-[11px] font-mono rounded-md border border-slate-200 tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const raw = stockEdits[item.id] ?? String(qty);
                                        const parsed = parseInt(raw, 10);
                                        if (!Number.isFinite(parsed) || parsed < 0) return;
                                        onSetStock(item.id, parsed);
                                        setStockEdits((prev) => {
                                          const next = { ...prev };
                                          delete next[item.id];
                                          return next;
                                        });
                                      }}
                                      className="px-2 py-1 text-[10.5px] font-semibold rounded-md bg-slate-900 hover:bg-slate-800 text-white"
                                    >
                                      Aplicar
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[10.5px] text-slate-400">Manual al editar</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    openProductEditor({
                                      key: item.normalizedKey,
                                      name: item.name,
                                      barcode: item.barcode,
                                      price: item.referencePrice,
                                      note: item.note,
                                      trackStock: item.trackStock,
                                      stock: item.stock,
                                      photoUrl: item.photoUrl,
                                    })
                                  }
                                  className="text-[11px] font-medium hover:underline shrink-0"
                                  style={{ color: accent }}
                                >
                                  Editar
                                </button>
                              </div>
                            )}

                            {isOwner && editingItemKey === item.normalizedKey && (
                              <div className="pt-2 border-t border-slate-100 space-y-2">
                                <div className="flex items-center gap-2.5">
                                  {photoDraft ? (
                                    <img
                                      src={photoDraft}
                                      alt="Foto"
                                      className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-11 h-11 rounded-lg bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center shrink-0">
                                      <Camera className="w-4 h-4 text-slate-400" />
                                    </div>
                                  )}
                                  <div className="flex items-center gap-2">
                                    <label className="cursor-pointer px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50">
                                      {photoDraft ? 'Cambiar foto' : 'Subir foto'}
                                      <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={(e) => {
                                          handlePhotoSelected(e.target.files?.[0]);
                                          e.target.value = '';
                                        }}
                                      />
                                    </label>
                                    {photoDraft && (
                                      <button
                                        type="button"
                                        onClick={() => setPhotoDraft('')}
                                        className="text-[11px] text-[#B91C1C] hover:underline"
                                      >
                                        Quitar
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={structuredNameDraft}
                                    onChange={(e) => setStructuredNameDraft(e.target.value)}
                                    placeholder="Nombre"
                                    className="flex-[1.5] min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                                  />
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={priceDraft}
                                    onChange={(e) => setPriceDraft(e.target.value)}
                                    placeholder="S/"
                                    className="w-20 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={noteDraft}
                                  onChange={(e) => setNoteDraft(e.target.value)}
                                  placeholder={rubric.labelNote}
                                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                                />
                                <div className="space-y-1.5">
                                  <div className="flex gap-1.5">
                                    <input
                                      type="text"
                                      value={barcodeDraft}
                                      onChange={(e) => setBarcodeDraft(e.target.value)}
                                      placeholder="Código de barras / QR"
                                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setScannerCodeInput('');
                                        setScannerOpen('catalog');
                                      }}
                                      className="px-2 py-1.5 text-[10.5px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
                                      title="Escanear con cámara"
                                    >
                                      <ScanLine className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBarcodeDraft(
                                          generateInternalBodegaCode(
                                            structuredNameDraft,
                                            storeCatalog.map((c) => c.barcode)
                                          )
                                        )
                                      }
                                      className="px-2 py-1.5 text-[10.5px] font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 flex items-center gap-1 shrink-0"
                                    >
                                      <QrCode className="w-3 h-3" />
                                      Generar QR
                                    </button>
                                  </div>
                                  {barcodeDraft.trim() && (
                                    <div className="flex justify-center pt-1">
                                      {isInternalQrCode(barcodeDraft) ? (
                                        <QrCodeSvg code={barcodeDraft} size={74} />
                                      ) : (
                                        <BarcodeSvg code={barcodeDraft} height={24} />
                                      )}
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center justify-between text-[11px]">
                                  <label className="flex items-center gap-1.5 text-slate-700">
                                    <input
                                      type="checkbox"
                                      checked={trackStockDraft}
                                      onChange={(e) => setTrackStockDraft(e.target.checked)}
                                    />
                                    Controlar stock
                                  </label>
                                  {trackStockDraft && (
                                    <input
                                      type="number"
                                      min={0}
                                      value={stockDraft}
                                      onChange={(e) => setStockDraft(e.target.value)}
                                      className="w-20 px-2 py-1 text-xs font-mono rounded-lg border border-slate-200"
                                    />
                                  )}
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => {
                                      onAssignBarcode({
                                        itemId: item.id,
                                        normalizedKey: item.normalizedKey,
                                        itemName: structuredNameDraft.trim() || item.name,
                                        barcode: barcodeDraft.trim(),
                                        referencePrice: Number(
                                          (Number(priceDraft.replace(',', '.')) || item.referencePrice).toFixed(2)
                                        ),
                                        note: noteDraft.trim() || undefined,
                                        trackStock: trackStockDraft,
                                        stock: trackStockDraft
                                          ? Math.max(0, Number(stockDraft) || 0)
                                          : undefined,
                                        photoUrl: photoDraft,
                                      });
                                      setEditingItemKey(null);
                                    }}
                                    className="flex-1 py-1.5 rounded-lg text-white text-xs font-semibold"
                                    style={{ backgroundColor: accent }}
                                  >
                                    Guardar cambios
                                  </button>
                                  <button
                                    onClick={() => setEditingItemKey(null)}
                                    className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs"
                                  >
                                    Cerrar
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteCatalogItem(item.id);
                                    setEditingItemKey(null);
                                  }}
                                  className="w-full py-1 text-[11px] font-medium text-[#B91C1C] hover:underline"
                                >
                                  Eliminar {rubric.labelCatalogSingular.toLowerCase()}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 7. HISTORIAL Y REPORTES (Owner only) */}
            {screen === 'history' && activeStore && (
              <div className="flex-1 flex flex-col bg-[#F8FAFC]">
                <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900">Historial</div>
                    <div className="text-[10.5px] text-slate-500 truncate">{historyBounds.label}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        exportFilteredSalesCsv({
                          storeName: activeStore.name,
                          storeCode: activeStore.code,
                          periodLabel: historyBounds.label,
                          staffLabel: staffShortLabel,
                          staffFilterLabel: historyEmpFilter === 'all' ? 'Todos' : historyEmpFilter,
                          sales: filteredHistorySales,
                          expenses: filteredHistoryExpenses,
                          cashierSummary,
                        })
                      }
                      className="px-2 py-1.5 text-[10.5px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                      title="Descargar Excel (CSV)"
                    >
                      <FileSpreadsheet className="w-3 h-3" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportFilteredSalesPdf({
                          storeName: activeStore.name,
                          storeCode: activeStore.code,
                          periodLabel: historyBounds.label,
                          staffLabel: staffShortLabel,
                          staffFilterLabel: historyEmpFilter === 'all' ? 'Todos' : historyEmpFilter,
                          sales: filteredHistorySales,
                          expenses: filteredHistoryExpenses,
                          cashierSummary,
                        })
                      }
                      className="px-2 py-1.5 text-[10.5px] font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                      title="Descargar PDF"
                    >
                      <FileText className="w-3 h-3" />
                      PDF
                    </button>
                    <a
                      href={buildWhatsappUrl(activeStore.whatsapp, historyWhatsappText)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2 py-1.5 text-[10.5px] font-semibold rounded-lg text-white flex items-center gap-1"
                      style={{ backgroundColor: accent }}
                    >
                      WA
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Date range & employee filters */}
                <div className="px-4 py-2.5 bg-white border-b border-slate-200 space-y-2">
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'today', label: 'Hoy' },
                        { id: 'week', label: 'Semana' },
                        { id: 'month', label: 'Mes' },
                        { id: 'custom', label: 'Fechas' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHistoryRange(opt.id)}
                        className="py-1.5 text-[11px] font-medium rounded-lg border transition-colors"
                        style={
                          historyRange === opt.id
                            ? { backgroundColor: accent, color: '#fff', borderColor: accent }
                            : { backgroundColor: '#fff', color: '#475569', borderColor: '#E2E8F0' }
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {historyRange === 'custom' && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[10.5px] text-slate-500 block">
                        Desde
                        <input
                          type="date"
                          value={customFrom}
                          onChange={(e) => setCustomFrom(e.target.value)}
                          className="mt-0.5 w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 text-slate-800"
                        />
                      </label>
                      <label className="text-[10.5px] text-slate-500 block">
                        Hasta
                        <input
                          type="date"
                          value={customTo}
                          onChange={(e) => setCustomTo(e.target.value)}
                          className="mt-0.5 w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 text-slate-800"
                        />
                      </label>
                    </div>
                  )}

                  {historyEmployeesList.length > 1 && (
                    <select
                      value={historyEmpFilter}
                      onChange={(e) => setHistoryEmpFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="all">Todos ({rubric.labelStaff})</option>
                      {historyEmployeesList.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}

                  {/* Summary KPIs: Ingresos vs Egresos vs Balance Neto */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="rounded-lg p-2" style={{ backgroundColor: soft }}>
                      <div className="text-[10px] text-slate-600">
                        Ingresos ({filteredHistorySales.length})
                      </div>
                      <div className="text-xs font-bold font-mono tabular-nums" style={{ color: accent }}>
                        {formatSoles(historyTotal)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-amber-50 p-2">
                      <div className="text-[10px] text-amber-800">
                        Egresos ({filteredHistoryExpenses.length})
                      </div>
                      <div className="text-xs font-bold font-mono text-[#B91C1C] tabular-nums">
                        -{formatSoles(historyExpensesTotal)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900 p-2 text-white">
                      <div className="text-[10px] text-slate-300">Balance neto</div>
                      <div className="text-xs font-bold font-mono tabular-nums">
                        {formatSoles(historyNetBalance)}
                      </div>
                    </div>
                  </div>

                  {/* Sales vs By Cashier vs Shifts toggle */}
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setHistoryView('sales')}
                      className={`py-1 text-[10.5px] font-medium rounded-md truncate px-1 ${
                        historyView === 'sales' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Movimientos ({filteredHistorySales.length + filteredHistoryExpenses.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryView('cashiers')}
                      className={`py-1 text-[10.5px] font-medium rounded-md truncate px-1 ${
                        historyView === 'cashiers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Por {staffShortLabel.toLowerCase()}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryView('shifts')}
                      className={`py-1 text-[10.5px] font-medium rounded-md truncate px-1 ${
                        historyView === 'shifts' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Turnos ({filteredHistoryShifts.length})
                    </button>
                  </div>

                  {historyView === 'sales' && (
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'all', label: 'Todos' },
                          { id: 'sales', label: 'Solo ingresos' },
                          { id: 'expenses', label: 'Solo egresos' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setHistoryTypeFilter(f.id)}
                          className={`py-1 text-[10px] font-medium rounded-md border ${
                            historyTypeFilter === f.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* History list */}
                <div className="flex-1 overflow-y-auto slim-scroll p-4 space-y-2">
                  {historyView === 'sales' ? (
                    historyMovements.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        No hay movimientos en este rango de fechas.
                      </div>
                    ) : (
                      historyMovements.map((m) =>
                        m.kind === 'sale' ? (
                          <div
                            key={m.id}
                            className="bg-white border border-slate-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {m.sale.itemName}
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate">
                                {m.sale.employeeName} ·{' '}
                                {new Date(m.sale.createdAt).toLocaleDateString('es-PE', {
                                  day: '2-digit',
                                  month: 'short',
                                })}{' '}
                                {new Date(m.sale.createdAt).toLocaleTimeString('es-PE', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <div className="text-xs font-mono font-semibold text-[#0E7C5B] tabular-nums mr-0.5">
                                +{formatSoles(m.sale.amount)}
                              </div>
                              {isOwner && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSale({
                                        id: m.sale.id,
                                        itemName: m.sale.itemName,
                                        amountText: m.sale.amount
                                          .toFixed(2)
                                          .replace(/\.00$/, ''),
                                        note: m.sale.note ?? '',
                                      });
                                      setEditingSaleError(null);
                                    }}
                                    aria-label="Editar ingreso"
                                    className="p-1 text-slate-400 hover:text-slate-700"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSale(m.sale)}
                                    aria-label="Eliminar ingreso"
                                    className="p-1 text-slate-400 hover:text-[#B91C1C]"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div
                            key={m.id}
                            className="bg-amber-50/75 border border-amber-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                                <span className="truncate">{m.expense.description}</span>
                                <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                                  {m.expense.category}
                                </span>
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate">
                                {m.expense.paymentSource === 'caja' ? 'Caja' : 'Externo'} ·{' '}
                                {m.expense.employeeName} ·{' '}
                                {new Date(m.expense.createdAt).toLocaleDateString('es-PE', {
                                  day: '2-digit',
                                  month: 'short',
                                })}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="text-xs font-mono font-semibold text-[#B91C1C] tabular-nums">
                                -{formatSoles(m.expense.amount)}
                              </div>
                              {isOwner && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteExpense(m.expense.id)}
                                  aria-label="Eliminar egreso"
                                  className="p-1 text-slate-400 hover:text-[#B91C1C]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      )
                    )
                  ) : historyView === 'cashiers' ? (
                    cashierSummary.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        Sin ventas para agrupar por {staffShortLabel.toLowerCase()}.
                      </div>
                    ) : (
                      cashierSummary.map((row) => (
                        <div
                          key={row.employeeName}
                          className="bg-white border border-slate-200 rounded-xl p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {row.employeeName}
                              </div>
                              <div className="text-[10.5px] text-slate-500 tabular-nums">
                                {row.saleCount} {row.saleCount === 1 ? 'venta' : 'ventas'} ·{' '}
                                {row.sharePct.toFixed(0)}% del total
                              </div>
                            </div>
                            <div className="text-xs font-mono font-bold tabular-nums shrink-0" style={{ color: accent }}>
                              {formatSoles(row.totalAmount)}
                            </div>
                          </div>
                          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(4, row.sharePct))}%`,
                                backgroundColor: accent,
                              }}
                            />
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setHistoryEmpFilter(row.employeeName);
                                setHistoryView('sales');
                              }}
                              className="text-[10.5px] font-medium hover:underline"
                              style={{ color: accent }}
                            >
                              Ver sus ventas
                            </button>
                          </div>
                        </div>
                      ))
                    )
                  ) : filteredHistoryShifts.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No hay turnos en este rango de fechas.
                    </div>
                  ) : (
                    filteredHistoryShifts.map((sh) => (
                      <div
                        key={sh.id}
                        className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-900">
                            {sh.employeeName}
                          </span>
                          <span className="text-xs font-mono font-bold tabular-nums text-slate-900">
                            {formatSoles(sh.totalSales)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="text-slate-500">
                            {new Date(sh.openedAt).toLocaleDateString('es-PE', {
                              day: '2-digit',
                              month: 'short',
                            })}{' '}
                            · {sh.saleCount} ventas
                          </span>
                          <span
                            className={`font-medium ${
                              sh.closedAt === null
                                ? 'text-blue-700'
                                : sh.sentWhatsapp
                                ? 'text-[#0E7C5B]'
                                : 'text-[#B91C1C]'
                            }`}
                          >
                            {sh.closedAt === null
                              ? 'Abierto'
                              : sh.sentWhatsapp
                              ? 'Enviado WhatsApp'
                              : 'Sin WhatsApp'}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 8. MI TIENDA (Rubro + Colores + Equipo CRUD + Copia de seguridad) */}
            {screen === 'my_store' && activeStore && (
              <div className="flex-1 flex flex-col bg-[#F3F6FB] relative">
                <div
                  className="mx-3 mt-2.5 rounded-2xl p-3.5 text-white shadow-md"
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${accent}, #3B5BFF)`,
                  }}
                >
                  <div className="text-sm font-bold truncate">{activeStore.name}</div>
                  <div className="text-[11px] text-white/85">
                    {activeStore.subCategory ?? activeStore.category}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto slim-scroll p-3.5 space-y-3">
                  {/* Collaborator Linking Code Card (hidden by default, toggle & 1-click copy) */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2 shadow-sm">
                    <div className="text-[11px] font-semibold text-slate-700">
                      Código para vincular colaborador
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-mono font-bold tracking-wider text-slate-900">
                        {showStoreCode ? activeStore.code : '•••-••••'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowStoreCode((v) => !v)}
                          aria-label={showStoreCode ? 'Ocultar código' : 'Mostrar código'}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                          {showStoreCode ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(activeStore.code);
                            setCodeCopied(true);
                            setTimeout(() => setCodeCopied(false), 2000);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-800 hover:bg-slate-50 text-[11px] font-semibold flex items-center gap-1"
                        >
                          {codeCopied ? (
                            <>
                              <Check className="w-3 h-3 text-[#0E7C5B]" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copiar
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                  {/* Dynamic Rubric & Color Theme Customizer */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-sm">
                    <div className="text-xs font-semibold text-slate-900">
                      Rubro y color del tema
                    </div>
                    <select
                      value={rubric.id}
                      onChange={(e) => {
                        const next = getRubricById(e.target.value);
                        onUpdateStore(activeStore.id, {
                          rubricId: next.id,
                          category: next.category,
                          subCategory: next.subCategories[0],
                          accentColor: next.accentHex,
                        });
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    >
                      {BUSINESS_RUBRICS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.category} ({r.labelCatalog} · {r.labelStaff})
                        </option>
                      ))}
                    </select>
                    <div className="flex flex-wrap gap-2">
                      {RUBRIC_COLOR_PALETTE.map((c) => {
                        const selected = theme.accent.toLowerCase() === c.accent.toLowerCase();
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onUpdateStore(activeStore.id, { accentColor: c.accent })}
                            title={c.label}
                            aria-label={`Color ${c.label}`}
                            className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                              selected ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : ''
                            }`}
                            style={{ backgroundColor: c.accent }}
                          >
                            {selected && <Check className="w-3.5 h-3.5 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Team management CRUD (Role, Edit/PIN, Revoke, Sales-Preserving Delete) */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-sm">
                    <div className="text-xs font-semibold text-slate-900">
                      Agregar {rubric.labelStaff.toLowerCase()}
                    </div>
                    <div className="grid grid-cols-[1fr_84px] gap-2">
                      <input
                        type="text"
                        value={newEmpName}
                        onChange={(e) => setNewEmpName(e.target.value)}
                        placeholder="Nombre"
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                      />
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={newEmpPin}
                        onChange={(e) => setNewEmpPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="PIN"
                        className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                      />
                    </div>
                    <input
                      type="text"
                      value={newEmpRole}
                      onChange={(e) => setNewEmpRole(e.target.value)}
                      placeholder="Cargo (ej. Cajero, Mozo, Vendedor)"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200"
                    />
                    {newEmpError && <p className="text-[11px] text-[#B91C1C]">{newEmpError}</p>}
                    <button
                      type="button"
                      onClick={async () => {
                        setNewEmpError(null);
                        const res = await onAddEmployee(
                          activeStore.id,
                          newEmpName,
                          newEmpPin,
                          newEmpRole
                        );
                        if (!res.ok) {
                          setNewEmpError(res.error ?? 'Error al guardar.');
                        } else {
                          setNewEmpName('');
                          setNewEmpRole('Cajero');
                          setNewEmpPin('');
                        }
                      }}
                      className="w-full py-2 rounded-xl text-white text-xs font-semibold"
                      style={{ backgroundColor: accent }}
                    >
                      Guardar {rubric.labelStaff.toLowerCase()}
                    </button>

                    <div className="pt-1 space-y-2">
                      {employees
                        .filter((e) => e.storeId === activeStore.id)
                        .map((emp) => (
                          <div
                            key={emp.id}
                            className="bg-[#F8FAFC] border border-slate-200/80 rounded-xl p-2.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                                  style={
                                    emp.active
                                      ? { backgroundColor: soft, color: accent }
                                      : { backgroundColor: '#FEE2E2', color: '#B91C1C' }
                                  }
                                >
                                  {emp.name.trim().slice(0, 1).toUpperCase() || 'C'}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {emp.name}
                                  </div>
                                  <div className="text-[10.5px] text-slate-500">
                                    {emp.role || 'Cajero'} ·{' '}
                                    <span
                                      className={
                                        emp.active ? 'text-[#0E7C5B] font-medium' : 'text-[#B91C1C] font-medium'
                                      }
                                    >
                                      {emp.active ? 'Habilitado' : 'Revocado'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEmp(emp);
                                  setEditEmpName(emp.name);
                                  setEditEmpRole(emp.role || 'Cajero');
                                  setEditEmpPin('');
                                  setEditEmpError(null);
                                }}
                                className="flex-1 py-1.5 px-2 text-[10.5px] font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1"
                              >
                                <Pencil className="w-3 h-3" />
                                Editar / PIN
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleEmployeeActive(emp.id, !emp.active)}
                                className={`flex-1 py-1.5 px-2 text-[10.5px] font-medium rounded-lg ${
                                  emp.active
                                    ? 'bg-red-50 text-[#B91C1C] hover:bg-red-100'
                                    : 'bg-[#ECF7F3] text-[#0E7C5B] hover:bg-emerald-100'
                                }`}
                              >
                                {emp.active ? 'Revocar' : 'Activar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingEmp(emp)}
                                aria-label={`Eliminar a ${emp.name}`}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-[#B91C1C] hover:bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>

                  {/* Offline & Backup section */}
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900">
                        Modo offline, bloqueo y respaldo
                      </div>
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-md ${
                          pendingSyncCount > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-[#ECF7F3] text-[#0B6549]'
                        }`}
                      >
                        {pendingSyncCount > 0
                          ? `${pendingSyncCount} por sincronizar`
                          : 'Todo sincronizado'}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-500 leading-relaxed">
                      Tu tienda y tus colaboradores quedan guardados en este teléfono para entrar con PIN sin internet.
                    </p>
                    <button
                      type="button"
                      onClick={onLockCashier}
                      className="w-full py-2 rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-50 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Bloquear caja / Cambiar cajero
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onExportBackup(activeStore.id)}
                        className="py-2 rounded-lg text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                        style={{ backgroundColor: accent }}
                      >
                        <Download className="w-3.5 h-3.5" />
                        Respaldo JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportCsv(activeStore.id)}
                        className="py-2 rounded-lg border border-slate-200 text-slate-800 text-[11px] font-semibold flex items-center justify-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Excel CSV
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-medium flex items-center justify-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Restaurar copia de seguridad
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const text = await file.text();
                        const res = onRestoreBackup(text);
                        setRestoreFeedback(res.ok ? 'Respaldo restaurado.' : res.error ?? 'Error.');
                        e.target.value = '';
                      }}
                    />
                    {restoreFeedback && (
                      <p className="text-[11px] text-slate-700">{restoreFeedback}</p>
                    )}
                  </div>
                </div>

                {/* Edit Collaborator / Change PIN Modal */}
                {editingEmp && (
                  <div className="absolute inset-0 bg-slate-900/55 flex items-center justify-center p-4 z-30">
                    <div className="w-full bg-white rounded-2xl p-4 space-y-3 shadow-2xl">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">
                          Editar colaborador
                        </h3>
                        <button
                          type="button"
                          onClick={() => setEditingEmp(null)}
                          className="p-1 text-slate-500"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                            Nombre
                          </label>
                          <input
                            type="text"
                            value={editEmpName}
                            onChange={(e) => setEditEmpName(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                            Cargo
                          </label>
                          <input
                            type="text"
                            value={editEmpRole}
                            onChange={(e) => setEditEmpRole(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                            Nuevo PIN (opcional · 4-6 dígitos)
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            value={editEmpPin}
                            onChange={(e) => setEditEmpPin(e.target.value.replace(/\D/g, ''))}
                            placeholder="Déjalo vacío para mantener el actual"
                            className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200"
                          />
                        </div>
                      </div>
                      {editEmpError && <p className="text-[11px] text-[#B91C1C]">{editEmpError}</p>}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            setEditEmpError(null);
                            const res = await onUpdateEmployee(editingEmp.id, {
                              name: editEmpName,
                              role: editEmpRole,
                              pin: editEmpPin || undefined,
                            });
                            if (!res.ok) {
                              setEditEmpError(res.error ?? 'Error al actualizar.');
                            } else {
                              setEditingEmp(null);
                            }
                          }}
                          className="flex-1 py-2 rounded-xl text-white text-xs font-semibold"
                          style={{ backgroundColor: accent }}
                        >
                          Guardar cambios
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEmp(null)}
                          className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Delete Collaborator Confirmation (Sales Preserved) */}
                {deletingEmp && (
                  <div className="absolute inset-0 bg-slate-900/55 flex items-center justify-center p-4 z-30">
                    <div className="w-full bg-white rounded-2xl p-4 space-y-3 shadow-2xl">
                      <h3 className="text-sm font-bold text-slate-900">
                        Eliminar a {deletingEmp.name}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Se eliminará el acceso de este colaborador, pero{' '}
                        <strong>sus ventas y turnos pasados NO se borrarán</strong> del historial.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteEmployee(deletingEmp.id);
                            setDeletingEmp(null);
                          }}
                          className="flex-1 py-2 rounded-xl bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-semibold"
                        >
                          Sí, eliminar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingEmp(null)}
                          className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 9. SUPER ADMIN (Platform neutral slate aesthetic) */}
            {screen === 'super_admin' && (
              <div className="flex-1 flex flex-col bg-[#F8FAFC]">
                <div className="px-4 py-3 bg-white border-b border-slate-200">
                  <div className="text-sm font-bold text-slate-900">Super Admin</div>
                  <div className="text-[11px] text-slate-500">
                    {stores.length} negocios · {freeTrialUsed}/{trialConfig.trialCap} free_trial
                  </div>
                </div>

                <div className="px-4 pt-3 flex gap-1">
                  {(['all', 'free_trial', 'free'] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => setAdminPlanFilter(p)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${
                        adminPlanFilter === p
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-600'
                      }`}
                    >
                      {p === 'all' ? 'Todas' : p}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto slim-scroll p-4 space-y-2">
                  {stores
                    .filter((s) => adminPlanFilter === 'all' || s.licensePlan === adminPlanFilter)
                    .map((st) => {
                      const stTheme = resolveStoreTheme(st);
                      return (
                        <div
                          key={st.id}
                          className="bg-white border border-slate-200 rounded-xl p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: stTheme.accent }}
                                  aria-hidden="true"
                                />
                                <span className="truncate">
                                  {st.name} · <span className="font-mono">{st.code}</span>
                                </span>
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate">
                                {st.subCategory ?? st.category} · {st.ownerEmail}
                              </div>
                            </div>
                            <span
                              className={`text-[10.5px] font-medium shrink-0 ${
                                st.licenseStatus === 'active'
                                  ? 'text-[#0E7C5B]'
                                  : 'text-[#B91C1C]'
                              }`}
                            >
                              {st.licenseStatus}
                            </span>
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() =>
                                onUpdateLicense(
                                  st.id,
                                  st.licenseStatus === 'active' ? 'suspended' : 'active'
                                )
                              }
                              className="flex-1 py-1.5 text-[11px] font-medium rounded-lg bg-slate-900 text-white"
                            >
                              {st.licenseStatus === 'active' ? 'Suspender' : 'Activar'}
                            </button>
                            <button
                              onClick={() => onDeleteStore(st.id)}
                              aria-label="Eliminar tienda"
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[#B91C1C]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Simulated Camera Barcode / QR Scanner Sheet */}
            {scannerOpen && (
              <div className="absolute inset-0 bg-slate-900/60 flex items-end z-30">
                <div className="w-full bg-white rounded-t-3xl p-4 space-y-3 shadow-2xl max-h-[82%] flex flex-col">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <ScanLine className="w-4 h-4 text-[#0E7C5B]" />
                      {scannerOpen === 'pos' ? 'Escanear para vender' : 'Escanear código de producto'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setScannerOpen(null)}
                      className="p-1 text-slate-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="bg-slate-900 rounded-2xl p-4 text-center text-white space-y-2">
                    <div className="mx-auto w-32 h-20 border-2 border-dashed border-emerald-400 rounded-xl flex items-center justify-center">
                      <QrCode className="w-8 h-8 text-emerald-300" />
                    </div>
                    <div className="text-[11px] text-slate-300">
                      En Android abre la cámara ZXing para leer códigos EAN o etiquetas QR <span className="font-mono">VC-</span>.
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={scannerCodeInput}
                      onChange={(e) => setScannerCodeInput(e.target.value)}
                      placeholder="Escribe o pega un código..."
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-xl border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => handleSimulatedBarcodeScan(scannerCodeInput)}
                      disabled={!scannerCodeInput.trim()}
                      className="px-3 py-2 rounded-xl bg-[#0E7C5B] text-white text-xs font-semibold disabled:opacity-40"
                    >
                      Leer
                    </button>
                  </div>
                  {scannerOpen === 'pos' && storeCatalog.some((c) => Boolean(c.barcode)) && (
                    <div className="space-y-1.5 overflow-y-auto slim-scroll">
                      <div className="text-[10.5px] font-semibold text-slate-500">
                        Simular escaneo de tu catálogo:
                      </div>
                      {storeCatalog
                        .filter((c) => Boolean(c.barcode))
                        .slice(0, 6)
                        .map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSimulatedBarcodeScan(item.barcode)}
                            className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {item.name}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                {item.barcode}
                              </div>
                            </div>
                            <span className="text-xs font-mono font-bold text-[#0E7C5B]">
                              {formatSoles(item.referencePrice)}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Owner-only Edit Sale Modal (Contingencia de error) */}
            {isOwner && editingSale && (
              <div className="absolute inset-0 z-40 bg-slate-900/45 flex items-center justify-center p-4">
                <div className="w-full bg-white rounded-2xl p-4 space-y-3 shadow-xl">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900">Corregir ingreso</h4>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSale(null);
                        setEditingSaleError(null);
                      }}
                      className="text-xs text-slate-500"
                    >
                      Cerrar
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    Solo el dueño puede modificar un ingreso registrado por error.
                  </p>
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editingSale.itemName}
                      onChange={(e) =>
                        setEditingSale((prev) =>
                          prev ? { ...prev, itemName: e.target.value } : prev
                        )
                      }
                      placeholder={rubric.labelCatalogSingular}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editingSale.amountText}
                      onChange={(e) =>
                        setEditingSale((prev) =>
                          prev ? { ...prev, amountText: e.target.value } : prev
                        )
                      }
                      placeholder="Monto S/"
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none tabular-nums"
                    />
                    <input
                      type="text"
                      value={editingSale.note}
                      onChange={(e) =>
                        setEditingSale((prev) =>
                          prev ? { ...prev, note: e.target.value } : prev
                        )
                      }
                      placeholder="Nota / motivo (opcional)"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none"
                    />
                  </div>
                  {editingSaleError && (
                    <p className="text-[11px] text-[#B91C1C]">{editingSaleError}</p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const cleanName = editingSale.itemName.trim();
                        const nextAmount = Number(
                          editingSale.amountText.trim().replace(',', '.')
                        );
                        if (!cleanName) {
                          setEditingSaleError('Ingresa el concepto o producto.');
                          return;
                        }
                        if (
                          !Number.isFinite(nextAmount) ||
                          nextAmount <= 0 ||
                          nextAmount >= 100000
                        ) {
                          setEditingSaleError('Ingresa un monto válido mayor a 0.');
                          return;
                        }
                        onUpdateSale(editingSale.id, {
                          itemName: cleanName,
                          amount: nextAmount,
                          note: editingSale.note.trim() || undefined,
                        });
                        setEditingSale(null);
                        setEditingSaleError(null);
                      }}
                      className="flex-1 py-2 text-xs font-semibold rounded-xl text-white"
                      style={{ backgroundColor: accent }}
                    >
                      Guardar cambio
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSale(null);
                        setEditingSaleError(null);
                      }}
                      className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-700"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Owner-only Delete Sale Confirmation Modal (Contingencia de error) */}
            {isOwner && confirmDeleteSale && (
              <div className="absolute inset-0 z-40 bg-slate-900/45 flex items-center justify-center p-4">
                <div className="w-full bg-white rounded-2xl p-4 space-y-3 shadow-xl">
                  <div className="text-sm font-bold text-[#B91C1C]">¿Eliminar ingreso?</div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Vas a eliminar{' '}
                    <span className="font-semibold">{confirmDeleteSale.itemName}</span> (
                    <span className="font-mono font-semibold text-[#0E7C5B]">
                      +{formatSoles(confirmDeleteSale.amount)}
                    </span>
                    ). Solo el dueño puede usar esta opción si hubo un error al cobrar.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteSale(confirmDeleteSale.id);
                        setConfirmDeleteSale(null);
                      }}
                      className="flex-1 py-2 text-xs font-semibold rounded-xl bg-[#B91C1C] text-white"
                    >
                      Sí, eliminar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSale(null)}
                      className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-700"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Unified Material 3 Bottom Navigation Bar */}
          {showBottomBar && (
            <div className="h-14 bg-white border-t border-slate-200 grid grid-flow-col auto-cols-fr shrink-0 px-0.5">
              <button
                onClick={() => onScreenChange('shift_pos')}
                className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
                style={{ color: screen === 'shift_pos' ? accent : '#64748B' }}
              >
                <Mic className="w-4 h-4" />
                <span>Caja</span>
              </button>
              <button
                onClick={() => onScreenChange('catalog_cleanup')}
                className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium truncate px-0.5"
                style={{ color: screen === 'catalog_cleanup' ? accent : '#64748B' }}
              >
                <Barcode className="w-4 h-4" />
                <span className="truncate max-w-full">
                  {rubric.labelCatalog.length > 10
                    ? rubric.labelCatalog.split(' ')[0]
                    : rubric.labelCatalog}
                </span>
              </button>
              {isOwner && (
                <button
                  onClick={() => onScreenChange('history')}
                  className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
                  style={{ color: screen === 'history' ? accent : '#64748B' }}
                >
                  <Calendar className="w-4 h-4" />
                  <span>Historial</span>
                </button>
              )}
              {isOwner && (
                <button
                  onClick={() => onScreenChange('my_store')}
                  className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
                  style={{ color: screen === 'my_store' ? accent : '#64748B' }}
                >
                  <Store className="w-4 h-4" />
                  <span>Mi tienda</span>
                </button>
              )}
              {isSuperAdmin && (
                <button
                  onClick={() => onScreenChange('super_admin')}
                  className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
                  style={{ color: screen === 'super_admin' ? '#0F172A' : '#64748B' }}
                >
                  <Shield className="w-4 h-4" />
                  <span>Admin</span>
                </button>
              )}
            </div>
          )}

          {/* Android Gesture Bar */}
          <div className="h-5 bg-white flex items-center justify-center shrink-0">
            <div className="w-28 h-1 rounded-full bg-slate-300" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}
