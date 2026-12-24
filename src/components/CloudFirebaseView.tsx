import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  KeyRound,
  LogOut,
  RotateCcw,
  Trash2,
  Upload,
  UserX,
} from 'lucide-react';
import type { StoreDoc } from '../types/pos';

interface CloudFeedback {
  type: 'ok' | 'error';
  text: string;
}

interface CloudFirebaseViewProps {
  stores: StoreDoc[];
  inspectedStore: StoreDoc | null;
  cloudEmail: string | null;
  cloudBusy: boolean;
  cloudProjectId: string;
  cloudDatabaseId: string;
  cloudFeedback: CloudFeedback | null;
  onCloudSignIn: () => void;
  onCloudSignOut: () => void;
  onCloudPush: () => void;
  onCloudPull: () => void;
  onCloudResetPin: (newPin: string) => void;
  onCloudWipe: () => void;
  onCloudReleaseAuth: () => void;
  onCloudFullReset: () => void;
  onClearLocalStores: () => void;
}

export function CloudFirebaseView({
  stores,
  inspectedStore,
  cloudEmail,
  cloudBusy,
  cloudProjectId,
  cloudDatabaseId,
  cloudFeedback,
  onCloudSignIn,
  onCloudSignOut,
  onCloudPush,
  onCloudPull,
  onCloudResetPin,
  onCloudWipe,
  onCloudReleaseAuth,
  onCloudFullReset,
  onClearLocalStores,
}: CloudFirebaseViewProps) {
  const [newPin, setNewPin] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmReleaseAuth, setConfirmReleaseAuth] = useState(false);
  const [confirmFullReset, setConfirmFullReset] = useState(false);

  const firestoreConsoleUrl = `https://console.firebase.google.com/project/${cloudProjectId}/firestore/databases/${cloudDatabaseId}/data`;
  const authConsoleUrl = `https://console.firebase.google.com/project/${cloudProjectId}/authentication/users`;

  const pinIsValid = /^\d{4,6}$/.test(newPin.trim());

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Nube Firebase ({cloudProjectId})
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
          Conecta tu cuenta para reiniciar tus claves/PIN en Firebase Auth y Firestore sin perder tu
          tienda, o limpiar negocios y usuarios antiguos.
        </p>
      </div>

      {cloudFeedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
            cloudFeedback.type === 'ok'
              ? 'bg-[#ECF7F3] border-[#0E7C5B]/30 text-[#0B6549]'
              : 'bg-red-50 border-red-200 text-[#B91C1C]'
          }`}
        >
          {cloudFeedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{cloudFeedback.text}</span>
        </div>
      )}

      {/* Main Cloud Connection & Key Reset Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#0E7C5B] shrink-0" />
              {cloudEmail ? `Conectado como ${cloudEmail}` : 'Cuenta Firebase desconectada'}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Base de datos: <span className="font-mono">{cloudDatabaseId}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {stores.length > 0 && (
              <button
                type="button"
                onClick={onClearLocalStores}
                className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 text-slate-500" />
                Limpiar local ({stores.length})
              </button>
            )}

            {!cloudEmail ? (
              <button
                type="button"
                disabled={cloudBusy}
                onClick={onCloudSignIn}
                className="px-4 py-2 rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
              >
                {cloudBusy ? 'Conectando...' : 'Conectar nube'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={cloudBusy || !inspectedStore}
                  onClick={onCloudPush}
                  className="px-3 py-2 rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Subir datos
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={onCloudPull}
                  className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Recuperar
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={onCloudSignOut}
                  className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-800"
                  title="Cerrar sesión en la nube"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Option 1: Reset PIN & Firebase Auth password without losing data */}
        <div className="pt-4 border-t border-slate-100 space-y-2.5">
          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#0E7C5B]" />
            Reiniciar clave / PIN sin borrar tu tienda (recomendado)
          </div>
          <p className="text-xs text-slate-600">
            Si cambiaste de PIN o entraste con Google en la web y ahora el APK rechaza tu correo,
            define aquí un PIN nuevo (4 a 6 dígitos) para sincronizar Firebase Auth y Firestore al
            instante.
          </p>

          {cloudEmail ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!pinIsValid || cloudBusy) return;
                onCloudResetPin(newPin.trim());
                setNewPin('');
              }}
              className="flex flex-wrap items-center gap-2 pt-1"
            >
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Nuevo PIN (ej. 1234)"
                className="w-44 px-3 py-2 text-xs font-mono tracking-widest rounded-lg border border-slate-300 focus:outline-none focus:border-[#0E7C5B]"
              />
              <button
                type="submit"
                disabled={cloudBusy || !pinIsValid}
                className="px-3.5 py-2 rounded-lg bg-[#0E7C5B] hover:bg-[#0B6549] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                {cloudBusy ? 'Sincronizando...' : 'Reiniciar clave y PIN'}
              </button>
            </form>
          ) : (
            <p className="text-[11px] text-slate-500">
              Primero pulsa <strong>Conectar nube</strong> arriba con tu cuenta Google.
            </p>
          )}
        </div>

        {/* Option 2: Full cleanup & reset */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <div className="text-xs font-semibold text-slate-800">
            Limpieza total para empezar desde cero con Correo + PIN
          </div>
          <ol className="text-xs text-slate-600 space-y-1 list-decimal list-inside">
            <li>Pulsa <strong>Conectar nube</strong> arriba e inicia sesión con tu correo.</li>
            <li>
              Usa <strong>Reiniciar todo (Firestore + Auth)</strong> para borrar negocios, códigos
              antiguos y liberar tu correo en un solo paso.
            </li>
          </ol>

          {cloudEmail && (
            <div className="pt-1 flex flex-wrap items-center gap-2">
              {!confirmFullReset ? (
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => {
                    setConfirmWipe(false);
                    setConfirmReleaseAuth(false);
                    setConfirmFullReset(true);
                  }}
                  className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reiniciar todo (Firestore + Auth)
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => {
                      setConfirmFullReset(false);
                      onCloudFullReset();
                    }}
                    className="px-3 py-2 rounded-lg bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    ¿Confirmar reinicio total?
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmFullReset(false)}
                    className="px-2.5 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              )}

              {!confirmWipe ? (
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => {
                    setConfirmReleaseAuth(false);
                    setConfirmFullReset(false);
                    setConfirmWipe(true);
                  }}
                  className="px-3 py-2 rounded-lg border border-red-200 text-[#B91C1C] hover:bg-red-50 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Vaciar Firebase
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => {
                      setConfirmWipe(false);
                      onCloudWipe();
                    }}
                    className="px-3 py-2 rounded-lg bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    ¿Seguro? Sí, vaciar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(false)}
                    className="px-2.5 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              )}

              {!confirmReleaseAuth ? (
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => {
                    setConfirmWipe(false);
                    setConfirmFullReset(false);
                    setConfirmReleaseAuth(true);
                  }}
                  className="px-3 py-2 rounded-lg border border-amber-200 text-amber-800 hover:bg-amber-50 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                >
                  <UserX className="w-3.5 h-3.5" />
                  Liberar correo Auth
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={() => {
                      setConfirmReleaseAuth(false);
                      onCloudReleaseAuth();
                    }}
                    className="px-3 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    Confirmar liberar correo
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReleaseAuth(false)}
                    className="px-2.5 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Direct Firebase Console Links */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <a
          href={firestoreConsoleUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="p-4 bg-white border border-slate-200 hover:border-[#0E7C5B] rounded-xl flex items-center justify-between gap-3 transition-colors group"
        >
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Abrir Firestore en Firebase Console
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Ver o eliminar documentos directamente en la nube
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-[#0E7C5B] shrink-0" />
        </a>

        <a
          href={authConsoleUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="p-4 bg-white border border-slate-200 hover:border-[#0E7C5B] rounded-xl flex items-center justify-between gap-3 transition-colors group"
        >
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Abrir Usuarios Auth en Firebase Console
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Revisar o eliminar correos en Authentication
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-[#0E7C5B] shrink-0" />
        </a>
      </div>
    </div>
  );
}
