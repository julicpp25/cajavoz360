import { initializeApp } from 'firebase/app';
import {
  deleteUser,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  CatalogItemDoc,
  EmployeeDoc,
  ExpenseCategory,
  ExpenseDoc,
  ExpensePaymentSource,
  SaleDoc,
  ShiftDoc,
  StoreDoc,
} from './types/pos';
import { deriveAuthPassword, hashPin, isValidPinFormat } from './utils/pinHash';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutCloud(): Promise<void> {
  await signOut(auth);
}

function sanitizeDocId(raw: string): string {
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed)) {
    return trimmed;
  }
  const cleaned = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100);
  return cleaned || `id_${Date.now()}`;
}

function toIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export interface CloudWorkspaceData {
  stores: StoreDoc[];
  employees: EmployeeDoc[];
  shifts: ShiftDoc[];
  sales: SaleDoc[];
  expenses: ExpenseDoc[];
  catalog: CatalogItemDoc[];
}

export async function fetchOwnerCloudData(uid: string): Promise<CloudWorkspaceData> {
  const storesPath = 'stores';
  try {
    const storesSnap = await getDocs(
      query(collection(db, storesPath), where('ownerUid', '==', uid), limit(20))
    );
    const seenIds = new Set<string>();
    const rawDocs = [...storesSnap.docs];
    rawDocs.forEach((d) => seenIds.add(d.id));

    const currentEmail = auth.currentUser?.email?.trim().toLowerCase();
    const isAdminEmail =
      currentEmail === 'juliocporrasp1985@gmail.com' && Boolean(auth.currentUser?.emailVerified);
    if (isAdminEmail && currentEmail) {
      const byEmailSnap = await getDocs(
        query(collection(db, storesPath), where('ownerEmail', '==', currentEmail), limit(20))
      ).catch(() => null);
      byEmailSnap?.docs.forEach((d) => {
        if (!seenIds.has(d.id)) {
          seenIds.add(d.id);
          rawDocs.push(d);
        }
      });
    }

    const stores: StoreDoc[] = [];
    const employees: EmployeeDoc[] = [];
    const shifts: ShiftDoc[] = [];
    const sales: SaleDoc[] = [];
    const expenses: ExpenseDoc[] = [];
    const catalog: CatalogItemDoc[] = [];

    for (const sDoc of rawDocs) {
      const d = sDoc.data();
      const storeId = sDoc.id;
      stores.push({
        id: storeId,
        code: String(d.code ?? ''),
        name: String(d.name ?? ''),
        category: String(d.category ?? 'Alimentos y bebidas'),
        subCategory: d.subCategory ? String(d.subCategory) : undefined,
        rubricId: d.rubricId ? String(d.rubricId) : undefined,
        accentColor: d.accentColor ? String(d.accentColor) : undefined,
        ownerEmail: String(d.ownerEmail ?? ''),
        whatsapp: String(d.whatsapp ?? ''),
        pinHash: String(d.pinHash ?? ''),
        licenseStatus: (d.licenseStatus as StoreDoc['licenseStatus']) ?? 'active',
        licensePlan: (d.licensePlan as StoreDoc['licensePlan']) ?? 'free_trial',
        isAdminBlocked: Boolean(d.isAdminBlocked),
        trialCapSnapshot: 100,
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      });

      const [empSnap, shiftSnap, saleSnap, expSnap, catSnap] = await Promise.all([
        getDocs(query(collection(db, `stores/${storeId}/employees`), limit(100))),
        getDocs(query(collection(db, `stores/${storeId}/shifts`), limit(100))),
        getDocs(query(collection(db, `stores/${storeId}/sales`), limit(200))),
        getDocs(query(collection(db, `stores/${storeId}/expenses`), limit(200))),
        getDocs(query(collection(db, `stores/${storeId}/catalog`), limit(200))),
      ]);

      empSnap.forEach((e) => {
        const ed = e.data();
        employees.push({
          id: e.id,
          storeId,
          name: String(ed.name ?? ''),
          role: ed.role ? String(ed.role) : 'Cajero',
          staffUid: ed.staffUid ? String(ed.staffUid) : undefined,
          staffEmail: ed.staffEmail ? String(ed.staffEmail) : undefined,
          pinHash: String(ed.pinHash ?? ''),
          active: Boolean(ed.active ?? true),
          createdAt: toIso(ed.createdAt),
          updatedAt: ed.updatedAt ? toIso(ed.updatedAt) : undefined,
        });
      });

      shiftSnap.forEach((sh) => {
        const sd = sh.data();
        shifts.push({
          id: sh.id,
          storeId,
          employeeId: String(sd.employeeId ?? ''),
          employeeName: String(sd.employeeName ?? ''),
          openedAt: toIso(sd.openedAt),
          closedAt: sd.closedAt ? toIso(sd.closedAt) : null,
          totalSales: Number(sd.totalSales ?? 0),
          saleCount: Number(sd.saleCount ?? 0),
          totalExpenses: Number(sd.totalExpenses ?? 0),
          expenseCount: Number(sd.expenseCount ?? 0),
          sentWhatsapp: Boolean(sd.sentWhatsapp),
          closedWithoutWhatsapp: Boolean(sd.closedWithoutWhatsapp),
        });
      });

      saleSnap.forEach((sa) => {
        const sd = sa.data();
        sales.push({
          id: sa.id,
          storeId,
          rawVoiceText: String(sd.rawVoiceText ?? ''),
          itemName: String(sd.itemName ?? ''),
          amount: Number(sd.amount ?? 0),
          employeeId: String(sd.employeeId ?? ''),
          employeeName: String(sd.employeeName ?? ''),
          shiftId: String(sd.shiftId ?? ''),
          barcode: sd.barcode ? String(sd.barcode) : null,
          note: sd.note ? String(sd.note) : undefined,
          createdAt: toIso(sd.createdAt),
        });
      });

      expSnap.forEach((ex) => {
        const ed = ex.data();
        const rawCat = String(ed.category ?? 'Otros');
        const category: ExpenseCategory =
          rawCat === 'Mercadería' || rawCat === 'Personal' || rawCat === 'Servicios' || rawCat === 'Otros'
            ? rawCat
            : 'Otros';
        const paymentSource: ExpensePaymentSource = ed.paymentSource === 'externo' ? 'externo' : 'caja';
        expenses.push({
          id: ex.id,
          storeId,
          description: String(ed.description ?? ''),
          amount: Number(ed.amount ?? 0),
          category,
          paymentSource,
          employeeId: String(ed.employeeId ?? ''),
          employeeName: String(ed.employeeName ?? ''),
          shiftId: String(ed.shiftId ?? ''),
          rawVoiceText: ed.rawVoiceText ? String(ed.rawVoiceText) : undefined,
          note: ed.note ? String(ed.note) : undefined,
          createdAt: toIso(ed.createdAt),
        });
      });

      catSnap.forEach((ca) => {
        const cd = ca.data();
        catalog.push({
          id: ca.id,
          storeId,
          name: String(cd.name ?? ''),
          normalizedKey: String(cd.normalizedKey ?? ca.id),
          barcode: String(cd.barcode ?? ''),
          referencePrice: Number(cd.referencePrice ?? 0),
          note: cd.note ? String(cd.note) : undefined,
          trackStock: Boolean(cd.trackStock),
          stock: typeof cd.stock === 'number' ? cd.stock : undefined,
          lowStockThreshold: typeof cd.lowStockThreshold === 'number' ? cd.lowStockThreshold : 3,
          photoUrl:
            typeof cd.photoUrl === 'string' && cd.photoUrl
              ? cd.photoUrl
              : typeof cd.photoBase64 === 'string' && cd.photoBase64
                ? `data:image/jpeg;base64,${cd.photoBase64}`
                : undefined,
          salesCount: Number(cd.salesCount ?? 0),
          totalRevenue: Number(cd.totalRevenue ?? 0),
          updatedAt: toIso(cd.updatedAt),
        });
      });
    }

    sales.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    expenses.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    shifts.sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime());
    return { stores, employees, shifts, sales, expenses, catalog };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, storesPath);
  }
}

export async function syncStoreToCloud(
  user: User,
  store: StoreDoc,
  storeCatalog: CatalogItemDoc[],
  storeSales: SaleDoc[],
  storeEmployees: EmployeeDoc[],
  storeExpenses: ExpenseDoc[] = []
): Promise<{ syncedCatalog: number; syncedSales: number; syncedEmployees: number; syncedExpenses: number }> {
  const safeStoreId = sanitizeDocId(store.id);
  const storePath = `stores/${safeStoreId}`;
  const ownerEmail = user.email ?? store.ownerEmail;
  try {
    const existingStoreSnap = await getDocFromServer(doc(db, 'stores', safeStoreId)).catch(() => null);
    if (!existingStoreSnap || !existingStoreSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stores', safeStoreId), {
        code: store.code,
        name: store.name.slice(0, 80),
        category: (store.category || 'Alimentos y bebidas').slice(0, 80),
        subCategory: (store.subCategory || '').slice(0, 80),
        rubricId: (store.rubricId || 'food_retail').slice(0, 64),
        accentColor: (store.accentColor || '#0E7C5B').slice(0, 16),
        ownerUid: user.uid,
        ownerEmail,
        whatsapp: (store.whatsapp || '').slice(0, 24),
        pinHash: store.pinHash,
        licenseStatus: 'active',
        licensePlan: 'free_trial',
        isAdminBlocked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'storeCodes', store.code), {
        storeId: safeStoreId,
        active: true,
      });
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'stores', safeStoreId), {
        name: store.name.slice(0, 80),
        whatsapp: (store.whatsapp || '').slice(0, 24),
        category: (store.category || 'Alimentos y bebidas').slice(0, 80),
        subCategory: (store.subCategory || '').slice(0, 80),
        rubricId: (store.rubricId || 'food_retail').slice(0, 64),
        accentColor: (store.accentColor || '#0E7C5B').slice(0, 16),
        pinHash: store.pinHash,
        updatedAt: serverTimestamp(),
      });
    }

    let syncedCatalog = 0;
    for (const item of storeCatalog.slice(0, 100)) {
      const itemId = sanitizeDocId(item.id || item.normalizedKey);
      const boundedPhoto =
        item.photoUrl && item.photoUrl.length <= 120000 ? item.photoUrl : null;
      await setDoc(doc(db, `stores/${safeStoreId}/catalog`, itemId), {
        name: item.name.slice(0, 120),
        normalizedKey: item.normalizedKey.slice(0, 120),
        barcode: (item.barcode || '').slice(0, 64),
        referencePrice: Math.max(0.01, Math.min(99999, item.referencePrice)),
        note: (item.note || '').slice(0, 160),
        trackStock: Boolean(item.trackStock),
        stock: item.trackStock ? Math.max(0, Math.round(item.stock ?? 0)) : 0,
        lowStockThreshold: Math.max(0, Math.round(item.lowStockThreshold ?? 3)),
        photoUrl: boundedPhoto,
        salesCount: Math.max(0, Math.round(item.salesCount ?? 0)),
        totalRevenue: Math.max(0, Number(item.totalRevenue ?? 0)),
        updatedAt: serverTimestamp(),
      });
      syncedCatalog++;
    }

    let syncedEmployees = 0;
    for (const emp of storeEmployees.slice(0, 50)) {
      const empId = sanitizeDocId(emp.id);
      const roleVal = (emp.role || 'Cajero').slice(0, 60);
      const existingEmp = await getDocFromServer(doc(db, `stores/${safeStoreId}/employees`, empId)).catch(() => null);
      if (existingEmp && existingEmp.exists()) {
        await updateDoc(doc(db, `stores/${safeStoreId}/employees`, empId), {
          name: emp.name.slice(0, 80),
          role: roleVal,
          pinHash: emp.pinHash,
          active: Boolean(emp.active),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, `stores/${safeStoreId}/employees`, empId), {
          name: emp.name.slice(0, 80),
          role: roleVal,
          pinHash: emp.pinHash,
          active: Boolean(emp.active),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      syncedEmployees++;
    }

    let syncedSales = 0;
    for (const sale of storeSales.slice(0, 50)) {
      const saleId = sanitizeDocId(sale.id);
      const saleRef = doc(db, `stores/${safeStoreId}/sales`, saleId);
      const existingSale = await getDocFromServer(saleRef).catch(() => null);
      const cleanItem = sale.itemName.slice(0, 120);
      const safeAmount = Math.max(0.01, Math.min(99999, sale.amount));
      const cleanNote = sale.note ? sale.note.slice(0, 160) : null;
      if (!existingSale || !existingSale.exists()) {
        await setDoc(saleRef, {
          rawVoiceText: (sale.rawVoiceText || sale.itemName).slice(0, 240),
          itemName: cleanItem,
          amount: safeAmount,
          employeeId: sanitizeDocId(sale.employeeId || 'owner'),
          employeeName: (sale.employeeName || 'Dueño').slice(0, 80),
          shiftId: sanitizeDocId(sale.shiftId || 'owner_shift'),
          barcode: sale.barcode ? sale.barcode.slice(0, 64) : null,
          note: cleanNote,
          createdAt: serverTimestamp(),
        });
        syncedSales++;
      } else {
        const remote = existingSale.data();
        if (
          remote.itemName !== cleanItem ||
          remote.amount !== safeAmount ||
          (remote.note ?? null) !== cleanNote
        ) {
          await updateDoc(saleRef, {
            itemName: cleanItem,
            amount: safeAmount,
            note: cleanNote,
          });
          syncedSales++;
        }
      }
    }

    let syncedExpenses = 0;
    for (const expense of storeExpenses.slice(0, 50)) {
      const expId = sanitizeDocId(expense.id);
      const existingExp = await getDocFromServer(doc(db, `stores/${safeStoreId}/expenses`, expId)).catch(() => null);
      if (!existingExp || !existingExp.exists()) {
        const cleanDesc = (expense.description || '').trim().slice(0, 160) || 'Egreso';
        const validCat: ExpenseCategory =
          expense.category === 'Mercadería' ||
          expense.category === 'Personal' ||
          expense.category === 'Servicios' ||
          expense.category === 'Otros'
            ? expense.category
            : 'Otros';
        const validSource: ExpensePaymentSource =
          expense.paymentSource === 'externo' ? 'externo' : 'caja';
        const numericAmount = Number(expense.amount);
        const safeAmount = Number.isFinite(numericAmount)
          ? Math.max(0.01, Math.min(999999, numericAmount))
          : 0.01;
        await setDoc(doc(db, `stores/${safeStoreId}/expenses`, expId), {
          description: cleanDesc,
          amount: safeAmount,
          category: validCat,
          paymentSource: validSource,
          employeeId: sanitizeDocId(expense.employeeId || 'owner'),
          employeeName: (expense.employeeName || 'Dueño').trim().slice(0, 80) || 'Dueño',
          shiftId: sanitizeDocId(expense.shiftId || 'owner_shift'),
          note: expense.note?.trim() ? expense.note.trim().slice(0, 160) : null,
          rawVoiceText: expense.rawVoiceText?.trim()
            ? expense.rawVoiceText.trim().slice(0, 240)
            : null,
          createdAt: serverTimestamp(),
        });
        syncedExpenses++;
      }
    }

    return { syncedCatalog, syncedSales, syncedEmployees, syncedExpenses };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, storePath);
  }
}

export async function updateCloudSale(
  storeId: string,
  saleId: string,
  patch: { itemName: string; amount: number; note?: string | null }
): Promise<void> {
  const safeStoreId = sanitizeDocId(storeId);
  const safeSaleId = sanitizeDocId(saleId);
  const path = `stores/${safeStoreId}/sales/${safeSaleId}`;
  const cleanName = patch.itemName.trim().slice(0, 120);
  const numericAmount = Number(patch.amount);
  if (!cleanName || !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount >= 100000) {
    throw new Error('Ingresa un detalle válido y un monto mayor a 0 y menor a S/ 100,000.');
  }
  const cleanNote = patch.note?.trim() ? patch.note.trim().slice(0, 160) : null;
  try {
    await updateDoc(doc(db, path), {
      itemName: cleanName,
      amount: numericAmount,
      note: cleanNote,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudSale(storeId: string, saleId: string): Promise<void> {
  const path = `stores/${sanitizeDocId(storeId)}/sales/${sanitizeDocId(saleId)}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCloudExpense(storeId: string, expenseId: string): Promise<void> {
  const path = `stores/${sanitizeDocId(storeId)}/expenses/${sanitizeDocId(expenseId)}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCloudCatalogItem(storeId: string, itemId: string): Promise<void> {
  const path = `stores/${sanitizeDocId(storeId)}/catalog/${sanitizeDocId(itemId)}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function wipeAllCloudStores(user: User): Promise<number> {
  const storesPath = 'stores';
  try {
    const isAdminEmail =
      user.email?.trim().toLowerCase() === 'juliocporrasp1985@gmail.com' &&
      user.emailVerified;
    const storesQuery = isAdminEmail
      ? query(collection(db, storesPath), limit(200))
      : query(collection(db, storesPath), where('ownerUid', '==', user.uid), limit(100));
    const storesSnap = await getDocs(storesQuery);
    let deletedCount = 0;

    const computeLookupId = async (code: string, name: string): Promise<string | null> => {
      if (!code || !name || typeof crypto === 'undefined' || !crypto.subtle) return null;
      const normName = name
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const raw = `${code.trim().toUpperCase()}:${normName}`;
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    };

    for (const storeDoc of storesSnap.docs) {
      const storeId = storeDoc.id;
      const storeData = storeDoc.data();
      const storeCode = typeof storeData.code === 'string' ? storeData.code : '';
      const subCollections = ['employees', 'staff', 'shifts', 'sales', 'expenses', 'catalog'] as const;

      for (const sub of subCollections) {
        const subSnap = await getDocs(
          query(collection(db, `stores/${storeId}/${sub}`), limit(500))
        );
        for (const child of subSnap.docs) {
          if (sub === 'employees' && storeCode) {
            const empName = typeof child.data().name === 'string' ? child.data().name : '';
            const lookupId = await computeLookupId(storeCode, empName);
            if (lookupId) {
              await deleteDoc(doc(db, 'staffLookup', lookupId)).catch(() => undefined);
            }
          }
          await deleteDoc(child.ref);
        }
      }

      if (storeCode) {
        await deleteDoc(doc(db, 'storeCodes', storeCode)).catch(() => undefined);
      }
      await deleteDoc(storeDoc.ref);
      deletedCount++;
    }

    if (isAdminEmail) {
      const strayCodesSnap = await getDocs(query(collection(db, 'storeCodes'), limit(200))).catch(
        () => null
      );
      if (strayCodesSnap) {
        for (const codeDoc of strayCodesSnap.docs) {
          await deleteDoc(codeDoc.ref).catch(() => undefined);
        }
      }
      await setDoc(
        doc(db, 'config', 'trial'),
        {
          trialCap: 100,
          registeredTrialCount: 0,
          supportWhatsapp: '51987654321',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => undefined);
    }

    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, storesPath);
  }
}

export async function resetOwnerCredentialsAndPin(
  user: User,
  newPin: string
): Promise<{ updatedStores: number; newPinHash: string }> {
  const email = user.email?.trim().toLowerCase();
  if (!email) {
    throw new Error('Tu sesión de nube no tiene un correo asociado.');
  }
  if (!isValidPinFormat(newPin)) {
    throw new Error('El nuevo PIN debe tener entre 4 y 6 dígitos numéricos.');
  }

  const [authPassword, newPinHash] = await Promise.all([
    deriveAuthPassword(email, newPin),
    hashPin(newPin),
  ]);

  const ensureRecentGoogle = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await reauthenticateWithPopup(user, provider);
  };

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  if (hasPasswordProvider) {
    try {
      await updatePassword(user, authPassword);
    } catch {
      await ensureRecentGoogle();
      await updatePassword(user, authPassword);
    }
  } else {
    const cred = EmailAuthProvider.credential(email, authPassword);
    try {
      await linkWithCredential(user, cred);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('provider-already-linked')) {
        await updatePassword(user, authPassword);
      } else {
        await ensureRecentGoogle();
        try {
          await linkWithCredential(user, cred);
        } catch (retryErr) {
          const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          if (retryMsg.includes('provider-already-linked')) {
            await updatePassword(user, authPassword);
          } else {
            throw retryErr;
          }
        }
      }
    }
  }

  const storesPath = 'stores';
  try {
    const seen = new Set<string>();
    const docsToUpdate = [];
    const byUid = await getDocs(
      query(collection(db, storesPath), where('ownerUid', '==', user.uid), limit(20))
    );
    for (const d of byUid.docs) {
      seen.add(d.id);
      docsToUpdate.push(d);
    }

    if (user.emailVerified) {
      const byEmail = await getDocs(
        query(collection(db, storesPath), where('ownerEmail', '==', email), limit(20))
      ).catch(() => null);
      byEmail?.docs.forEach((d) => {
        if (!seen.has(d.id)) {
          seen.add(d.id);
          docsToUpdate.push(d);
        }
      });
    }

    let updatedStores = 0;
    for (const storeDoc of docsToUpdate) {
      await updateDoc(storeDoc.ref, {
        ownerUid: user.uid,
        pinHash: newPinHash,
        updatedAt: serverTimestamp(),
      });
      updatedStores++;
    }

    return { updatedStores, newPinHash };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, storesPath);
  }
}

export async function releaseCloudAuthAccount(): Promise<void> {
  const current = auth.currentUser;
  if (!current) return;
  try {
    await deleteUser(current);
  } catch {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await reauthenticateWithPopup(current, provider);
    await deleteUser(current);
  }
}

export async function fullResetFirebaseAndAuth(user: User): Promise<number> {
  const deleted = await wipeAllCloudStores(user);
  await releaseCloudAuthAccount();
  return deleted;
}

export async function sendOwnerPinResetEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) {
    throw new Error('Ingresa un correo válido para enviar la recuperación.');
  }
  await sendPasswordResetEmail(auth, normalized);
}

export async function sendOwnerVerificationEmailIfNeeded(user?: User | null): Promise<boolean> {
  const target = user ?? auth.currentUser;
  if (!target || target.emailVerified) return false;
  await sendEmailVerification(target);
  return true;
}

