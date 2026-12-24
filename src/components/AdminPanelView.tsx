import { useMemo, useState } from 'react';
import { Pencil, Search, ShieldOff, Trash2, Users, X } from 'lucide-react';
import type {
  EmployeeDoc,
  LicensePlan,
  LicenseStatus,
  SaleDoc,
  StoreDoc,
  TrialConfigDoc,
} from '../types/pos';
import { formatSoles } from '../utils/voiceParser';

interface AdminPanelViewProps {
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  sales: SaleDoc[];
  trialConfig: TrialConfigDoc;
  onUpdateStore: (
    storeId: string,
    patch: Partial<Pick<StoreDoc, 'name' | 'whatsapp' | 'licenseStatus' | 'licensePlan' | 'isAdminBlocked'>>
  ) => void;
  onToggleEmployeeActive: (employeeId: string, active: boolean) => void;
  onDeleteEmployee: (employeeId: string) => void;
  onDeleteStore: (storeId: string) => void;
  onDeleteAllStores: () => void;
  onUpdateTrialCap: (nextCap: number) => void;
}

type FilterMode = 'all' | 'free_trial' | 'free' | 'active' | 'suspended' | 'expired';

export function AdminPanelView({
  stores,
  employees,
  sales,
  trialConfig,
  onUpdateStore,
  onToggleEmployeeActive,
  onDeleteEmployee,
  onDeleteStore,
  onDeleteAllStores,
  onUpdateTrialCap,
}: AdminPanelViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');
  const [editingStore, setEditingStore] = useState<StoreDoc | null>(null);
  const [employeesDrawerStore, setEmployeesDrawerStore] = useState<StoreDoc | null>(null);
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState<string | null>(null);
  const [confirmDeleteStore, setConfirmDeleteStore] = useState<StoreDoc | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  // Edit modal drafts
  const [editName, setEditName] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editPlan, setEditPlan] = useState<LicensePlan>('free_trial');
  const [editStatus, setEditStatus] = useState<LicenseStatus>('active');
  const [capDraft, setCapDraft] = useState(String(trialConfig.trialCap));

  const freeTrialCount = useMemo(
    () => stores.filter((s) => s.licensePlan === 'free_trial').length,
    [stores]
  );

  const filteredStores = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stores.filter((s) => {
      if (filter === 'free_trial' && s.licensePlan !== 'free_trial') return false;
      if (filter === 'free' && s.licensePlan !== 'free') return false;
      if (filter === 'active' && s.licenseStatus !== 'active') return false;
      if (filter === 'suspended' && s.licenseStatus !== 'suspended') return false;
      if (filter === 'expired' && s.licenseStatus !== 'expired') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.ownerEmail.toLowerCase().includes(q) ||
        s.whatsapp.toLowerCase().includes(q)
      );
    });
  }, [filter, search, stores]);

  function openEditModal(store: StoreDoc) {
    setEditingStore(store);
    setEditName(store.name);
    setEditWhatsapp(store.whatsapp);
    setEditPlan(store.licensePlan);
    setEditStatus(store.licenseStatus);
  }

  function saveEditModal(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStore) return;
    onUpdateStore(editingStore.id, {
      name: editName.trim() || editingStore.name,
      whatsapp: editWhatsapp.trim() || editingStore.whatsapp,
      licensePlan: editPlan,
      licenseStatus: editStatus,
      isAdminBlocked: editStatus !== 'active',
    });
    setEditingStore(null);
  }

  const drawerEmployees = useMemo(() => {
    if (!employeesDrawerStore) return [];
    return employees.filter((e) => e.storeId === employeesDrawerStore.id);
  }, [employees, employeesDrawerStore]);

  return (
    <div className="space-y-6">
      {/* Header + trialCap config */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Panel administrativo de tiendas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Rol requerido en Firestore:{' '}
            <span className="font-mono text-slate-800">admins/{'{uid}'}.role == "superadmin"</span>.
            Los cambios se reflejan de inmediato en el simulador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {stores.length > 0 && (
            !confirmDeleteAll ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(true)}
                className="px-3 py-2 text-xs font-medium text-[#B91C1C] bg-white border border-red-200 hover:bg-red-50 rounded-xl flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Borrar todos
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-white border border-red-200 rounded-xl px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAllStores();
                    setConfirmDeleteAll(false);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-red-800 rounded-md whitespace-nowrap"
                >
                  Confirmar borrar ({stores.length})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(false)}
                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                >
                  Cancelar
                </button>
              </div>
            )
          )}
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2">
            <span className="text-xs text-slate-600 whitespace-nowrap">Límite trialCap:</span>
            <input
              type="number"
              min={1}
              max={1000}
              value={capDraft}
              onChange={(e) => setCapDraft(e.target.value)}
              className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 rounded-md tabular-nums text-center"
            />
            <button
              onClick={() => {
                const n = parseInt(capDraft, 10);
                if (Number.isFinite(n) && n >= 1) onUpdateTrialCap(n);
              }}
              className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
            >
              Aplicar
            </button>
          </div>
        </div>
      </div>

      {/* Cupo progress + metrics */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-6 text-xs">
          <div>
            <div className="text-slate-500">Registradas</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {stores.length}
            </div>
          </div>
          <div>
            <div className="text-slate-500">En free_trial</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {freeTrialCount}/{trialConfig.trialCap}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Activas</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#0E7C5B]">
              {stores.filter((s) => s.licenseStatus === 'active').length}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Suspendidas / exp.</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#B91C1C]">
              {stores.filter((s) => s.licenseStatus !== 'active').length}
            </div>
          </div>
        </div>

        <div className="sm:w-56">
          <div className="flex justify-between text-[11px] text-slate-500 mb-1">
            <span>Capacidad de prueba</span>
            <span className="font-mono tabular-nums">
              {Math.round((freeTrialCount / Math.max(1, trialConfig.trialCap)) * 100)}%
            </span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0E7C5B] rounded-full transition-all"
              style={{
                width: `${Math.min(100, (freeTrialCount / Math.max(1, trialConfig.trialCap)) * 100)}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Todas' },
              { id: 'free_trial', label: 'free_trial' },
              { id: 'free', label: 'free' },
              { id: 'active', label: 'Activas' },
              { id: 'suspended', label: 'Suspendidas' },
              { id: 'expired', label: 'Expiradas' },
            ] as { id: FilterMode; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar tienda, código o correo..."
            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0E7C5B]"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Tienda</th>
                <th className="py-2.5 px-3">Dueño / WhatsApp</th>
                <th className="py-2.5 px-3">Plan</th>
                <th className="py-2.5 px-3">Licencia</th>
                <th className="py-2.5 px-3 text-right">Ventas</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredStores.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No se encontraron tiendas con ese filtro.
                  </td>
                </tr>
              ) : (
                filteredStores.map((store) => {
                  const total = sales
                    .filter((s) => s.storeId === store.id)
                    .reduce((acc, s) => acc + s.amount, 0);
                  const empCount = employees.filter(
                    (e) => e.storeId === store.id && e.active
                  ).length;
                  return (
                    <tr key={store.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{store.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {store.code} · {store.category}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-800">{store.ownerEmail}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          +{store.whatsapp}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {store.licensePlan}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            store.licenseStatus === 'active'
                              ? 'text-[#0E7C5B]'
                              : store.licenseStatus === 'expired'
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]'
                          }`}
                        >
                          {store.licenseStatus === 'active'
                            ? 'Activa'
                            : store.licenseStatus === 'expired'
                            ? 'Expirada'
                            : 'Suspendida'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatSoles(total)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() =>
                              onUpdateStore(store.id, {
                                licenseStatus:
                                  store.licenseStatus === 'active' ? 'suspended' : 'active',
                                isAdminBlocked: store.licenseStatus === 'active',
                              })
                            }
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                              store.licenseStatus === 'active'
                                ? 'border-slate-200 text-slate-700 hover:bg-red-50 hover:text-[#B91C1C] hover:border-red-200'
                                : 'border-[#0E7C5B] text-[#0E7C5B] hover:bg-[#ECF7F3]'
                            }`}
                          >
                            {store.licenseStatus === 'active' ? 'Suspender' : 'Activar'}
                          </button>

                          <button
                            onClick={() => setEmployeesDrawerStore(store)}
                            title="Ver y revocar colaboradores"
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1 text-[11px]"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span className="tabular-nums">{empCount}</span>
                          </button>

                          <button
                            onClick={() => openEditModal(store)}
                            title="Editar tienda y plan"
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => setConfirmDeleteStore(store)}
                            title="Eliminar tienda"
                            className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-[#B91C1C] hover:border-red-200"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Store / License Modal */}
      {editingStore && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={saveEditModal}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Editar {editingStore.code}
              </h3>
              <button
                type="button"
                onClick={() => setEditingStore(null)}
                className="p-1 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Nombre</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">WhatsApp</label>
              <input
                type="text"
                value={editWhatsapp}
                onChange={(e) => setEditWhatsapp(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Plan</label>
                <select
                  value={editPlan}
                  onChange={(e) => setEditPlan(e.target.value as LicensePlan)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="free_trial">free_trial</option>
                  <option value="free">free</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Estado</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as LicenseStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="active">active</option>
                  <option value="suspended">suspended</option>
                  <option value="expired">expired</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingStore(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0E7C5B] hover:bg-[#0B6549] rounded-lg"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Employees Revocation Drawer */}
      {employeesDrawerStore && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Colaboradores · {employeesDrawerStore.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Revoca accesos inmediatamente sin borrar el historial de turnos.
                </p>
              </div>
              <button
                onClick={() => setEmployeesDrawerStore(null)}
                className="p-1 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {drawerEmployees.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No hay colaboradores registrados en esta tienda.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {drawerEmployees.map((emp) => (
                  <div key={emp.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{emp.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {emp.role || 'Cajero'} · {emp.active ? 'Habilitado' : 'Acceso revocado'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onToggleEmployeeActive(emp.id, !emp.active)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1 ${
                          emp.active
                            ? 'bg-red-50 text-[#B91C1C] hover:bg-red-100'
                            : 'bg-[#ECF7F3] text-[#0E7C5B] hover:bg-emerald-100'
                        }`}
                      >
                        <ShieldOff className="w-3.5 h-3.5" />
                        {emp.active ? 'Revocar' : 'Reactivar'}
                      </button>
                      {confirmDeleteEmpId === emp.id ? (
                        <button
                          onClick={() => {
                            onDeleteEmployee(emp.id);
                            setConfirmDeleteEmpId(null);
                          }}
                          title="Sus ventas históricas permanecerán intactas"
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#B91C1C] text-white hover:bg-red-800"
                        >
                          Confirmar
                        </button>
                      ) : (
                        <button
                          onClick={() => setConfirmDeleteEmpId(emp.id)}
                          title="Eliminar colaborador (mantiene ventas históricas)"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-[#B91C1C]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteStore && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Eliminar {confirmDeleteStore.name}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Se revocará el código <span className="font-mono">{confirmDeleteStore.code}</span> y
              se eliminará el registro de la tienda en este entorno.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmDeleteStore(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  onDeleteStore(confirmDeleteStore.id);
                  setConfirmDeleteStore(null);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-red-800 rounded-lg"
              >
                Eliminar tienda
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
