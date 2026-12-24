import { useState } from 'react';
import { ArrowRight, CheckCircle2, KeyRound, ShieldAlert, XCircle } from 'lucide-react';
import { hashPin, isValidPinFormat, verifyPin } from '../utils/pinHash';

interface SecuritySchemaViewProps {
  trialCap: number;
  registeredTrialCount: number;
  onOpenRulesFile: () => void;
}

const PIN_HASH_REGEX = /^pbkdf2\$[0-9]{5,7}\$[0-9a-f]{32}\$[0-9a-f]{64}$/;

const SCHEMA_ROWS = [
  {
    collection: 'stores/{storeId}',
    fields: 'code, name, ownerUid, ownerEmail, whatsapp, pinHash, licenseStatus, licensePlan, isAdminBlocked, createdAt, updatedAt',
    access: 'Lectura dueño o superadmin · Create exige trialCap y sin campo pin plano',
  },
  {
    collection: 'storeCodes/{code}',
    fields: 'storeId, active',
    access: 'Resuelve codigoTienda único antes de autenticar turno del colaborador',
  },
  {
    collection: 'staffLookup/{lookupId}',
    fields: 'storeId, storeCode, employeeId, staffEmail, active',
    access: 'Índice SHA-256 sin listar · Permite autenticar al colaborador en Firebase Auth',
  },
  {
    collection: 'stores/{storeId}/staff/{staffUid}',
    fields: 'employeeId, role, active, updatedAt',
    access: 'Control RBAC real en servidor para ventas/turnos sin errores de permisos',
  },
  {
    collection: 'stores/{storeId}/employees/{empId}',
    fields: 'name, role, staffUid, staffEmail, pinHash, active, createdAt, updatedAt',
    access: 'Edición, cambio de PIN y baja por dueño · Al eliminar NO borra ventas ni turnos',
  },
  {
    collection: 'stores/{storeId}/shifts/{shiftId}',
    fields: 'employeeId, employeeName, openedAt, closedAt, totalSales, saleCount, sentWhatsapp',
    access: 'Exige storeHasActiveLicense() para abrir y actualizar turno',
  },
  {
    collection: 'stores/{storeId}/sales/{saleId}',
    fields: 'rawVoiceText, itemName, amount, employeeId, shiftId, barcode, createdAt',
    access: 'Bloquea create si licenseStatus != "active" o isAdminBlocked == true',
  },
  {
    collection: 'stores/{storeId}/catalog/{itemId}',
    fields: 'name, normalizedKey, barcode, referencePrice, updatedAt',
    access: 'Fase 2: ítems estructurados con código de barras/QR',
  },
  {
    collection: 'config/trial',
    fields: 'trialCap (100), registeredTrialCount, supportWhatsapp, updatedAt',
    access: 'Incremento atómico +1 en transacción al registrar tienda free_trial',
  },
  {
    collection: 'admins/{uid}',
    fields: 'role: "superadmin"',
    access: 'Solo lectura propia · Escritura bloqueada desde cliente',
  },
];

export function SecuritySchemaView({
  trialCap,
  registeredTrialCount,
  onOpenRulesFile,
}: SecuritySchemaViewProps) {
  const [pinInput, setPinInput] = useState('4829');
  const [generatedHash, setGeneratedHash] = useState<string>('');
  const [testPin, setTestPin] = useState('4829');
  const [verifyResult, setVerifyResult] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleGenerate() {
    if (!isValidPinFormat(pinInput)) return;
    setBusy(true);
    try {
      const h = await hashPin(pinInput);
      setGeneratedHash(h);
      setVerifyResult(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    if (!generatedHash || !testPin) return;
    const ok = await verifyPin(testPin, generatedHash);
    setVerifyResult(ok);
  }

  const matchesRuleRegex = generatedHash ? PIN_HASH_REGEX.test(generatedHash) : false;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Esquema Firestore, límite de 100 tiendas y seguridad del PIN
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Estructura optimizada para persistencia offline, bloqueo de ventas por licencia y
            almacenamiento seguro de credenciales mediante PBKDF2WithHmacSHA256 con sal aleatoria.
          </p>
        </div>

        <button
          onClick={onOpenRulesFile}
          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-1.5 whitespace-nowrap"
        >
          Ver firestore.rules completo
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Firestore Collections Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">Colecciones y reglas de acceso</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-5 whitespace-nowrap">Ruta Firestore</th>
                <th className="py-2.5 px-4">Campos principales</th>
                <th className="py-2.5 px-5">Garantía de seguridad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {SCHEMA_ROWS.map((row) => (
                <tr key={row.collection} className="hover:bg-slate-50/70">
                  <td className="py-3 px-5 font-mono text-[11.5px] font-medium text-[#0E7C5B] whitespace-nowrap align-top">
                    {row.collection}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-700 align-top">
                    {row.fields}
                  </td>
                  <td className="py-3 px-5 text-slate-600 align-top">{row.access}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Two-column row: PIN Hash Playground + Trial Cap & Hardening Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Interactive PIN Hash Playground */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#ECF7F3] text-[#0E7C5B] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Probador real de hash PBKDF2-SHA256
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Usa Web Crypto con 100,000 iteraciones y sal aleatoria de 16 bytes — exactamente el
                mismo formato que genera <span className="font-mono">PinHasher.kt</span>.
              </p>
            </div>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                PIN a hashear (4 a 6 dígitos)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                className="w-full px-3 py-2 text-sm font-mono tracking-widest rounded-lg border border-slate-200 focus:outline-none focus:border-[#0E7C5B]"
              />
            </div>
            <button
              onClick={handleGenerate}
              disabled={busy || !isValidPinFormat(pinInput)}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-50 text-white whitespace-nowrap h-[38px]"
            >
              {busy ? 'Generando...' : 'Generar pinHash'}
            </button>
          </div>

          {generatedHash && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div>
                <div className="text-[11px] text-slate-500 mb-1">
                  Valor almacenado en Firestore (<span className="font-mono">pinHash</span>):
                </div>
                <pre className="p-3 rounded-lg bg-[#0F172A] text-emerald-300 font-mono text-[11px] break-all whitespace-pre-wrap">
                  {generatedHash}
                </pre>
                <div className="mt-1.5 text-[11px] flex items-center gap-1.5 text-[#0E7C5B]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Regex firestore.rules:{' '}
                  <span className="font-medium">
                    {matchesRuleRegex ? 'válido (acepta escritura)' : 'rechazado'}
                  </span>
                </div>
              </div>

              <div className="flex items-end gap-2 pt-2 border-t border-slate-100">
                <div className="flex-1">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Probar verificación de PIN
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={testPin}
                    onChange={(e) => setTestPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 text-sm font-mono tracking-widest rounded-lg border border-slate-200"
                  />
                </div>
                <button
                  onClick={handleVerify}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white h-[38px] whitespace-nowrap"
                >
                  Verificar
                </button>
              </div>

              {verifyResult !== null && (
                <div
                  className={`text-xs flex items-center gap-1.5 ${
                    verifyResult ? 'text-[#0E7C5B]' : 'text-[#B91C1C]'
                  }`}
                >
                  {verifyResult ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Coincidencia confirmada en tiempo constante.
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4" />
                      PIN incorrecto. Hash no coincide.
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Trial Cap & Production Hardening Caveats */}
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Control de cupo de 100 tiendas (<span className="font-mono">trialCap</span>)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Al crear una tienda <span className="font-mono">free_trial</span>,{' '}
              <span className="font-mono">FirestoreRepository.registerStore()</span> ejecuta una
              transacción atómica que lee <span className="font-mono">config/trial</span>, verifica{' '}
              <span className="font-mono">registeredTrialCount &lt; trialCap</span> y actualiza el
              contador en +1. Las reglas usan <span className="font-mono">getAfter()</span> para
              impedir registros fuera de la transacción.
            </p>
            <div>
              <div className="flex justify-between text-xs text-slate-600 mb-1.5">
                <span>Uso actual de tiendas de prueba</span>
                <span className="font-mono font-semibold tabular-nums">
                  {registeredTrialCount} / {trialCap}
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0E7C5B] rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, (registeredTrialCount / Math.max(1, trialCap)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldAlert className="w-4 h-4 text-[#B45309]" />
              Recomendación para endurecer producción
            </div>
            <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
              <li>
                Nunca permitas que el dueño modifique{' '}
                <span className="font-mono">licenseStatus</span>,{' '}
                <span className="font-mono">licensePlan</span> o{' '}
                <span className="font-mono">isAdminBlocked</span> (ya bloqueado en{' '}
                <span className="font-mono">firestore.rules</span>).
              </li>
              <li>
                Para validar colaboradores desde teléfonos personales distintos al del dueño sin
                exponer <span className="font-mono">pinHash</span> al cliente, migra el login de
                colaborador a una Cloud Function callable que verifique el hash en servidor y emita
                un Custom Token con <span className="font-mono">storeId</span> y{' '}
                <span className="font-mono">employeeId</span>.
              </li>
              <li>
                Activa Firebase App Check (Play Integrity) y rate limiting antes de abrir el
                registro público fuera de las 100 tiendas de prueba.
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
