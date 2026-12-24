import { useMemo, useState } from 'react';
import { ArrowRight, Cloud, Download, Lock, LogOut, ShieldCheck, Upload } from 'lucide-react';
import type {
  ActiveSession,
  CatalogItemDoc,
  EmployeeDoc,
  LicenseStatus,
  SaleDoc,
  ShiftDoc,
  StoreDoc,
  TrialConfigDoc,
} from '../types/pos';
import { formatSoles } from '../utils/voiceParser';

interface FirestoreInspectorProps {
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  catalog: CatalogItemDoc[];
  trialConfig: TrialConfigDoc;
  activeStore: StoreDoc | null;
  session: ActiveSession | null;
  cloudEmail: string | null;
  cloudBusy: boolean;
  cloudProjectId: string;
  onCloudSignIn: () => void;
  onCloudSignOut: () => void;
  onCloudPush: () => void;
  onCloudPull: () => void;
  onUpdateLicense: (storeId: string, status: LicenseStatus) => void;
  onOpenCodeTab: (path: string) => void;
  onOpenAdminTab: () => void;
}

export function FirestoreInspector({
  stores,
  employees,
  shifts,
  sales,
  catalog,
  trialConfig,
  activeStore,
  session,
  cloudEmail,
  cloudBusy,
  cloudProjectId,
  onCloudSignIn,
  onCloudSignOut,
  onCloudPush,
  onCloudPull,
  onUpdateLicense,
  onOpenCodeTab,
  onOpenAdminTab,
}: FirestoreInspectorProps) {
  const [collectionView, setCollectionView] = useState<
    'store' | 'employees' | 'shifts' | 'sales' | 'catalog'
  >('store');

  const freeTrialCount = useMemo(
    () => stores.filter((s) => s.licensePlan === 'free_trial').length,
    [stores]
  );
  const activeCount = useMemo(
    () => stores.filter((s) => s.licenseStatus === 'active' && !s.isAdminBlocked).length,
    [stores]
  );

  const inspectedStore = activeStore ?? stores[0] ?? null;

  const storeSales = useMemo(
    () => (inspectedStore ? sales.filter((s) => s.storeId === inspectedStore.id) : []),
    [inspectedStore, sales]
  );

  const pendingQrCount = useMemo(() => {
    if (!inspectedStore) return 0;
    const keys = new Set<string>();
    for (const s of storeSales) {
      const k = s.itemName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
      const mapped = catalog.some(
        (c) => c.storeId === inspectedStore.id && c.normalizedKey === k
      );
      if (!mapped && !s.barcode) keys.add(k);
    }
    return keys.size;
  }, [catalog, inspectedStore, storeSales]);

  const jsonPayload = useMemo(() => {
    if (!inspectedStore) return '{}';
    switch (collectionView) {
      case 'store':
        return JSON.stringify(
          {
            path: `stores/${inspectedStore.id}`,
            ...inspectedStore,
          },
          null,
          2
        );
      case 'employees':
        return JSON.stringify(
          employees.filter((e) => e.storeId === inspectedStore.id),
          null,
          2
        );
      case 'shifts':
        return JSON.stringify(
          shifts.filter((sh) => sh.storeId === inspectedStore.id),
          null,
          2
        );
      case 'sales':
        return JSON.stringify(storeSales.slice(0, 8), null, 2);
      case 'catalog':
        return JSON.stringify(
          catalog.filter((c) => c.storeId === inspectedStore.id),
          null,
          2
        );
    }
  }, [catalog, collectionView, employees, inspectedStore, shifts, storeSales]);

  const totalStoreSales = useMemo(
    () => storeSales.reduce((acc, s) => acc + s.amount, 0),
    [storeSales]
  );

  return (
    <div className="space-y-6">
      {/* Intro Heading */}
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
          Base POS Android lista para compilar en APK
        </h1>
        <p className="mt-2 text-sm text-slate-600 max-w-2xl leading-relaxed">
          Interactúa con el teléfono para probar el registro de dueño (Google + PIN con hash
          PBKDF2), acceso de colaborador, dictado por voz en soles, cierre por WhatsApp y bloqueo
          por licencia en tiempo real.
        </p>
      </div>

      {/* 4-column unboxed KPI strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200">
        <div>
          <div className="text-xs text-slate-500">Cupo free_trial</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            {freeTrialCount}/{trialConfig.trialCap}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Licencias activas</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0E7C5B]">
            {activeCount}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Ventas tienda</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatSoles(totalStoreSales)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Pendientes QR</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            {pendingQrCount}
          </div>
        </div>
      </div>

      {/* Firebase Cloud Sync Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <Cloud className="w-4 h-4 text-[#0E7C5B] shrink-0" />
            Nube Firebase ({cloudProjectId})
          </div>
          <div className="text-xs text-slate-500 mt-0.5 truncate">
            {cloudEmail
              ? `Conectado como ${cloudEmail} · tus datos sobreviven reinstalaciones.`
              : 'Conecta tu cuenta Google para guardar y recuperar tiendas, productos y ventas.'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!cloudEmail ? (
            <button
              type="button"
              disabled={cloudBusy}
              onClick={onCloudSignIn}
              className="px-3 py-1.5 rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
            >
              {cloudBusy ? 'Conectando...' : 'Conectar Google'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={cloudBusy || !inspectedStore}
                onClick={onCloudPush}
                className="px-3 py-1.5 rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                {cloudBusy ? 'Sincronizando...' : 'Subir datos'}
              </button>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={onCloudPull}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Recuperar
              </button>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={onCloudSignOut}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-800"
                title="Cerrar sesión en la nube"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* License Live Toggle Bar */}
      {inspectedStore && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              {inspectedStore.licenseStatus === 'active' ? (
                <ShieldCheck className="w-4 h-4 text-[#0E7C5B]" />
              ) : (
                <Lock className="w-4 h-4 text-[#B91C1C]" />
              )}
              Licencia de {inspectedStore.name} ({inspectedStore.code})
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Estado:{' '}
              <span
                className={`font-medium ${
                  inspectedStore.licenseStatus === 'active'
                    ? 'text-[#0E7C5B]'
                    : inspectedStore.licenseStatus === 'expired'
                    ? 'text-[#B45309]'
                    : 'text-[#B91C1C]'
                }`}
              >
                {inspectedStore.licenseStatus}
              </span>{' '}
              · Plan: {inspectedStore.licensePlan} · Sesión:{' '}
              {session ? session.role : 'sin iniciar'}
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['active', 'suspended', 'expired'] as LicenseStatus[]).map((st) => (
              <button
                key={st}
                onClick={() => onUpdateLicense(inspectedStore.id, st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inspectedStore.licenseStatus === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'active' ? 'Activar' : st === 'suspended' ? 'Suspender' : 'Expirar'}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Firestore JSON Inspector */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900">
            Inspector Firestore en vivo
          </div>
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'store', label: 'stores' },
                { id: 'employees', label: 'employees' },
                { id: 'shifts', label: 'shifts' },
                { id: 'sales', label: 'sales' },
                { id: 'catalog', label: 'catalog' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setCollectionView(tab.id)}
                className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors ${
                  collectionView === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <pre className="p-4 bg-[#0F172A] text-slate-100 font-mono text-[11.5px] leading-relaxed overflow-x-auto max-h-[300px] slim-scroll">
          {jsonPayload}
        </pre>
      </div>

      {/* Direct links to Kotlin files & Admin Panel */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          onClick={() => onOpenCodeTab('app/src/main/java/pe/vozcaja/pos/core/security/PinHasher.kt')}
          className="text-left p-3.5 bg-white border border-slate-200 hover:border-slate-300 rounded-xl transition-colors group"
        >
          <div className="text-xs font-semibold text-slate-900 flex items-center justify-between">
            PinHasher.kt
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-900 transition-colors" />
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            PBKDF2-SHA256 con sal aleatoria
          </div>
        </button>

        <button
          onClick={() => onOpenCodeTab('firestore.rules')}
          className="text-left p-3.5 bg-white border border-slate-200 hover:border-slate-300 rounded-xl transition-colors group"
        >
          <div className="text-xs font-semibold text-slate-900 flex items-center justify-between">
            firestore.rules
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-900 transition-colors" />
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            trialCap 100 y bloqueo de licencia
          </div>
        </button>

        <button
          onClick={onOpenAdminTab}
          className="text-left p-3.5 bg-white border border-slate-200 hover:border-slate-300 rounded-xl transition-colors group"
        >
          <div className="text-xs font-semibold text-slate-900 flex items-center justify-between">
            Panel admin
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-900 transition-colors" />
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Gestiona {stores.length} tiendas registradas
          </div>
        </button>
      </div>
    </div>
  );
}
