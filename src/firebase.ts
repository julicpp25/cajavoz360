import { initializeApp } from 'firebase/app';
import {
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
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
import type { CatalogItemDoc, EmployeeDoc, SaleDoc, ShiftDoc, StoreDoc } from './types/pos';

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
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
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
  catalog: CatalogItemDoc[];
}

export async function fetchOwnerCloudData(uid: string): Promise<CloudWorkspaceData> {
  const storesPath = 'stores';
  try {
    const storesSnap = await getDocs(
      query(collection(db, storesPath), where('ownerUid', '==', uid), limit(20))
    );
    const stores: StoreDoc[] = [];
    const employees: EmployeeDoc[] = [];
    const shifts: ShiftDoc[] = [];
    const sales: SaleDoc[] = [];
    const catalog: CatalogItemDoc[] = [];

    for (const sDoc of storesSnap.docs) {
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

      const [empSnap, shiftSnap, saleSnap, catSnap] = await Promise.all([
        getDocs(query(collection(db, `stores/${storeId}/employees`), limit(100))),
        getDocs(query(collection(db, `stores/${storeId}/shifts`), limit(100))),
        getDocs(query(collection(db, `stores/${storeId}/sales`), limit(200))),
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
    shifts.sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime());
    return { stores, employees, shifts, sales, catalog };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, storesPath);
  }
}

export async function syncStoreToCloud(
  user: User,
  store: StoreDoc,
  storeCatalog: CatalogItemDoc[],
  storeSales: SaleDoc[],
  storeEmployees: EmployeeDoc[]
): Promise<{ syncedCatalog: number; syncedSales: number; syncedEmployees: number }> {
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
      const existingSale = await getDocFromServer(doc(db, `stores/${safeStoreId}/sales`, saleId)).catch(() => null);
      if (!existingSale || !existingSale.exists()) {
        await setDoc(doc(db, `stores/${safeStoreId}/sales`, saleId), {
          rawVoiceText: (sale.rawVoiceText || sale.itemName).slice(0, 240),
          itemName: sale.itemName.slice(0, 120),
          amount: Math.max(0.01, Math.min(99999, sale.amount)),
          employeeId: sanitizeDocId(sale.employeeId || 'owner'),
          employeeName: (sale.employeeName || 'Dueño').slice(0, 80),
          shiftId: sanitizeDocId(sale.shiftId || 'owner_shift'),
          barcode: sale.barcode ? sale.barcode.slice(0, 64) : null,
          note: sale.note ? sale.note.slice(0, 160) : null,
          createdAt: serverTimestamp(),
        });
        syncedSales++;
      }
    }

    return { syncedCatalog, syncedSales, syncedEmployees };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, storePath);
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
      const subCollections = ['employees', 'staff', 'shifts', 'sales', 'catalog'] as const;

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

