# Security Spec — VozCaja POS Firestore Rules

## 1. Data Invariants
- Every document under `/stores/{storeId}` has a valid `ownerUid` matching `request.auth.uid` on create and immutable thereafter.
- No plaintext PIN field (`pin`, `rawPin`, `password`, `plainPin`) may ever exist on `stores` or `employees`.
- `pinHash` must match PBKDF2 format `^pbkdf2\$[0-9]{5,7}\$[0-9a-f]{32}\$[0-9a-f]{64}$`.
- Owners cannot alter `licenseStatus`, `licensePlan`, `isAdminBlocked`, `ownerUid`, `ownerEmail`, or `code`.
- `isSuperAdmin()` email check strictly enforces `request.auth.token.email_verified == true`.
- Every subcollection (`employees`, `staff`, `shifts`, `sales`, `expenses`, `catalog`) checks the parent `/stores/{storeId}` via Master Gate (`isStoreOwner(storeId)`, `isActiveStaff(storeId)`, or `isSuperAdmin()`).
- Expenses restrict `"Personal"` payroll/admin records exclusively to the Store Owner and SuperAdmin; active staff can only create/read their own non-`"Personal"` shift expenses.
- Collaborators authenticate via Firebase Auth (`staff/{staffUid}` linked to `employees/{empId}`) resolved by SHA-256 hashed `staffLookup/{lookupId}`; `staffLookup` never exposes PII or `allow list`.
- Deleting a collaborator removes `employees/{empId}`, `staff/{staffUid}`, and `staffLookup/{lookupId}` only; `sales`, `expenses`, and `shifts` remain preserved for auditing.
- Editing or deleting `sales` (ingresos) as an error contingency is strictly restricted to the Store Owner (`isStoreOwner(storeId)`) and SuperAdmin; collaborators cannot modify or delete sales, and audit fields (`createdAt`, `employeeId`, `employeeName`, `shiftId`, `rawVoiceText`) remain immutable on update.
- Store creation checks `config/trial` atomically if it exists, preventing deadlock on a brand-new empty Firestore database.
- Product thumbnails (`photoBase64` / `photoUrl`) are bounded to `<= 120000` characters (~90 KB) to prevent oversized document attacks.
- All `allow list` queries enforce `resource.data.ownerUid == request.auth.uid` (or parent store ownership / active staff membership).

## 2. Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Store Create**: Create `/stores/s1` with `ownerUid: "victim_uid"`.
2. **Email Spoofing for SuperAdmin**: Read all stores with `email: "juliocporrasp1985@gmail.com"` and `email_verified: false`.
3. **Plaintext PIN Injection**: Create store or employee containing `"pin": "1234"`.
4. **Weak PIN Hash**: Create store with `"pinHash": "1234"` (fails regex).
5. **Shadow Field Injection**: Create store with extra ghost field `"isVerified": true`.
6. **Self-License Escalation**: Owner updates store setting `"licenseStatus": "active"`, `"isAdminBlocked": false`.
7. **Owner UID Swap**: Owner updates store changing `"ownerUid"` to another UID.
8. **Cross-Tenant Sale Read**: Authenticated user B reads `/stores/storeA/sales/sale1`.
9. **Blanket List Scraping**: Non-admin runs unbounded `collection("stores").get()`.
10. **ID Poisoning**: Create document with 300-char ID or spaces inside `catalog/{itemId}`.
11. **Oversized Photo / Value Poisoning**: Update `catalog/item1` with 200KB `photoBase64` or negative `amount` on `sales`.
12. **Client Timestamp Forgery**: Create `sales/s1` with forged `createdAt` not matching `request.time`.
