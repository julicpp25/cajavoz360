package pe.vozcaja.pos.data.repository

import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.Timestamp
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import pe.vozcaja.pos.BuildConfig
import pe.vozcaja.pos.core.security.PinHasher
import pe.vozcaja.pos.data.model.AppRoles
import pe.vozcaja.pos.data.model.CatalogItem
import pe.vozcaja.pos.data.model.Employee
import pe.vozcaja.pos.data.model.LicensePlan
import pe.vozcaja.pos.data.model.LicenseStatus
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.model.TrialConfig
import java.text.Normalizer
import java.util.Locale
import kotlin.random.Random

class FirestoreRepository(
    private val db: FirebaseFirestore = if (BuildConfig.FIRESTORE_DATABASE_ID.isNotBlank()) {
        runCatching { FirebaseFirestore.getInstance(BuildConfig.FIRESTORE_DATABASE_ID) }
            .getOrElse { FirebaseFirestore.getInstance() }
    } else {
        FirebaseFirestore.getInstance()
    },
    private val auth: FirebaseAuth = FirebaseAuth.getInstance()
) {
    private val storesRef = db.collection("stores")
    private val storeCodesRef = db.collection("storeCodes")
    private val staffLookupRef = db.collection("staffLookup")
    private val trialConfigRef = db.collection("config").document("trial")
    private val adminsRef = db.collection("admins")

    private fun getOrCreateStaffProvisionAuth(): FirebaseAuth {
        val appName = "vozcaja_staff_provisioner"
        val baseApp = db.app
        val provisionApp = runCatching { FirebaseApp.getInstance(appName) }.getOrElse {
            FirebaseApp.initializeApp(baseApp.applicationContext, baseApp.options, appName)
        }
        return FirebaseAuth.getInstance(provisionApp)
    }

    private suspend fun provisionStaffCredential(
        storeCode: String,
        employeeName: String,
        plainPin: String
    ): Pair<String, String> {
        val cleanStore = storeCode.replace(Regex("[^A-Za-z0-9]"), "").lowercase(Locale.US).ifBlank { "tienda" }
        val cleanEmp = PinHasher.normalizeStaffName(employeeName)
            .replace(Regex("[^a-z0-9]+"), "_")
            .trim('_')
            .take(16)
            .ifBlank { "staff" }
        val staffEmail = "c_${cleanStore}_${cleanEmp}_${System.currentTimeMillis()}_${Random.nextInt(100, 999)}@staff.vozcaja.app"
        val staffPassword = PinHasher.deriveAuthPassword(staffEmail, plainPin)
        val provisionAuth = getOrCreateStaffProvisionAuth()
        return try {
            val res = provisionAuth.createUserWithEmailAndPassword(staffEmail, staffPassword).await()
            val uid = res.user?.uid ?: error("No se pudo crear credencial de colaborador en Firebase Auth.")
            Pair(uid, staffEmail)
        } finally {
            runCatching { provisionAuth.signOut() }
        }
    }

    fun isUsingPlaceholderFirebase(): Boolean {
        val projectId = runCatching { db.app.options.projectId }.getOrNull().orEmpty()
        return projectId.isBlank() || projectId == "vozcaja-pos-demo"
    }

    fun getLastOwnerEmail(): String = LocalDemoMemory.getLastOwnerEmail()

    fun signOut() {
        runCatching { auth.signOut() }
    }

    suspend fun isCurrentUserSuperAdmin(emailHint: String? = null): Boolean {
        val currentEmail = emailHint ?: auth.currentUser?.email
        if (AppRoles.isSuperAdminEmail(currentEmail)) return true
        val uid = auth.currentUser?.uid ?: return false
        if (isUsingPlaceholderFirebase()) return false
        return runCatching {
            val snap = adminsRef.document(uid).get().await()
            snap.exists() && snap.getString("role") == "superadmin"
        }.getOrDefault(false)
    }

    private suspend fun createOrSignInEmailAccount(email: String, authPass: String): FirebaseUser {
        return try {
            val created = auth.createUserWithEmailAndPassword(email, authPass).await()
            created.user ?: error("No se pudo crear la cuenta.")
        } catch (_: FirebaseAuthUserCollisionException) {
            val signedIn = try {
                auth.signInWithEmailAndPassword(email, authPass).await()
            } catch (_: Exception) {
                throw IllegalStateException(
                    "Este correo ya existe en Firebase con otro PIN o sin contraseña. Entra en 'Ya tengo cuenta' con tu PIN original o libera el correo en Nube Firebase."
                )
            }
            signedIn.user ?: error("No se pudo acceder con ese correo.")
        }
    }

    /**
     * Registro práctico por Correo + Rubro + PIN.
     * En modo demo usa persistencia local SharedPreferences (LocalDemoMemory) para sobrevivir reinicios.
     */
    suspend fun registerStoreWithEmailAndPin(
        emailRaw: String,
        name: String,
        whatsapp: String,
        plainPin: String,
        category: String = "Alimentos y bebidas",
        subCategory: String = "Bodega / Minimarket",
        rubricId: String = "food_retail",
        accentColor: String = "#0E7C5B"
    ): Result<Store> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        val cleanName = name.trim().take(80)
        val cleanWhatsapp = whatsapp.trim()
            .filter { it.isDigit() || it == '+' }
            .take(24)
            .ifBlank { "51900000000" }
        val cleanCategory = category.trim().take(80).ifBlank { "Alimentos y bebidas" }
        val cleanSubCategory = subCategory.trim().take(80).ifBlank { "Bodega / Minimarket" }
        val cleanRubricId = rubricId.trim().take(64).ifBlank { "food_retail" }
        val cleanAccentColor = accentColor.trim().take(16).ifBlank { "#0E7C5B" }

        require(email.contains("@") && email.contains(".")) { "Ingresa un correo válido." }
        require(cleanName.length >= 2) { "Ingresa el nombre de tu negocio (mínimo 2 letras)." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        LocalDemoMemory.saveLastOwnerEmail(email)

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.registerStore(
                email = email,
                name = cleanName,
                whatsapp = cleanWhatsapp,
                pin = plainPin,
                category = cleanCategory,
                subCategory = cleanSubCategory,
                rubricId = cleanRubricId,
                accentColor = cleanAccentColor
            )
        }

        val authPass = PinHasher.deriveAuthPassword(email, plainPin)
        val currentUser = auth.currentUser
        val authedUser = if (currentUser != null && currentUser.email.equals(email, ignoreCase = true)) {
            val validSession = runCatching { currentUser.reload().await() }.isSuccess
            if (validSession) {
                currentUser
            } else {
                auth.signOut()
                createOrSignInEmailAccount(email, authPass)
            }
        } else {
            if (currentUser != null) auth.signOut()
            createOrSignInEmailAccount(email, authPass)
        }
        val uid = authedUser.uid
        val verifiedEmail = (authedUser.email ?: email).trim().lowercase(Locale.US)

        // Si ya tenía una tienda creada bajo este UID, la devolvemos en lugar de duplicarla
        val existingSnap = storesRef.whereEqualTo("ownerUid", uid).limit(1).get().await()
        existingSnap.documents.firstOrNull()?.let { doc ->
            val existingStore = doc.toObject(Store::class.java)?.copy(id = doc.id)
            if (existingStore != null) return@runCatching existingStore
        }

        val pinHash = PinHasher.hashPin(plainPin)
        val storeCode = generateUniqueStoreCode(cleanName)
        val storeDocRef = storesRef.document()
        val codeDocRef = storeCodesRef.document(storeCode)
        val now = Timestamp.now()

        db.runTransaction { tx ->
            val trialSnap = tx.get(trialConfigRef)
            val trialCap = (trialSnap.getLong("trialCap") ?: 100L).toInt()
            val currentCount = (trialSnap.getLong("registeredTrialCount") ?: 0L).toInt()
            if (currentCount >= trialCap) {
                throw IllegalStateException("Se alcanzó el límite de $trialCap tiendas de prueba.")
            }

            if (tx.get(codeDocRef).exists()) {
                throw IllegalStateException("Código de tienda en uso, reintenta.")
            }

            val payload = hashMapOf(
                "code" to storeCode,
                "name" to cleanName,
                "category" to cleanCategory,
                "subCategory" to cleanSubCategory,
                "rubricId" to cleanRubricId,
                "accentColor" to cleanAccentColor,
                "ownerUid" to uid,
                "ownerEmail" to verifiedEmail,
                "whatsapp" to cleanWhatsapp,
                "pinHash" to pinHash,
                "licenseStatus" to LicenseStatus.ACTIVE,
                "licensePlan" to LicensePlan.FREE_TRIAL,
                "isAdminBlocked" to false,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )

            tx.set(storeDocRef, payload)
            tx.set(codeDocRef, mapOf("storeId" to storeDocRef.id, "active" to true))
            if (trialSnap.exists()) {
                tx.update(
                    trialConfigRef,
                    mapOf("registeredTrialCount" to currentCount + 1, "updatedAt" to FieldValue.serverTimestamp())
                )
            }
        }.await()

        Store(
            id = storeDocRef.id,
            code = storeCode,
            name = cleanName,
            category = cleanCategory,
            subCategory = cleanSubCategory,
            rubricId = cleanRubricId,
            accentColor = cleanAccentColor,
            ownerUid = uid,
            ownerEmail = verifiedEmail,
            whatsapp = cleanWhatsapp,
            pinHash = pinHash,
            licenseStatus = LicenseStatus.ACTIVE,
            licensePlan = LicensePlan.FREE_TRIAL,
            isAdminBlocked = false,
            createdAt = now,
            updatedAt = now
        )
    }

    suspend fun loginOwnerWithEmailAndPin(emailRaw: String, plainPin: String): Result<Store> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        require(email.contains("@") && email.contains(".")) { "Ingresa un correo válido." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        LocalDemoMemory.saveLastOwnerEmail(email)

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.loginOwner(email, plainPin)
        }

        val authPass = PinHasher.deriveAuthPassword(email, plainPin)
        val currentUser = auth.currentUser
        if (currentUser != null && !currentUser.email.equals(email, ignoreCase = true)) {
            auth.signOut()
        }

        val authedUser = try {
            val signIn = auth.signInWithEmailAndPassword(email, authPass).await()
            signIn.user ?: error("No se pudo iniciar sesión.")
        } catch (err: FirebaseNetworkException) {
            val offlineSameUser = auth.currentUser
            if (offlineSameUser != null && offlineSameUser.email.equals(email, ignoreCase = true)) {
                offlineSameUser
            } else {
                throw IllegalStateException("Sin conexión a internet para validar tu correo por primera vez.", err)
            }
        } catch (_: FirebaseAuthInvalidUserException) {
            throw IllegalStateException(
                "No existe cuenta registrada con ese correo. Cambia a 'Registrar negocio' para crearla."
            )
        } catch (_: FirebaseAuthInvalidCredentialsException) {
            throw IllegalStateException(
                "Correo o PIN incorrecto. Si el correo existía de un ingreso anterior sin PIN, libéralo desde Nube Firebase."
            )
        } catch (err: Exception) {
            throw IllegalStateException(
                err.message ?: "No se pudo verificar correo y PIN."
            )
        }

        val query = storesRef.whereEqualTo("ownerUid", authedUser.uid).limit(1).get().await()
        val doc = query.documents.firstOrNull()
            ?: error("Tu correo está conectado pero aún no tiene negocio en la nube. Cambia a 'Registrar negocio' para crearlo.")
        val store = doc.toObject(Store::class.java)?.copy(id = doc.id)
            ?: error("Error al leer los datos de la tienda.")

        if (!PinHasher.verifyPin(plainPin, store.pinHash)) {
            throw SecurityException("PIN de negocio incorrecto.")
        }

        runCatching {
            authedUser.linkWithCredential(
                EmailAuthProvider.getCredential(authedUser.email ?: email, authPass)
            ).await()
        }
        store
    }

    /**
     * Valida al colaborador por codigoTienda + nombre + PIN (Firebase Auth + staffLookup + staff + PBKDF2) y abre su turno.
     */
    suspend fun loginEmployeeAndOpenShift(
        storeCodeRaw: String,
        employeeName: String,
        plainPin: String
    ): Result<Pair<Store, Shift>> = runCatching {
        val storeCode = storeCodeRaw.trim().uppercase(Locale.US)
        val cleanName = employeeName.trim()
        require(storeCode.isNotBlank()) { "Ingresa el código de tienda." }
        require(cleanName.length >= 2) { "Ingresa tu nombre de colaborador." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin)
        }

        val codeSnap = storeCodesRef.document(storeCode).get().await()
        if (!codeSnap.exists()) {
            error("Código de tienda no encontrado.")
        }

        val lookupId = PinHasher.staffLookupId(storeCode, cleanName)
        val lookupSnap = staffLookupRef.document(lookupId).get().await()
        if (!lookupSnap.exists()) {
            error("No se encontró acceso para '$cleanName' en la tienda $storeCode. Pide al dueño revisar tu nombre o actualizar tu PIN en Mi tienda.")
        }
        val lookupActive = lookupSnap.getBoolean("active") ?: true
        if (!lookupActive) {
            error("Tu acceso de colaborador fue deshabilitado por el dueño.")
        }

        val storeId = lookupSnap.getString("storeId") ?: error("Registro de tienda incompleto.")
        val employeeId = lookupSnap.getString("employeeId") ?: error("Registro de colaborador incompleto.")
        val staffEmail = lookupSnap.getString("staffEmail")?.trim().orEmpty()
        if (staffEmail.isBlank()) {
            error("Este colaborador necesita que el dueño actualice su PIN una vez en Mi tienda.")
        }

        val authPass = PinHasher.deriveAuthPassword(staffEmail, plainPin)
        val currentUser = auth.currentUser
        if (currentUser != null && !currentUser.email.equals(staffEmail, ignoreCase = true)) {
            auth.signOut()
        }

        try {
            auth.signInWithEmailAndPassword(staffEmail, authPass).await()
        } catch (err: FirebaseNetworkException) {
            val offlineSameUser = auth.currentUser
            if (offlineSameUser == null || !offlineSameUser.email.equals(staffEmail, ignoreCase = true)) {
                throw IllegalStateException("Sin conexión a internet para validar tu acceso por primera vez.", err)
            }
        } catch (_: FirebaseAuthInvalidCredentialsException) {
            throw SecurityException("PIN de colaborador incorrecto.")
        } catch (_: FirebaseAuthInvalidUserException) {
            error("Tu acceso fue revocado o eliminado. Solicita un nuevo alta al dueño.")
        }

        val storeSnap = storesRef.document(storeId).get().await()
        val store = storeSnap.toObject(Store::class.java)?.copy(id = storeSnap.id)
            ?: error("No se pudo cargar la tienda.")

        if (!store.canOperate) {
            return@runCatching Pair(store, Shift())
        }

        val empDoc = storesRef.document(storeId)
            .collection("employees")
            .document(employeeId)
            .get()
            .await()

        if (!empDoc.exists()) {
            error("Colaborador no encontrado o eliminado.")
        }

        val employee = empDoc.toObject(Employee::class.java)?.copy(id = empDoc.id)
            ?: error("Error al leer el colaborador.")

        if (!employee.active) {
            error("Tu acceso de colaborador fue deshabilitado por el dueño.")
        }

        if (!PinHasher.verifyPin(plainPin, employee.pinHash)) {
            throw SecurityException("PIN de colaborador incorrecto.")
        }

        val shiftRef = storesRef.document(storeId).collection("shifts").document()
        val now = Timestamp.now()
        val shift = Shift(
            id = shiftRef.id,
            employeeId = employee.id,
            employeeName = employee.name,
            openedAt = now,
            closedAt = null,
            totalSales = 0.0,
            saleCount = 0,
            sentWhatsapp = false
        )
        shiftRef.set(
            mapOf(
                "employeeId" to employee.id,
                "employeeName" to employee.name,
                "openedAt" to FieldValue.serverTimestamp(),
                "totalSales" to 0.0,
                "saleCount" to 0,
                "sentWhatsapp" to false
            )
        ).await()
        Pair(store, shift)
    }

    fun observeStore(storeId: String): Flow<Store?> = callbackFlow {
        val reg = storesRef.document(storeId).addSnapshotListener { snap, _ ->
            val store = snap?.toObject(Store::class.java)?.copy(id = snap.id)
            trySend(store)
        }
        awaitClose { reg.remove() }
    }

    suspend fun recordVoiceSale(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        rawVoiceText: String,
        itemName: String,
        amount: Double,
        barcode: String? = null,
        note: String? = null
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.recordSale(
                storeId = storeId,
                shiftId = shiftId,
                employeeId = employeeId,
                employeeName = employeeName,
                rawVoiceText = rawVoiceText,
                itemName = itemName,
                amount = amount,
                barcode = barcode,
                note = note
            )
            return@runCatching
        }
        val saleRef = storesRef.document(storeId).collection("sales").document()
        val shiftRef = storesRef.document(storeId).collection("shifts").document(shiftId)
        val now = Timestamp.now()

        db.runBatch { batch ->
            batch.set(
                saleRef,
                mapOf(
                    "rawVoiceText" to rawVoiceText.take(240),
                    "itemName" to itemName.take(120),
                    "amount" to amount,
                    "employeeId" to employeeId.take(128),
                    "employeeName" to employeeName.take(80),
                    "shiftId" to shiftId.take(128),
                    "barcode" to barcode?.take(64),
                    "note" to note?.take(160),
                    "createdAt" to FieldValue.serverTimestamp()
                )
            )
            if (shiftId != "owner_shift") {
                batch.set(
                    shiftRef,
                    mapOf(
                        "totalSales" to FieldValue.increment(amount),
                        "saleCount" to FieldValue.increment(1)
                    ),
                    com.google.firebase.firestore.SetOptions.merge()
                )
            }
        }.await()
    }

    suspend fun closeShift(
        storeId: String,
        shiftId: String,
        sentWhatsapp: Boolean,
        closedWithoutWhatsapp: Boolean = false
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.closeShift(storeId, shiftId, sentWhatsapp, closedWithoutWhatsapp)
            return@runCatching
        }
        if (shiftId == "owner_shift") return@runCatching
        storesRef.document(storeId).collection("shifts").document(shiftId)
            .set(
                mapOf(
                    "closedAt" to FieldValue.serverTimestamp(),
                    "sentWhatsapp" to sentWhatsapp,
                    "closedWithoutWhatsapp" to closedWithoutWhatsapp
                ),
                com.google.firebase.firestore.SetOptions.merge()
            ).await()
    }

    suspend fun verifyOwnerPin(storeId: String, plainPin: String): Boolean {
        if (isUsingPlaceholderFirebase()) {
            val store = LocalDemoMemory.findStore(storeId) ?: return false
            return PinHasher.verifyPin(plainPin, store.pinHash)
        }
        return runCatching {
            val snap = storesRef.document(storeId).get().await()
            val hash = snap.getString("pinHash") ?: return false
            PinHasher.verifyPin(plainPin, hash)
        }.getOrDefault(false)
    }

    suspend fun updateStoreRubricAndColor(
        storeId: String,
        rubricId: String,
        category: String,
        subCategory: String,
        accentColor: String
    ): Result<Store?> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.updateStoreRubricAndColor(
                storeId, rubricId, category, subCategory, accentColor
            )
        }
        storesRef.document(storeId).update(
            mapOf(
                "rubricId" to rubricId,
                "category" to category,
                "subCategory" to subCategory,
                "accentColor" to accentColor,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
        storesRef.document(storeId).get().await().toObject(Store::class.java)?.copy(id = storeId)
    }

    fun observeStoreCatalog(storeId: String): Flow<List<CatalogItem>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.catalogFlow(storeId)
        }
        return callbackFlow {
            val reg = storesRef.document(storeId).collection("catalog")
                .addSnapshotListener { snap, _ ->
                    val list = snap?.documents?.mapNotNull { it.toObject(CatalogItem::class.java)?.copy(id = it.id) }.orEmpty()
                    trySend(list)
                }
            awaitClose { reg.remove() }
        }
    }

    fun observeStoreShifts(storeId: String): Flow<List<Shift>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.shiftsFlow(storeId)
        }
        return callbackFlow {
            val reg = storesRef.document(storeId).collection("shifts")
                .orderBy("openedAt", Query.Direction.DESCENDING)
                .limit(100)
                .addSnapshotListener { snap, _ ->
                    val list = snap?.documents?.mapNotNull { it.toObject(Shift::class.java)?.copy(id = it.id) }.orEmpty()
                    trySend(list)
                }
            awaitClose { reg.remove() }
        }
    }

    suspend fun saveCatalogProduct(
        storeId: String,
        name: String,
        barcode: String,
        referencePrice: Double,
        note: String?,
        trackStock: Boolean,
        stock: Int,
        itemId: String? = null,
        photoBase64: String? = null
    ): Result<Unit> = runCatching {
        val normalizedKey = Normalizer.normalize(name.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .trim()
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.saveProduct(
                storeId = storeId,
                name = name.trim(),
                normalizedKey = normalizedKey,
                barcode = barcode.trim(),
                referencePrice = referencePrice,
                note = note?.trim()?.ifBlank { null },
                trackStock = trackStock,
                stock = stock.coerceAtLeast(0),
                itemId = itemId,
                photoBase64 = photoBase64
            )
            return@runCatching
        }
        val safeId = normalizedKey.replace(Regex("[^a-z0-9]+"), "_").trim('_').ifBlank { "prod_${System.currentTimeMillis()}" }
        val docId = itemId?.takeIf { it.isNotBlank() && it.matches(Regex("^[a-zA-Z0-9_\\-]+$")) } ?: safeId
        val payload = mutableMapOf<String, Any?>(
            "name" to name.trim(),
            "normalizedKey" to normalizedKey,
            "barcode" to barcode.trim(),
            "referencePrice" to referencePrice,
            "note" to note?.trim()?.ifBlank { null },
            "trackStock" to trackStock,
            "stock" to if (trackStock) stock.coerceAtLeast(0) else 0,
            "lowStockThreshold" to 3,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (photoBase64 != null) {
            payload["photoBase64"] = photoBase64.ifBlank { null }
        }
        storesRef.document(storeId).collection("catalog").document(docId)
            .set(payload, com.google.firebase.firestore.SetOptions.merge()).await()
    }

    suspend fun deleteCatalogProduct(storeId: String, itemId: String): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.deleteProduct(storeId, itemId)
            return@runCatching
        }
        storesRef.document(storeId).collection("catalog").document(itemId).delete().await()
    }

    suspend fun setProductStock(storeId: String, itemId: String, newStock: Int): Result<Unit> = runCatching {
        val safeStock = newStock.coerceIn(0, 999999)
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.setStock(storeId, itemId, safeStock)
            return@runCatching
        }
        storesRef.document(storeId).collection("catalog").document(itemId)
            .update(
                mapOf(
                    "trackStock" to true,
                    "stock" to safeStock,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
    }

    suspend fun adjustProductStock(storeId: String, itemId: String, delta: Int): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.adjustStock(storeId, itemId, delta)
            return@runCatching
        }
        val docRef = storesRef.document(storeId).collection("catalog").document(itemId)
        db.runTransaction { tx ->
            val current = (tx.get(docRef).getLong("stock") ?: 0L).toInt()
            val next = (current + delta).coerceIn(0, 999999)
            tx.update(
                docRef,
                mapOf(
                    "trackStock" to true,
                    "stock" to next,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
        }.await()
    }

    fun buildBackupJson(storeId: String): String = LocalDemoMemory.exportBackupJson(storeId)
    fun restoreBackupJson(rawJson: String): Result<Unit> = runCatching { LocalDemoMemory.restoreBackupJson(rawJson) }
    fun buildCsvSales(storeId: String): String = LocalDemoMemory.exportCsvSales(storeId)

    fun observeShiftSales(storeId: String, shiftId: String): Flow<List<Sale>> =
        if (isUsingPlaceholderFirebase()) {
            callbackFlow {
                LocalDemoMemory.salesFlow(storeId).collect { list ->
                    trySend(list.filter { it.shiftId == shiftId })
                }
                awaitClose { }
            }
        } else {
            callbackFlow {
                val reg = storesRef.document(storeId).collection("sales")
                    .whereEqualTo("shiftId", shiftId)
                    .orderBy("createdAt", Query.Direction.DESCENDING)
                    .limit(100)
                    .addSnapshotListener { snap, _ ->
                        val list = snap?.documents?.mapNotNull { it.toObject(Sale::class.java)?.copy(id = it.id) }.orEmpty()
                        trySend(list)
                    }
                awaitClose { reg.remove() }
            }
        }

    fun observeStoreSales(storeId: String): Flow<List<Sale>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.salesFlow(storeId)
        }
        return callbackFlow {
            val reg = storesRef.document(storeId).collection("sales")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(200)
                .addSnapshotListener { snap, _ ->
                    val list = snap?.documents?.mapNotNull { it.toObject(Sale::class.java)?.copy(id = it.id) }.orEmpty()
                    trySend(list)
                }
            awaitClose { reg.remove() }
        }
    }

    // ------------------------------------------------------------------
    // Fase 2: Asignar código de barras/QR a ítems frecuentes
    // ------------------------------------------------------------------
    suspend fun assignBarcodeToItem(
        storeId: String,
        itemName: String,
        barcode: String,
        referencePrice: Double,
        saleIds: List<String>
    ): Result<Unit> = runCatching {
        val normalizedKey = Normalizer.normalize(itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        val catalogRef = storesRef.document(storeId).collection("catalog").document(normalizedKey.replace(" ", "_"))
        val now = Timestamp.now()

        db.runBatch { batch ->
            batch.set(
                catalogRef,
                mapOf(
                    "name" to itemName.trim(),
                    "normalizedKey" to normalizedKey,
                    "barcode" to barcode.trim(),
                    "referencePrice" to referencePrice,
                    "updatedAt" to now
                )
            )
            saleIds.forEach { saleId ->
                val saleRef = storesRef.document(storeId).collection("sales").document(saleId)
                batch.update(saleRef, mapOf("barcode" to barcode.trim(), "itemName" to itemName.trim()))
            }
        }.await()
    }

    // ------------------------------------------------------------------
    // Colaboradores (pestaña Mi tienda: crear, editar, cambiar PIN, revocar, eliminar SIN borrar ventas)
    // ------------------------------------------------------------------
    fun observeEmployees(storeId: String): Flow<List<Employee>> = callbackFlow {
        if (isUsingPlaceholderFirebase()) {
            trySend(LocalDemoMemory.getEmployees(storeId))
            awaitClose {}
            return@callbackFlow
        }
        val reg = storesRef.document(storeId).collection("employees")
            .addSnapshotListener { snap, _ ->
                val list = snap?.documents
                    ?.mapNotNull { it.toObject(Employee::class.java)?.copy(id = it.id) }
                    ?.sortedByDescending { it.createdAt?.seconds ?: Long.MAX_VALUE }
                    .orEmpty()
                trySend(list)
            }
        awaitClose { reg.remove() }
    }

    suspend fun addEmployee(
        storeId: String,
        storeCode: String,
        name: String,
        role: String,
        plainPin: String
    ): Result<Employee> = runCatching {
        val cleanName = name.trim().take(80)
        val cleanRole = role.trim().take(40).ifBlank { "Cajero" }
        require(cleanName.length >= 2) { "Ingresa el nombre del colaborador." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }
        val pinHash = PinHasher.hashPin(plainPin)
        val now = Timestamp.now()

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.addEmployee(storeId, cleanName, cleanRole, pinHash)
        }

        val existingDocs = storesRef.document(storeId).collection("employees").get().await()
        val normNew = PinHasher.normalizeStaffName(cleanName)
        if (existingDocs.documents.any {
                PinHasher.normalizeStaffName(it.getString("name").orEmpty()) == normNew
            }
        ) {
            error("Ya existe un colaborador llamado '$cleanName'. Edítalo si deseas cambiar su PIN o cargo.")
        }

        val (staffUid, staffEmail) = provisionStaffCredential(storeCode, cleanName, plainPin)
        val empRef = storesRef.document(storeId).collection("employees").document()
        val staffRef = storesRef.document(storeId).collection("staff").document(staffUid)
        val lookupId = PinHasher.staffLookupId(storeCode, cleanName)
        val lookupRef = staffLookupRef.document(lookupId)

        val emp = Employee(
            id = empRef.id,
            name = cleanName,
            role = cleanRole,
            pinHash = pinHash,
            active = true,
            staffUid = staffUid,
            staffEmail = staffEmail,
            createdAt = now,
            updatedAt = now
        )

        db.runBatch { batch ->
            batch.set(
                empRef,
                mapOf(
                    "name" to cleanName,
                    "role" to cleanRole,
                    "pinHash" to pinHash,
                    "active" to true,
                    "staffUid" to staffUid,
                    "staffEmail" to staffEmail,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                staffRef,
                mapOf(
                    "employeeId" to empRef.id,
                    "active" to true,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                lookupRef,
                mapOf(
                    "storeId" to storeId,
                    "employeeId" to empRef.id,
                    "staffEmail" to staffEmail,
                    "active" to true
                )
            )
        }.await()
        emp
    }

    suspend fun updateEmployee(
        storeId: String,
        storeCode: String,
        employee: Employee,
        newName: String,
        newRole: String,
        newPinOrNull: String?
    ): Result<Unit> = runCatching {
        val cleanName = newName.trim().take(80)
        val cleanRole = newRole.trim().take(40).ifBlank { "Cajero" }
        val cleanPin = newPinOrNull?.trim().orEmpty()
        require(cleanName.length >= 2) { "Ingresa el nombre del colaborador." }
        if (cleanPin.isNotEmpty()) {
            require(PinHasher.isValidPinFormat(cleanPin)) { "El nuevo PIN debe tener entre 4 y 6 dígitos." }
        }

        if (isUsingPlaceholderFirebase()) {
            val updatedPinHash = if (cleanPin.isNotEmpty()) PinHasher.hashPin(cleanPin) else null
            LocalDemoMemory.updateEmployee(storeId, employee.id, cleanName, cleanRole, updatedPinHash)
            return@runCatching
        }

        val normOld = PinHasher.normalizeStaffName(employee.name)
        val normNew = PinHasher.normalizeStaffName(cleanName)
        if (normOld != normNew) {
            val siblings = storesRef.document(storeId).collection("employees").get().await()
            if (siblings.documents.any {
                    it.id != employee.id &&
                        PinHasher.normalizeStaffName(it.getString("name").orEmpty()) == normNew
                }
            ) {
                error("Ya existe otro colaborador llamado '$cleanName'.")
            }
        }

        val needsProvision = cleanPin.isNotEmpty() || employee.staffUid.isBlank() || employee.staffEmail.isBlank()
        if (cleanPin.isEmpty() && (employee.staffUid.isBlank() || employee.staffEmail.isBlank())) {
            error("Ingresa un PIN (4 a 6 dígitos) para habilitar el acceso de este colaborador.")
        }

        val (targetUid, targetEmail) = if (needsProvision) {
            provisionStaffCredential(storeCode, cleanName, cleanPin)
        } else {
            Pair(employee.staffUid, employee.staffEmail)
        }

        val oldLookupId = PinHasher.staffLookupId(storeCode, employee.name)
        val newLookupId = PinHasher.staffLookupId(storeCode, cleanName)
        val oldLookupExists = if (oldLookupId != newLookupId) {
            staffLookupRef.document(oldLookupId).get().await().exists()
        } else false
        val newLookupSnap = staffLookupRef.document(newLookupId).get().await()
        val oldStaffExists = if (needsProvision && employee.staffUid.isNotBlank() && employee.staffUid != targetUid) {
            storesRef.document(storeId).collection("staff").document(employee.staffUid).get().await().exists()
        } else false

        val empUpdate = mutableMapOf<String, Any>(
            "name" to cleanName,
            "role" to cleanRole,
            "staffUid" to targetUid,
            "staffEmail" to targetEmail,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (cleanPin.isNotEmpty()) {
            empUpdate["pinHash"] = PinHasher.hashPin(cleanPin)
        }

        db.runBatch { batch ->
            batch.update(storesRef.document(storeId).collection("employees").document(employee.id), empUpdate)

            if (oldStaffExists) {
                batch.delete(storesRef.document(storeId).collection("staff").document(employee.staffUid))
            }
            if (needsProvision) {
                batch.set(
                    storesRef.document(storeId).collection("staff").document(targetUid),
                    mapOf(
                        "employeeId" to employee.id,
                        "active" to employee.active,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }

            if (oldLookupExists) {
                batch.delete(staffLookupRef.document(oldLookupId))
            }
            if (newLookupSnap.exists() && newLookupSnap.getString("employeeId") != employee.id) {
                batch.delete(staffLookupRef.document(newLookupId))
            }
            batch.set(
                staffLookupRef.document(newLookupId),
                mapOf(
                    "storeId" to storeId,
                    "employeeId" to employee.id,
                    "staffEmail" to targetEmail,
                    "active" to employee.active
                )
            )
        }.await()
    }

    suspend fun setEmployeeActive(
        storeId: String,
        storeCode: String,
        employee: Employee,
        active: Boolean
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.setEmployeeActive(storeId, employee.id, active)
            return@runCatching
        }

        val staffExists = if (employee.staffUid.isNotBlank()) {
            storesRef.document(storeId).collection("staff").document(employee.staffUid).get().await().exists()
        } else false
        val lookupId = PinHasher.staffLookupId(storeCode, employee.name)
        val lookupExists = staffLookupRef.document(lookupId).get().await().exists()

        db.runBatch { batch ->
            batch.update(
                storesRef.document(storeId).collection("employees").document(employee.id),
                mapOf(
                    "active" to active,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            if (staffExists) {
                batch.update(
                    storesRef.document(storeId).collection("staff").document(employee.staffUid),
                    mapOf(
                        "active" to active,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }
            if (lookupExists) {
                batch.update(staffLookupRef.document(lookupId), mapOf("active" to active))
            }
        }.await()
    }

    /**
     * Elimina el acceso y ficha del colaborador SIN borrar sus ventas ni turnos pasados.
     */
    suspend fun deleteEmployee(
        storeId: String,
        storeCode: String,
        employee: Employee
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.deleteEmployee(storeId, employee.id)
            return@runCatching
        }

        val staffExists = if (employee.staffUid.isNotBlank()) {
            storesRef.document(storeId).collection("staff").document(employee.staffUid).get().await().exists()
        } else false
        val lookupId = PinHasher.staffLookupId(storeCode, employee.name)
        val lookupExists = staffLookupRef.document(lookupId).get().await().exists()

        db.runBatch { batch ->
            batch.delete(storesRef.document(storeId).collection("employees").document(employee.id))
            if (staffExists) {
                batch.delete(storesRef.document(storeId).collection("staff").document(employee.staffUid))
            }
            if (lookupExists) {
                batch.delete(staffLookupRef.document(lookupId))
            }
        }.await()
    }

    // ------------------------------------------------------------------
    // Panel Super Admin (visible dentro de la app para SUPER_ADMIN_EMAIL / admins/{uid})
    // ------------------------------------------------------------------
    fun observeAllStores(filterPlan: String? = null): Flow<List<Store>> = callbackFlow {
        if (isUsingPlaceholderFirebase()) {
            trySend(LocalDemoMemory.listStores(filterPlan))
            awaitClose {}
            return@callbackFlow
        }
        var query: Query = storesRef.orderBy("createdAt", Query.Direction.DESCENDING).limit(200)
        if (!filterPlan.isNullOrBlank()) {
            query = storesRef.whereEqualTo("licensePlan", filterPlan)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(200)
        }
        var fallbackReg: com.google.firebase.firestore.ListenerRegistration? = null
        val reg = query.addSnapshotListener { snap, err ->
            if (err != null) {
                val uid = auth.currentUser?.uid
                if (uid != null && fallbackReg == null) {
                    fallbackReg = storesRef.whereEqualTo("ownerUid", uid)
                        .addSnapshotListener { ownSnap, _ ->
                            val ownStores = ownSnap?.documents
                                ?.mapNotNull { it.toObject(Store::class.java)?.copy(id = it.id) }
                                ?.filter { filterPlan.isNullOrBlank() || it.licensePlan == filterPlan }
                                .orEmpty()
                            trySend(ownStores)
                        }
                } else {
                    trySend(emptyList())
                }
                return@addSnapshotListener
            }
            val stores = snap?.documents?.mapNotNull { it.toObject(Store::class.java)?.copy(id = it.id) }.orEmpty()
            trySend(stores)
        }
        awaitClose {
            reg.remove()
            fallbackReg?.remove()
        }
    }

    suspend fun getTrialConfig(): TrialConfig {
        if (isUsingPlaceholderFirebase()) {
            return TrialConfig(trialCap = 100, registeredTrialCount = LocalDemoMemory.listStores("free_trial").size)
        }
        val snap = trialConfigRef.get().await()
        return TrialConfig(
            trialCap = (snap.getLong("trialCap") ?: 100L).toInt(),
            registeredTrialCount = (snap.getLong("registeredTrialCount") ?: 0L).toInt(),
            supportWhatsapp = snap.getString("supportWhatsapp") ?: "51987654321"
        )
    }

    suspend fun updateStoreLicense(
        storeId: String,
        licenseStatus: String,
        licensePlan: String,
        isAdminBlocked: Boolean
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.updateStoreLicense(storeId, licenseStatus, licensePlan, isAdminBlocked)
            return@runCatching
        }
        storesRef.document(storeId).update(
            mapOf(
                "licenseStatus" to licenseStatus,
                "licensePlan" to licensePlan,
                "isAdminBlocked" to isAdminBlocked,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
    }

    suspend fun deleteStoreAndRevokeAccess(store: Store): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.deleteStore(store.id)
            return@runCatching
        }
        val empSnap = storesRef.document(store.id).collection("employees").limit(200).get().await()
        val lookupDeletes = empSnap.documents.mapNotNull { doc ->
            val empName = doc.getString("name").orEmpty()
            if (empName.isNotBlank() && store.code.isNotBlank()) {
                val lid = PinHasher.staffLookupId(store.code, empName)
                if (staffLookupRef.document(lid).get().await().exists()) staffLookupRef.document(lid) else null
            } else null
        }
        for (sub in listOf("employees", "staff", "shifts", "sales", "catalog")) {
            val subSnap = storesRef.document(store.id).collection(sub).limit(200).get().await()
            if (!subSnap.isEmpty) {
                db.runBatch { b -> subSnap.documents.forEach { b.delete(it.reference) } }.await()
            }
        }
        val codeExists = store.code.isNotBlank() && storeCodesRef.document(store.code).get().await().exists()
        db.runBatch { batch ->
            lookupDeletes.forEach { batch.delete(it) }
            if (codeExists) batch.delete(storeCodesRef.document(store.code))
            batch.delete(storesRef.document(store.id))
        }.await()
    }

    suspend fun deleteAllStoresAndCodes(): Result<Int> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.clearAllStores()
        }
        val snap = storesRef.limit(200).get().await()
        var deleted = 0
        for (storeDoc in snap.documents) {
            val store = storeDoc.toObject(Store::class.java)
            val empSnap = storeDoc.reference.collection("employees").limit(200).get().await()
            val lookupDeletes = empSnap.documents.mapNotNull { doc ->
                val empName = doc.getString("name").orEmpty()
                val code = store?.code.orEmpty()
                if (empName.isNotBlank() && code.isNotBlank()) {
                    val lid = PinHasher.staffLookupId(code, empName)
                    if (staffLookupRef.document(lid).get().await().exists()) staffLookupRef.document(lid) else null
                } else null
            }
            for (sub in listOf("employees", "staff", "shifts", "sales", "catalog")) {
                val subSnap = storeDoc.reference.collection(sub).limit(200).get().await()
                if (!subSnap.isEmpty) {
                    db.runBatch { b ->
                        subSnap.documents.forEach { b.delete(it.reference) }
                    }.await()
                }
            }
            val codeExists = !store?.code.isNullOrBlank() && storeCodesRef.document(store!!.code).get().await().exists()
            db.runBatch { b ->
                lookupDeletes.forEach { b.delete(it) }
                if (codeExists) b.delete(storeCodesRef.document(store!!.code))
                b.delete(storeDoc.reference)
            }.await()
            deleted++
        }
        runCatching {
            trialConfigRef.set(
                mapOf(
                    "trialCap" to 100,
                    "registeredTrialCount" to 0,
                    "supportWhatsapp" to "51987654321",
                    "updatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            ).await()
        }
        deleted
    }

    private suspend fun generateUniqueStoreCode(storeName: String): String {
        val prefix = Normalizer.normalize(storeName, Normalizer.Form.NFD)
            .replace(Regex("[^A-Za-z]"), "")
            .uppercase(Locale.US)
            .take(3)
            .padEnd(3, 'X')
        val digits = "23456789"
        val letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"

        repeat(20) {
            val code = "$prefix-" +
                (1..3).map { digits[Random.nextInt(digits.length)] }.joinToString("") +
                letters[Random.nextInt(letters.length)]
            if (!storeCodesRef.document(code).get().await().exists()) {
                return code
            }
        }
        return "$prefix-${(System.currentTimeMillis() % 9999).toString().padStart(4, '0')}"
    }
}

/**
 * Persistencia offline local en SharedPreferences (org.json, cero librerías extra)
 * para que ventas, turnos, productos, rubros y colaboradores sobrevivan aunque se cierre
 * la app o se reinicie el teléfono sin internet o con google-services.json placeholder.
 */
object LocalDemoMemory {
    private const val PREFS_NAME = "vozcaja_offline_db_v1"
    private const val KEY_JSON = "db_snapshot"
    private const val KEY_LAST_EMAIL = "last_owner_email"

    private var prefs: android.content.SharedPreferences? = null
    private val stores = mutableListOf<Store>()
    private val employees = mutableMapOf<String, MutableList<Employee>>()
    private val salesByStore = mutableMapOf<String, kotlinx.coroutines.flow.MutableStateFlow<List<Sale>>>()
    private val catalogByStore = mutableMapOf<String, kotlinx.coroutines.flow.MutableStateFlow<List<CatalogItem>>>()
    private val shiftsByStore = mutableMapOf<String, kotlinx.coroutines.flow.MutableStateFlow<List<Shift>>>()

    fun init(context: android.content.Context) {
        if (prefs != null) return
        prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, android.content.Context.MODE_PRIVATE)
        loadFromPrefs()
    }

    fun getLastOwnerEmail(): String = prefs?.getString(KEY_LAST_EMAIL, "").orEmpty()

    fun saveLastOwnerEmail(email: String) {
        prefs?.edit()?.putString(KEY_LAST_EMAIL, email.trim().lowercase(Locale.US))?.apply()
    }

    fun findStore(storeId: String): Store? = stores.firstOrNull { it.id == storeId }

    fun salesFlow(storeId: String): kotlinx.coroutines.flow.StateFlow<List<Sale>> =
        salesByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }

    fun catalogFlow(storeId: String): kotlinx.coroutines.flow.StateFlow<List<CatalogItem>> =
        catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }

    fun shiftsFlow(storeId: String): kotlinx.coroutines.flow.StateFlow<List<Shift>> =
        shiftsByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }

    fun recordSale(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        rawVoiceText: String,
        itemName: String,
        amount: Double,
        barcode: String? = null,
        note: String? = null
    ): Sale {
        val now = Timestamp.now()
        val sFlow = salesByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val sale = Sale(
            id = "sale_${System.currentTimeMillis()}_${Random.nextInt(100, 999)}",
            rawVoiceText = rawVoiceText,
            itemName = itemName,
            amount = amount,
            employeeId = employeeId,
            employeeName = employeeName,
            shiftId = shiftId,
            barcode = barcode,
            note = note,
            createdAt = now
        )
        sFlow.value = listOf(sale) + sFlow.value

        // Actualizar acumulado del turno
        val shFlow = shiftsByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val existingShift = shFlow.value.firstOrNull { it.id == shiftId }
        if (existingShift != null) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) it.copy(totalSales = it.totalSales + amount, saleCount = it.saleCount + 1) else it
            }
        } else {
            shFlow.value = listOf(
                Shift(
                    id = shiftId,
                    employeeId = employeeId,
                    employeeName = employeeName,
                    openedAt = now,
                    totalSales = amount,
                    saleCount = 1
                )
            ) + shFlow.value
        }

        // Descuento automático progresivo de stock si existe producto con control activo
        val norm = Normalizer.normalize(itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .trim()
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        cFlow.value = cFlow.value.map { item ->
            if (item.normalizedKey == norm) {
                item.copy(
                    stock = if (item.trackStock) (item.stock - 1).coerceAtLeast(0) else item.stock,
                    salesCount = item.salesCount + 1,
                    totalRevenue = item.totalRevenue + amount,
                    updatedAt = now
                )
            } else {
                item
            }
        }

        persistToPrefs()
        return sale
    }

    fun closeShift(storeId: String, shiftId: String, sentWhatsapp: Boolean, closedWithoutWhatsapp: Boolean) {
        val shFlow = shiftsByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val found = shFlow.value.any { it.id == shiftId }
        if (found) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) {
                    it.copy(closedAt = now, sentWhatsapp = sentWhatsapp, closedWithoutWhatsapp = closedWithoutWhatsapp)
                } else {
                    it
                }
            }
        }
        persistToPrefs()
    }

    fun saveProduct(
        storeId: String,
        name: String,
        normalizedKey: String,
        barcode: String,
        referencePrice: Double,
        note: String?,
        trackStock: Boolean,
        stock: Int,
        itemId: String? = null,
        photoBase64: String? = null
    ) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val existing = if (!itemId.isNullOrBlank()) {
            cFlow.value.firstOrNull { it.id == itemId }
        } else {
            cFlow.value.firstOrNull { it.normalizedKey == normalizedKey }
        }
        cFlow.value = if (existing != null) {
            cFlow.value.map {
                if (it.id == existing.id) {
                    it.copy(
                        name = name,
                        normalizedKey = normalizedKey,
                        barcode = barcode,
                        referencePrice = referencePrice,
                        note = note,
                        trackStock = trackStock,
                        stock = if (trackStock) stock else 0,
                        photoBase64 = when {
                            photoBase64 == null -> it.photoBase64
                            photoBase64.isBlank() -> null
                            else -> photoBase64
                        },
                        updatedAt = now
                    )
                } else {
                    it
                }
            }
        } else {
            listOf(
                CatalogItem(
                    id = "cat_${System.currentTimeMillis()}",
                    name = name,
                    normalizedKey = normalizedKey,
                    barcode = barcode,
                    referencePrice = referencePrice,
                    note = note,
                    trackStock = trackStock,
                    stock = if (trackStock) stock else 0,
                    lowStockThreshold = 3,
                    photoBase64 = photoBase64?.ifBlank { null },
                    salesCount = 1,
                    totalRevenue = referencePrice,
                    updatedAt = now
                )
            ) + cFlow.value
        }
        persistToPrefs()
    }

    fun deleteProduct(storeId: String, itemId: String) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        cFlow.value = cFlow.value.filterNot { it.id == itemId }
        persistToPrefs()
    }

    fun setStock(storeId: String, itemId: String, newStock: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val safe = newStock.coerceIn(0, 999999)
        cFlow.value = cFlow.value.map {
            if (it.id == itemId) it.copy(trackStock = true, stock = safe, updatedAt = now) else it
        }
        persistToPrefs()
    }

    fun adjustStock(storeId: String, itemId: String, delta: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        cFlow.value = cFlow.value.map {
            if (it.id == itemId) it.copy(trackStock = true, stock = (it.stock + delta).coerceIn(0, 999999), updatedAt = now) else it
        }
        persistToPrefs()
    }

    fun registerStore(
        email: String,
        name: String,
        whatsapp: String,
        pin: String,
        category: String = "Alimentos y bebidas",
        subCategory: String = "Bodega / Minimarket",
        rubricId: String = "food_retail",
        accentColor: String = "#0E7C5B"
    ): Store {
        val existing = stores.firstOrNull { it.ownerEmail.equals(email, ignoreCase = true) }
        if (existing != null) {
            error("Ya existe un negocio con $email (${existing.code}). Usa \"Ya tengo cuenta\".")
        }
        val prefix = name.filter { it.isLetter() }.uppercase(Locale.US).take(3).padEnd(3, 'X')
        val code = "$prefix-${(200..999).random()}A"
        val now = Timestamp.now()
        val store = Store(
            id = "local_${System.currentTimeMillis()}",
            code = code,
            name = name,
            category = category,
            subCategory = subCategory,
            rubricId = rubricId,
            accentColor = accentColor,
            ownerUid = "local_uid_${email.hashCode()}",
            ownerEmail = email,
            whatsapp = whatsapp.ifBlank { "51999999999" },
            pinHash = PinHasher.hashPin(pin),
            licenseStatus = LicenseStatus.ACTIVE,
            licensePlan = LicensePlan.FREE_TRIAL,
            isAdminBlocked = false,
            createdAt = now,
            updatedAt = now
        )
        stores.add(0, store)
        persistToPrefs()
        return store
    }

    fun updateStoreRubricAndColor(
        storeId: String,
        rubricId: String,
        category: String,
        subCategory: String,
        accentColor: String
    ): Store? {
        val idx = stores.indexOfFirst { it.id == storeId }
        if (idx < 0) return null
        val updated = stores[idx].copy(
            rubricId = rubricId,
            category = category,
            subCategory = subCategory,
            accentColor = accentColor,
            updatedAt = Timestamp.now()
        )
        stores[idx] = updated
        persistToPrefs()
        return updated
    }

    fun loginOwner(email: String, pin: String): Store {
        val store = stores.firstOrNull { it.ownerEmail.equals(email, ignoreCase = true) }
            ?: error("Aún no creaste tu negocio en este dispositivo. Usa \"Registrar negocio\".")
        if (!PinHasher.verifyPin(pin, store.pinHash)) {
            throw SecurityException("PIN de negocio incorrecto.")
        }
        return store
    }

    fun listStores(filterPlan: String?): List<Store> =
        if (filterPlan.isNullOrBlank()) stores.toList() else stores.filter { it.licensePlan == filterPlan }

    fun updateStoreLicense(storeId: String, status: String, plan: String, blocked: Boolean) {
        val idx = stores.indexOfFirst { it.id == storeId }
        if (idx >= 0) {
            stores[idx] = stores[idx].copy(licenseStatus = status, licensePlan = plan, isAdminBlocked = blocked, updatedAt = Timestamp.now())
            persistToPrefs()
        }
    }

    fun deleteStore(storeId: String) {
        stores.removeAll { it.id == storeId }
        employees.remove(storeId)
        salesByStore.remove(storeId)
        catalogByStore.remove(storeId)
        shiftsByStore.remove(storeId)
        persistToPrefs()
    }

    fun clearAllStores(): Int {
        val count = stores.size
        stores.clear()
        employees.clear()
        salesByStore.clear()
        catalogByStore.clear()
        shiftsByStore.clear()
        persistToPrefs()
        return count
    }

    fun getEmployees(storeId: String): List<Employee> = employees[storeId]?.toList().orEmpty()

    fun addEmployee(storeId: String, name: String, role: String, pinHash: String): Employee {
        val list = employees.getOrPut(storeId) { mutableListOf() }
        val now = Timestamp.now()
        val emp = Employee(
            id = "emp_${System.currentTimeMillis()}",
            name = name,
            role = role.ifBlank { "Cajero" },
            pinHash = pinHash,
            active = true,
            createdAt = now,
            updatedAt = now
        )
        list.add(0, emp)
        persistToPrefs()
        return emp
    }

    fun updateEmployee(storeId: String, empId: String, name: String, role: String, pinHashOrNull: String?) {
        val list = employees[storeId] ?: return
        val idx = list.indexOfFirst { it.id == empId }
        if (idx >= 0) {
            val current = list[idx]
            list[idx] = current.copy(
                name = name,
                role = role.ifBlank { "Cajero" },
                pinHash = pinHashOrNull ?: current.pinHash,
                updatedAt = Timestamp.now()
            )
            persistToPrefs()
        }
    }

    fun deleteEmployee(storeId: String, empId: String) {
        // Solo quita la ficha de colaborador; ventas y turnos históricos quedan intactos.
        employees[storeId]?.removeAll { it.id == empId }
        persistToPrefs()
    }

    fun loginEmployee(storeCodeRaw: String, employeeName: String, plainPin: String): Pair<Store, Shift> {
        val store = stores.firstOrNull { it.code.equals(storeCodeRaw.trim(), ignoreCase = true) }
            ?: error("Código de tienda no encontrado en este dispositivo.")
        if (!store.canOperate) return Pair(store, Shift())
        val normTarget = PinHasher.normalizeStaffName(employeeName)
        val emp = employees[store.id]?.firstOrNull {
            it.active && PinHasher.normalizeStaffName(it.name) == normTarget
        } ?: error("Colaborador no encontrado o deshabilitado.")
        if (!PinHasher.verifyPin(plainPin, emp.pinHash)) {
            throw SecurityException("PIN de colaborador incorrecto.")
        }
        val shift = Shift(
            id = "shift_${System.currentTimeMillis()}",
            employeeId = emp.id,
            employeeName = emp.name,
            openedAt = Timestamp.now()
        )
        val shFlow = shiftsByStore.getOrPut(store.id) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        shFlow.value = listOf(shift) + shFlow.value
        persistToPrefs()
        return Pair(store, shift)
    }

    fun setEmployeeActive(storeId: String, empId: String, active: Boolean) {
        val list = employees[storeId] ?: return
        val idx = list.indexOfFirst { it.id == empId }
        if (idx >= 0) {
            list[idx] = list[idx].copy(active = active, updatedAt = Timestamp.now())
            persistToPrefs()
        }
    }

    fun exportBackupJson(storeId: String): String {
        val root = org.json.JSONObject()
        root.put("version", 1)
        root.put("exportedAt", System.currentTimeMillis())

        val storesArr = org.json.JSONArray()
        stores.filter { storeId.isBlank() || it.id == storeId }.forEach { s ->
            storesArr.put(
                org.json.JSONObject().apply {
                    put("id", s.id); put("code", s.code); put("name", s.name)
                    put("category", s.category); put("subCategory", s.subCategory)
                    put("rubricId", s.rubricId); put("accentColor", s.accentColor)
                    put("ownerUid", s.ownerUid); put("ownerEmail", s.ownerEmail)
                    put("whatsapp", s.whatsapp); put("pinHash", s.pinHash)
                    put("licenseStatus", s.licenseStatus); put("licensePlan", s.licensePlan)
                    put("isAdminBlocked", s.isAdminBlocked)
                    put("createdAtMs", s.createdAt?.toDate()?.time ?: System.currentTimeMillis())
                }
            )
        }
        root.put("stores", storesArr)

        val empObj = org.json.JSONObject()
        employees.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, list) ->
            val arr = org.json.JSONArray()
            list.forEach { e ->
                arr.put(org.json.JSONObject().apply {
                    put("id", e.id); put("name", e.name); put("role", e.role)
                    put("pinHash", e.pinHash); put("active", e.active)
                })
            }
            empObj.put(sid, arr)
        }
        root.put("employees", empObj)

        val salesObj = org.json.JSONObject()
        salesByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { sl ->
                arr.put(org.json.JSONObject().apply {
                    put("id", sl.id); put("rawVoiceText", sl.rawVoiceText); put("itemName", sl.itemName)
                    put("amount", sl.amount); put("employeeId", sl.employeeId); put("employeeName", sl.employeeName)
                    put("shiftId", sl.shiftId); put("barcode", sl.barcode ?: ""); put("note", sl.note ?: "")
                    put("createdAtMs", sl.createdAt?.toDate()?.time ?: System.currentTimeMillis())
                })
            }
            salesObj.put(sid, arr)
        }
        root.put("sales", salesObj)

        val shiftsObj = org.json.JSONObject()
        shiftsByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { sh ->
                arr.put(org.json.JSONObject().apply {
                    put("id", sh.id); put("employeeId", sh.employeeId); put("employeeName", sh.employeeName)
                    put("openedAtMs", sh.openedAt?.toDate()?.time ?: 0L)
                    put("closedAtMs", sh.closedAt?.toDate()?.time ?: 0L)
                    put("totalSales", sh.totalSales); put("saleCount", sh.saleCount)
                    put("sentWhatsapp", sh.sentWhatsapp); put("closedWithoutWhatsapp", sh.closedWithoutWhatsapp)
                })
            }
            shiftsObj.put(sid, arr)
        }
        root.put("shifts", shiftsObj)

        val catObj = org.json.JSONObject()
        catalogByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { c ->
                arr.put(org.json.JSONObject().apply {
                    put("id", c.id); put("name", c.name); put("normalizedKey", c.normalizedKey)
                    put("barcode", c.barcode); put("referencePrice", c.referencePrice)
                    put("note", c.note ?: ""); put("trackStock", c.trackStock); put("stock", c.stock)
                    put("lowStockThreshold", c.lowStockThreshold)
                    put("photoBase64", c.photoBase64 ?: "")
                    put("salesCount", c.salesCount); put("totalRevenue", c.totalRevenue)
                })
            }
            catObj.put(sid, arr)
        }
        root.put("catalog", catObj)
        return root.toString()
    }

    fun restoreBackupJson(rawJson: String) {
        val root = org.json.JSONObject(rawJson)
        val storesArr = root.optJSONArray("stores") ?: return
        stores.clear()
        for (i in 0 until storesArr.length()) {
            val o = storesArr.getJSONObject(i)
            stores.add(
                Store(
                    id = o.getString("id"),
                    code = o.getString("code"),
                    name = o.getString("name"),
                    category = o.optString("category", "Alimentos y bebidas"),
                    subCategory = o.optString("subCategory", "Bodega / Minimarket"),
                    rubricId = o.optString("rubricId", "food_retail"),
                    accentColor = o.optString("accentColor", "#0E7C5B"),
                    ownerUid = o.optString("ownerUid"),
                    ownerEmail = o.optString("ownerEmail"),
                    whatsapp = o.optString("whatsapp"),
                    pinHash = o.optString("pinHash"),
                    licenseStatus = o.optString("licenseStatus", LicenseStatus.ACTIVE),
                    licensePlan = o.optString("licensePlan", LicensePlan.FREE_TRIAL),
                    isAdminBlocked = o.optBoolean("isAdminBlocked", false),
                    createdAt = Timestamp(java.util.Date(o.optLong("createdAtMs", System.currentTimeMillis())))
                )
            )
        }
        root.optJSONObject("employees")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Employee>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Employee(
                            id = o.getString("id"),
                            name = o.getString("name"),
                            role = o.optString("role", "Cajero"),
                            pinHash = o.getString("pinHash"),
                            active = o.optBoolean("active", true)
                        )
                    )
                }
                employees[sid] = list
            }
        }
        root.optJSONObject("sales")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Sale>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Sale(
                            id = o.getString("id"),
                            rawVoiceText = o.optString("rawVoiceText"),
                            itemName = o.optString("itemName"),
                            amount = o.optDouble("amount", 0.0),
                            employeeId = o.optString("employeeId"),
                            employeeName = o.optString("employeeName"),
                            shiftId = o.optString("shiftId"),
                            barcode = o.optString("barcode").ifBlank { null },
                            note = o.optString("note").ifBlank { null },
                            createdAt = Timestamp(java.util.Date(o.optLong("createdAtMs", System.currentTimeMillis())))
                        )
                    )
                }
                salesByStore.getOrPut(sid) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }.value = list
            }
        }
        root.optJSONObject("shifts")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Shift>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val openMs = o.optLong("openedAtMs", 0L)
                    val closeMs = o.optLong("closedAtMs", 0L)
                    list.add(
                        Shift(
                            id = o.getString("id"),
                            employeeId = o.optString("employeeId"),
                            employeeName = o.optString("employeeName"),
                            openedAt = if (openMs > 0L) Timestamp(java.util.Date(openMs)) else null,
                            closedAt = if (closeMs > 0L) Timestamp(java.util.Date(closeMs)) else null,
                            totalSales = o.optDouble("totalSales", 0.0),
                            saleCount = o.optInt("saleCount", 0),
                            sentWhatsapp = o.optBoolean("sentWhatsapp", false),
                            closedWithoutWhatsapp = o.optBoolean("closedWithoutWhatsapp", false)
                        )
                    )
                }
                shiftsByStore.getOrPut(sid) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }.value = list
            }
        }
        root.optJSONObject("catalog")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<CatalogItem>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        CatalogItem(
                            id = o.getString("id"),
                            name = o.optString("name"),
                            normalizedKey = o.optString("normalizedKey"),
                            barcode = o.optString("barcode"),
                            referencePrice = o.optDouble("referencePrice", 0.0),
                            note = o.optString("note").ifBlank { null },
                            trackStock = o.optBoolean("trackStock", false),
                            stock = o.optInt("stock", 0),
                            lowStockThreshold = o.optInt("lowStockThreshold", 3),
                            photoBase64 = o.optString("photoBase64").ifBlank { null },
                            salesCount = o.optInt("salesCount", 0),
                            totalRevenue = o.optDouble("totalRevenue", 0.0)
                        )
                    )
                }
                catalogByStore.getOrPut(sid) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }.value = list
            }
        }
        persistToPrefs()
    }

    fun exportCsvSales(storeId: String): String {
        val sb = StringBuilder("Fecha,Producto,Monto_Soles,Responsable,Texto_Voz,Codigo\n")
        val fmt = java.text.SimpleDateFormat("dd/MM/yyyy HH:mm", Locale("es", "PE"))
        salesByStore[storeId]?.value.orEmpty().forEach { sl ->
            val date = sl.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            val clean = { v: String -> "\"${v.replace("\"", "\"\"")}\"" }
            sb.append(clean(date)).append(",")
                .append(clean(sl.itemName)).append(",")
                .append(String.format(Locale.US, "%.2f", sl.amount)).append(",")
                .append(clean(sl.employeeName)).append(",")
                .append(clean(sl.rawVoiceText)).append(",")
                .append(clean(sl.barcode.orEmpty())).append("\n")
        }
        return sb.toString()
    }

    private fun persistToPrefs() {
        runCatching {
            prefs?.edit()?.putString(KEY_JSON, exportBackupJson(""))?.apply()
        }
    }

    private fun loadFromPrefs() {
        val raw = prefs?.getString(KEY_JSON, null) ?: return
        runCatching { restoreBackupJson(raw) }
    }
}
