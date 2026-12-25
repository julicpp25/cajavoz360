package pe.vozcaja.pos.data.repository

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import pe.vozcaja.pos.BuildConfig
import pe.vozcaja.pos.core.security.PinHasher
import pe.vozcaja.pos.data.model.AppRoles
import pe.vozcaja.pos.data.model.CatalogItem
import pe.vozcaja.pos.data.model.Employee
import pe.vozcaja.pos.data.model.Expense
import pe.vozcaja.pos.data.model.ExpenseCategory
import pe.vozcaja.pos.data.model.ExpensePaymentSource
import pe.vozcaja.pos.data.model.LicensePlan
import pe.vozcaja.pos.data.model.LicenseStatus
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.model.TrialConfig
import java.text.Normalizer
import java.util.Date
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

    private fun isDeviceOnline(): Boolean {
        val cm = db.app.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun isNetworkError(err: Throwable?): Boolean {
        var cur: Throwable? = err
        while (cur != null) {
            if (cur is FirebaseNetworkException) return true
            val msg = cur.message?.lowercase(Locale.US).orEmpty()
            if (msg.contains("network") || msg.contains("unable to resolve host") || msg.contains("offline") || msg.contains("timed out")) {
                return true
            }
            cur = cur.cause
        }
        return false
    }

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

    fun currentUserUidOrFallback(): String =
        auth.currentUser?.uid?.takeIf { it.isNotBlank() } ?: "owner"

    fun signOut() {
        runCatching { auth.signOut() }
    }

    fun isCurrentEmailVerified(): Boolean = auth.currentUser?.isEmailVerified == true

    suspend fun sendOwnerVerificationEmail(): Result<String> = runCatching {
        val u = auth.currentUser ?: error("No hay sesión activa.")
        u.sendEmailVerification().await()
        "Correo de bienvenida/verificación enviado a ${u.email ?: "tu correo"}. Revísalo en tu bandeja."
    }

    suspend fun sendOwnerPinResetEmail(emailRaw: String): Result<String> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        require(email.contains("@") && email.contains(".")) {
            "Ingresa tu correo completo primero."
        }
        if (isUsingPlaceholderFirebase()) {
            error("El envío de correo requiere conexión Firebase activa.")
        }
        auth.sendPasswordResetEmail(email).await()
        "Enviamos un enlace de recuperación a $email. Abre el correo, define una clave numérica de 6 dígitos (tu nuevo PIN) e inicia sesión aquí."
    }

    suspend fun isCurrentUserSuperAdmin(emailHint: String? = null): Boolean {
        val currentEmail = emailHint ?: auth.currentUser?.email
        if (AppRoles.isSuperAdminEmail(currentEmail)) return true
        val uid = auth.currentUser?.uid ?: return false
        if (isUsingPlaceholderFirebase() || !isDeviceOnline()) return false
        return runCatching {
            val snap = adminsRef.document(uid).get().await()
            snap.exists() && snap.getString("role") == "superadmin"
        }.getOrDefault(false)
    }

    private suspend fun createOrSignInEmailAccount(email: String, authPass: String): Pair<FirebaseUser, Boolean> {
        return try {
            val created = auth.createUserWithEmailAndPassword(email, authPass).await()
            val user = created.user ?: error("No se pudo crear la cuenta.")
            Pair(user, true)
        } catch (_: FirebaseAuthUserCollisionException) {
            try {
                val signedIn = auth.signInWithEmailAndPassword(email, authPass).await()
                val user = signedIn.user ?: error("No se pudo acceder con ese correo.")
                Pair(user, false)
            } catch (_: FirebaseAuthInvalidCredentialsException) {
                throw IllegalStateException(
                    "Este correo ya existe en Firebase con otro PIN. Usa 'Ya tengo cuenta', '¿Olvidaste tu PIN?' o 'Reiniciar claves en Nube Firebase'."
                )
            } catch (err: FirebaseAuthException) {
                throw IllegalStateException(
                    "Error Firebase Auth [${err.errorCode}]: ${err.localizedMessage ?: "no se pudo iniciar sesión."}"
                )
            }
        } catch (err: FirebaseAuthException) {
            throw IllegalStateException(
                "Error Firebase Auth [${err.errorCode}]: ${err.localizedMessage ?: "verifica tu conexión o Nube Firebase."}"
            )
        }
    }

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

        require(email.contains("@") && email.contains(".")) {
            "Ingresa tu correo completo (ej. juliocporrasp1985@gmail.com)."
        }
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
        val (authedUser, isNewUser) = try {
            if (currentUser != null && !currentUser.email.equals(email, ignoreCase = true)) {
                auth.signOut()
            }
            createOrSignInEmailAccount(email, authPass)
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                throw IllegalStateException("Se requiere internet la primera vez que creas un negocio en la nube.", err)
            }
            throw err
        }

        if (isNewUser || !authedUser.isEmailVerified) {
            runCatching { authedUser.sendEmailVerification().await() }
        }

        val uid = authedUser.uid
        val verifiedEmail = (authedUser.email ?: email).trim().lowercase(Locale.US)

        val existingSnap = storesRef.whereEqualTo("ownerUid", uid).limit(1).get().await()
        existingSnap.documents.firstOrNull()?.let { doc ->
            var existingStore = doc.toObject(Store::class.java)?.copy(id = doc.id)
            if (existingStore != null) {
                if (!PinHasher.verifyPin(plainPin, existingStore!!.pinHash)) {
                    val syncedHash = PinHasher.hashPin(plainPin)
                    runCatching {
                        storesRef.document(doc.id).update(
                            mapOf("pinHash" to syncedHash, "updatedAt" to FieldValue.serverTimestamp())
                        ).await()
                        existingStore = existingStore!!.copy(pinHash = syncedHash)
                    }
                }
                LocalDemoMemory.cacheStoreSnapshot(existingStore!!)
                return@runCatching existingStore!!
            }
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

        val createdStore = Store(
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
        LocalDemoMemory.cacheStoreSnapshot(createdStore)
        createdStore
    }

    suspend fun loginOwnerWithEmailAndPin(emailRaw: String, plainPin: String): Result<Store> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        require(email.contains("@") && email.contains(".")) {
            "Ingresa tu correo completo (ej. juliocporrasp1985@gmail.com)."
        }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        LocalDemoMemory.saveLastOwnerEmail(email)

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.loginOwner(email, plainPin)
        }

        // Modo sin internet directo: validar PBKDF2 contra respaldo local guardado en el teléfono
        if (!isDeviceOnline()) {
            return@runCatching LocalDemoMemory.loginOwnerOffline(email, plainPin)
        }

        val authPass = PinHasher.deriveAuthPassword(email, plainPin)
        val currentUser = auth.currentUser
        if (currentUser != null && !currentUser.email.equals(email, ignoreCase = true)) {
            auth.signOut()
        }

        val authedUser = try {
            val signIn = auth.signInWithEmailAndPassword(email, authPass).await()
            signIn.user ?: error("No se pudo iniciar sesión.")
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                return@runCatching LocalDemoMemory.loginOwnerOffline(email, plainPin)
            }
            when (err) {
                is FirebaseAuthInvalidUserException -> throw IllegalStateException(
                    "No existe cuenta registrada con ese correo. Cambia a 'Registrar negocio' para crearla."
                )
                is FirebaseAuthInvalidCredentialsException -> {
                    // Respaldo post-recuperación por correo: si el dueño definió su nuevo PIN de 6 dígitos en el enlace de Firebase
                    if (plainPin.length == 6) {
                        val recoveredUser = runCatching {
                            val retry = auth.signInWithEmailAndPassword(email, plainPin).await()
                            retry.user?.apply { updatePassword(authPass).await() }
                        }.getOrNull()
                        if (recoveredUser != null) {
                            recoveredUser
                        } else {
                            throw IllegalStateException(
                                "Correo o PIN incorrecto. Si olvidaste tu PIN usa '¿Olvidaste tu PIN?' abajo para restablecerlo por correo."
                            )
                        }
                    } else {
                        throw IllegalStateException(
                            "Correo o PIN incorrecto. Si restableciste tu PIN por correo, recuerda usar 6 dígitos."
                        )
                    }
                }
                is FirebaseAuthException -> throw IllegalStateException(
                    "Error Firebase Auth [${err.errorCode}]: ${err.localizedMessage ?: "no se pudo verificar correo y PIN."}"
                )
                else -> throw IllegalStateException(err.message ?: "No se pudo verificar correo y PIN.")
            }
        }

        val byUidSnap = storesRef.whereEqualTo("ownerUid", authedUser.uid).limit(1).get().await()
        var doc = byUidSnap.documents.firstOrNull()
        if (doc == null && (authedUser.isEmailVerified || AppRoles.isSuperAdminEmail(email))) {
            doc = runCatching {
                storesRef.whereEqualTo("ownerEmail", email).limit(1).get().await().documents.firstOrNull()
            }.getOrNull()
        }
        val finalDoc = doc
            ?: error("Tu correo está conectado pero aún no tiene negocio en la nube. Cambia a 'Registrar negocio' para crearlo.")
        var store = finalDoc.toObject(Store::class.java)?.copy(id = finalDoc.id)
            ?: error("Error al leer los datos de la tienda.")

        val needsUidSync = store.ownerUid != authedUser.uid && (authedUser.isEmailVerified || AppRoles.isSuperAdminEmail(email))
        val needsPinSync = !PinHasher.verifyPin(plainPin, store.pinHash)
        if (needsUidSync || needsPinSync) {
            val syncedPinHash = if (needsPinSync) PinHasher.hashPin(plainPin) else store.pinHash
            val patch = mutableMapOf<String, Any>(
                "pinHash" to syncedPinHash,
                "updatedAt" to FieldValue.serverTimestamp()
            )
            if (needsUidSync) {
                patch["ownerUid"] = authedUser.uid
            }
            runCatching {
                storesRef.document(finalDoc.id).update(patch).await()
                store = store.copy(ownerUid = authedUser.uid, pinHash = syncedPinHash)
            }
        }

        LocalDemoMemory.cacheStoreSnapshot(store)
        runCatching { syncPendingOfflineWrites(store.id) }
        store
    }

    /**
     * Valida al colaborador por codigoTienda + nombre + PIN (en la nube o sin internet si ya usó el dispositivo) y abre su turno.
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
            return@runCatching LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin, queueOfflineOp = false)
        }

        if (!isDeviceOnline()) {
            return@runCatching LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin, queueOfflineOp = true)
        }

        return@runCatching try {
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
            } catch (_: FirebaseAuthInvalidCredentialsException) {
                throw SecurityException("PIN de colaborador incorrecto.")
            } catch (_: FirebaseAuthInvalidUserException) {
                error("Tu acceso fue revocado o eliminado. Solicita un nuevo alta al dueño.")
            }

            val storeSnap = storesRef.document(storeId).get().await()
            val store = storeSnap.toObject(Store::class.java)?.copy(id = storeSnap.id)
                ?: error("No se pudo cargar la tienda.")
            LocalDemoMemory.cacheStoreSnapshot(store)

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
            LocalDemoMemory.upsertCachedEmployee(storeId, employee)

            if (!employee.active) {
                error("Tu acceso de colaborador fue deshabilitado por el dueño.")
            }

            if (!PinHasher.verifyPin(plainPin, employee.pinHash)) {
                throw SecurityException("PIN de colaborador incorrecto.")
            }

            // Sincroniza primero ventas/turnos guardados offline antes de abrir el turno actual
            runCatching { syncPendingOfflineWrites(storeId) }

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
                totalExpenses = 0.0,
                expenseCount = 0,
                sentWhatsapp = false
            )
            shiftRef.set(
                mapOf(
                    "employeeId" to employee.id,
                    "employeeName" to employee.name,
                    "openedAt" to FieldValue.serverTimestamp(),
                    "totalSales" to 0.0,
                    "saleCount" to 0,
                    "totalExpenses" to 0.0,
                    "expenseCount" to 0,
                    "sentWhatsapp" to false
                )
            ).await()
            LocalDemoMemory.upsertCachedShift(storeId, shift)
            Pair(store, shift)
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin, queueOfflineOp = true)
            } else {
                throw err
            }
        }
    }

    fun observeStore(storeId: String): Flow<Store?> = callbackFlow {
        LocalDemoMemory.findStore(storeId)?.let { trySend(it) }
        if (isUsingPlaceholderFirebase()) {
            awaitClose {}
            return@callbackFlow
        }
        val reg = storesRef.document(storeId).addSnapshotListener { snap, _ ->
            val store = snap?.toObject(Store::class.java)?.copy(id = snap.id)
            if (store != null) {
                LocalDemoMemory.cacheStoreSnapshot(store)
                trySend(store)
            }
        }
        awaitClose { reg.remove() }
    }

    fun observePendingSyncCount(storeId: String): Flow<Int> =
        LocalDemoMemory.pendingCountFlow().map { it[storeId] ?: 0 }

    suspend fun syncPendingOfflineWrites(storeId: String): Result<Int> = runCatching {
        if (isUsingPlaceholderFirebase()) return@runCatching 0
        if (!isDeviceOnline() || auth.currentUser == null) return@runCatching 0
        val ops = LocalDemoMemory.pendingOpsFor(storeId)
        if (ops.isEmpty()) return@runCatching 0

        var flushed = 0
        for (op in ops) {
            val payload = runCatching { org.json.JSONObject(op.payloadJson) }.getOrNull() ?: continue
            when (op.type) {
                "OPEN_SHIFT" -> {
                    val shiftId = payload.getString("shiftId")
                    storesRef.document(storeId).collection("shifts").document(shiftId).set(
                        mapOf(
                            "employeeId" to payload.getString("employeeId"),
                            "employeeName" to payload.getString("employeeName"),
                            "openedAt" to FieldValue.serverTimestamp(),
                            "totalSales" to 0.0,
                            "saleCount" to 0,
                            "totalExpenses" to 0.0,
                            "expenseCount" to 0,
                            "sentWhatsapp" to false
                        ),
                        SetOptions.merge()
                    ).await()
                    LocalDemoMemory.markShiftSynced(storeId, shiftId)
                }
                "SALE" -> {
                    val saleId = payload.getString("saleId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }.take(128)
                    val amount = payload.getDouble("amount")
                    val safeEmpId = payload.optString("employeeId").ifBlank { currentUserUidOrFallback() }.take(128)
                    val safeEmpName = payload.optString("employeeName").ifBlank { "Dueño" }.take(80)
                    val safeItemName = payload.optString("itemName").ifBlank { "Venta" }.take(120)
                    val saleRef = storesRef.document(storeId).collection("sales").document(saleId)
                    val shiftRef = storesRef.document(storeId).collection("shifts").document(shiftId)
                    saleRef.set(
                        mapOf(
                            "rawVoiceText" to payload.optString("rawVoiceText").ifBlank { safeItemName }.take(240),
                            "itemName" to safeItemName,
                            "amount" to amount,
                            "employeeId" to safeEmpId,
                            "employeeName" to safeEmpName,
                            "shiftId" to shiftId,
                            "barcode" to payload.optString("barcode").ifBlank { null }?.take(64),
                            "note" to payload.optString("note").ifBlank { null }?.take(160),
                            "createdAt" to FieldValue.serverTimestamp()
                        )
                    ).await()
                    if (shiftId != "owner_shift") {
                        runCatching {
                            shiftRef.update(
                                mapOf(
                                    "totalSales" to FieldValue.increment(amount),
                                    "saleCount" to FieldValue.increment(1)
                                )
                            ).await()
                        }
                    }
                    LocalDemoMemory.markSaleSynced(storeId, saleId)
                }
                "EXPENSE" -> {
                    val expenseId = payload.getString("expenseId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }.take(128)
                    val amount = payload.getDouble("amount")
                    val safeEmpId = payload.optString("employeeId").ifBlank { currentUserUidOrFallback() }.take(128)
                    val safeEmpName = payload.optString("employeeName").ifBlank { "Dueño" }.take(80)
                    val safeDesc = payload.optString("description").ifBlank { "Egreso" }.take(160)
                    val safeCat = ExpenseCategory.fromLabel(payload.optString("category", ExpenseCategory.MERCADERIA.label)).label
                    val safeSource = ExpensePaymentSource.fromValue(payload.optString("paymentSource", ExpensePaymentSource.CAJA.value)).value
                    val expRef = storesRef.document(storeId).collection("expenses").document(expenseId)
                    val shiftRef = storesRef.document(storeId).collection("shifts").document(shiftId)
                    expRef.set(
                        mapOf(
                            "description" to safeDesc,
                            "amount" to amount,
                            "category" to safeCat,
                            "paymentSource" to safeSource,
                            "employeeId" to safeEmpId,
                            "employeeName" to safeEmpName,
                            "shiftId" to shiftId,
                            "note" to payload.optString("note").ifBlank { null }?.take(160),
                            "rawVoiceText" to payload.optString("rawVoiceText").ifBlank { null }?.take(240),
                            "createdAt" to FieldValue.serverTimestamp()
                        )
                    ).await()
                    if (shiftId != "owner_shift") {
                        runCatching {
                            shiftRef.update(
                                mapOf(
                                    "totalExpenses" to FieldValue.increment(amount),
                                    "expenseCount" to FieldValue.increment(1)
                                )
                            ).await()
                        }
                    }
                    LocalDemoMemory.markExpenseSynced(storeId, expenseId)
                }
                "CLOSE_SHIFT" -> {
                    val shiftId = payload.getString("shiftId")
                    if (shiftId != "owner_shift") {
                        storesRef.document(storeId).collection("shifts").document(shiftId).set(
                            mapOf(
                                "closedAt" to FieldValue.serverTimestamp(),
                                "sentWhatsapp" to payload.optBoolean("sentWhatsapp", false),
                                "closedWithoutWhatsapp" to payload.optBoolean("closedWithoutWhatsapp", false)
                            ),
                            SetOptions.merge()
                        ).await()
                    }
                }
                "CATALOG_SAVE" -> {
                    val docId = payload.getString("docId")
                    val photo = payload.optString("photoBase64")
                    val data = mutableMapOf<String, Any?>(
                        "name" to payload.getString("name"),
                        "normalizedKey" to payload.getString("normalizedKey"),
                        "barcode" to payload.optString("barcode"),
                        "referencePrice" to payload.getDouble("referencePrice"),
                        "note" to payload.optString("note").ifBlank { null },
                        "trackStock" to payload.optBoolean("trackStock", false),
                        "stock" to payload.optInt("stock", 0),
                        "lowStockThreshold" to 3,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                    if (photo.isNotBlank()) {
                        data["photoBase64"] = photo
                    }
                    storesRef.document(storeId).collection("catalog").document(docId)
                        .set(data, SetOptions.merge()).await()
                }
                "SALE_UPDATE" -> {
                    val saleId = payload.getString("saleId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }
                    val cleanItem = payload.getString("itemName").take(120)
                    val nextAmount = payload.getDouble("amount")
                    val delta = payload.optDouble("delta", 0.0)
                    val cleanNote = payload.optString("note").ifBlank { null }?.take(160)
                    storesRef.document(storeId).collection("sales").document(saleId)
                        .update(
                            mapOf(
                                "itemName" to cleanItem,
                                "amount" to nextAmount,
                                "note" to cleanNote
                            )
                        ).await()
                    if (shiftId != "owner_shift" && delta != 0.0) {
                        runCatching {
                            storesRef.document(storeId).collection("shifts").document(shiftId)
                                .update("totalSales", FieldValue.increment(delta)).await()
                        }
                    }
                    LocalDemoMemory.markSaleSynced(storeId, saleId)
                }
                "SALE_DELETE" -> {
                    val saleId = payload.getString("saleId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }
                    val amount = payload.optDouble("amount", 0.0)
                    storesRef.document(storeId).collection("sales").document(saleId).delete().await()
                    if (shiftId != "owner_shift" && amount > 0.0) {
                        runCatching {
                            storesRef.document(storeId).collection("shifts").document(shiftId)
                                .update(
                                    mapOf(
                                        "totalSales" to FieldValue.increment(-amount),
                                        "saleCount" to FieldValue.increment(-1)
                                    )
                                ).await()
                        }
                    }
                }
            }
            LocalDemoMemory.removePendingOp(op.id)
            flushed++
        }
        flushed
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
        val safeItemName = itemName.trim().ifBlank { "Venta rápida" }.take(120)
        val safeShiftId = shiftId.trim().ifBlank { "owner_shift" }.take(128)
        val safeEmpId = employeeId.trim().ifBlank { currentUserUidOrFallback() }.take(128)
        val safeEmpName = employeeName.trim().ifBlank { "Dueño" }.take(80)
        val safeRawVoice = rawVoiceText.trim().ifBlank { safeItemName }.take(240)
        require(amount > 0.0 && amount < 100000.0) { "El monto debe ser mayor a 0 y menor a S/ 100,000." }

        val saveLocalOffline = { queueSync: Boolean, forcedId: String? ->
            val created = LocalDemoMemory.recordSale(
                storeId = storeId,
                shiftId = safeShiftId,
                employeeId = safeEmpId,
                employeeName = safeEmpName,
                rawVoiceText = safeRawVoice,
                itemName = safeItemName,
                amount = amount,
                barcode = barcode?.trim()?.ifBlank { null }?.take(64),
                note = note?.trim()?.ifBlank { null }?.take(160),
                pendingSync = queueSync,
                id = forcedId
            )
            if (queueSync) {
                LocalDemoMemory.enqueuePendingOp(
                    type = "SALE",
                    storeId = storeId,
                    payload = org.json.JSONObject().apply {
                        put("saleId", created.id)
                        put("shiftId", safeShiftId)
                        put("employeeId", safeEmpId)
                        put("employeeName", safeEmpName)
                        put("rawVoiceText", safeRawVoice)
                        put("itemName", safeItemName)
                        put("amount", amount)
                        put("barcode", barcode.orEmpty())
                        put("note", note.orEmpty())
                    }
                )
            }
        }

        if (isUsingPlaceholderFirebase()) {
            saveLocalOffline(false, null)
            return@runCatching
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            saveLocalOffline(true, null)
            return@runCatching
        }

        val saleRef = storesRef.document(storeId).collection("sales").document()
        val shiftRef = storesRef.document(storeId).collection("shifts").document(safeShiftId)
        try {
            saleRef.set(
                mapOf(
                    "rawVoiceText" to safeRawVoice,
                    "itemName" to safeItemName,
                    "amount" to amount,
                    "employeeId" to safeEmpId,
                    "employeeName" to safeEmpName,
                    "shiftId" to safeShiftId,
                    "barcode" to barcode?.trim()?.ifBlank { null }?.take(64),
                    "note" to note?.trim()?.ifBlank { null }?.take(160),
                    "createdAt" to FieldValue.serverTimestamp()
                )
            ).await()
            saveLocalOffline(false, saleRef.id)
            if (safeShiftId != "owner_shift") {
                runCatching {
                    shiftRef.update(
                        mapOf(
                            "totalSales" to FieldValue.increment(amount),
                            "saleCount" to FieldValue.increment(1)
                        )
                    ).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                saveLocalOffline(true, saleRef.id)
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("Sin permisos en Firestore para guardar la venta. Verifica tu sesión o licencia.")
                }
                throw err
            }
        }
    }

    suspend fun recordExpense(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        description: String,
        amount: Double,
        category: String,
        paymentSource: String,
        isOwner: Boolean,
        note: String? = null,
        rawVoiceText: String? = null
    ): Result<Unit> = runCatching {
        val cleanDesc = description.trim().take(160)
        val cleanCat = ExpenseCategory.fromLabel(category).label
        val cleanSource = ExpensePaymentSource.fromValue(paymentSource).value
        val safeShiftId = shiftId.trim().ifBlank { "owner_shift" }.take(128)
        val safeEmpId = employeeId.trim().ifBlank { currentUserUidOrFallback() }.take(128)
        val safeEmpName = employeeName.trim().ifBlank { if (isOwner) "Dueño" else "Colaborador" }.take(80)
        val safeNote = note?.trim()?.ifBlank { null }?.take(160)
        val safeRawVoice = rawVoiceText?.trim()?.ifBlank { null }?.take(240)
        require(cleanDesc.isNotBlank()) { "Ingresa el detalle del egreso." }
        require(amount > 0.0 && amount < 1000000.0) { "El monto del egreso debe ser mayor a 0 y menor a S/ 1,000,000." }
        if (!isOwner && cleanCat == ExpenseCategory.PERSONAL.label) {
            throw SecurityException("Solo el dueño puede registrar egresos de Personal.")
        }

        val saveLocalOffline = { queueSync: Boolean, forcedId: String? ->
            val created = LocalDemoMemory.recordExpense(
                storeId = storeId,
                shiftId = safeShiftId,
                employeeId = safeEmpId,
                employeeName = safeEmpName,
                description = cleanDesc,
                amount = amount,
                category = cleanCat,
                paymentSource = cleanSource,
                note = safeNote,
                rawVoiceText = safeRawVoice,
                pendingSync = queueSync,
                id = forcedId
            )
            if (queueSync) {
                LocalDemoMemory.enqueuePendingOp(
                    type = "EXPENSE",
                    storeId = storeId,
                    payload = org.json.JSONObject().apply {
                        put("expenseId", created.id)
                        put("shiftId", safeShiftId)
                        put("employeeId", safeEmpId)
                        put("employeeName", safeEmpName)
                        put("description", cleanDesc)
                        put("amount", amount)
                        put("category", cleanCat)
                        put("paymentSource", cleanSource)
                        put("note", safeNote.orEmpty())
                        put("rawVoiceText", safeRawVoice.orEmpty())
                    }
                )
            }
        }

        if (isUsingPlaceholderFirebase()) {
            saveLocalOffline(false, null)
            return@runCatching
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            saveLocalOffline(true, null)
            return@runCatching
        }

        val expenseRef = storesRef.document(storeId).collection("expenses").document()
        val shiftRef = storesRef.document(storeId).collection("shifts").document(safeShiftId)
        try {
            expenseRef.set(
                mapOf(
                    "description" to cleanDesc,
                    "amount" to amount,
                    "category" to cleanCat,
                    "paymentSource" to cleanSource,
                    "employeeId" to safeEmpId,
                    "employeeName" to safeEmpName,
                    "shiftId" to safeShiftId,
                    "note" to safeNote,
                    "rawVoiceText" to safeRawVoice,
                    "createdAt" to FieldValue.serverTimestamp()
                )
            ).await()
            saveLocalOffline(false, expenseRef.id)
            if (safeShiftId != "owner_shift") {
                runCatching {
                    shiftRef.update(
                        mapOf(
                            "totalExpenses" to FieldValue.increment(amount),
                            "expenseCount" to FieldValue.increment(1)
                        )
                    ).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                saveLocalOffline(true, expenseRef.id)
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("No tienes permisos en Firestore para guardar egresos o el negocio está bloqueado.")
                }
                throw err
            }
        }
    }

    suspend fun updateSale(
        storeId: String,
        sale: Sale,
        itemName: String,
        amount: Double,
        note: String?,
        isOwner: Boolean
    ): Result<Unit> = runCatching {
        if (!isOwner) {
            throw SecurityException("Solo el dueño puede editar ingresos.")
        }
        val cleanItem = itemName.trim().take(120)
        val cleanNote = note?.trim()?.ifBlank { null }?.take(160)
        require(cleanItem.isNotBlank()) { "Ingresa el concepto o producto del ingreso." }
        require(amount > 0.0 && amount < 100000.0) { "El monto debe ser mayor a 0 y menor a S/ 100,000." }

        val delta = LocalDemoMemory.updateSale(
            storeId = storeId,
            saleId = sale.id,
            itemName = cleanItem,
            amount = amount,
            note = cleanNote,
            pendingSync = !isUsingPlaceholderFirebase() && (!isDeviceOnline() || auth.currentUser == null || sale.pendingSync)
        )

        if (isUsingPlaceholderFirebase() || sale.pendingSync) {
            return@runCatching
        }

        val queueUpdate = {
            LocalDemoMemory.enqueuePendingOp(
                type = "SALE_UPDATE",
                storeId = storeId,
                payload = org.json.JSONObject().apply {
                    put("saleId", sale.id)
                    put("shiftId", sale.shiftId.ifBlank { "owner_shift" })
                    put("itemName", cleanItem)
                    put("amount", amount)
                    put("delta", delta)
                    put("note", cleanNote.orEmpty())
                }
            )
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            queueUpdate()
            return@runCatching
        }

        try {
            storesRef.document(storeId).collection("sales").document(sale.id)
                .update(
                    mapOf(
                        "itemName" to cleanItem,
                        "amount" to amount,
                        "note" to cleanNote
                    )
                ).await()
            if (sale.shiftId.isNotBlank() && sale.shiftId != "owner_shift" && delta != 0.0) {
                runCatching {
                    storesRef.document(storeId).collection("shifts").document(sale.shiftId)
                        .update("totalSales", FieldValue.increment(delta)).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                queueUpdate()
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("Solo el dueño puede editar ingresos en Firestore.")
                }
                throw err
            }
        }
    }

    suspend fun deleteSale(
        storeId: String,
        sale: Sale,
        isOwner: Boolean
    ): Result<Unit> = runCatching {
        if (!isOwner) {
            throw SecurityException("Solo el dueño puede eliminar ingresos.")
        }
        val wasPendingOnly = sale.pendingSync
        LocalDemoMemory.deleteSale(storeId, sale.id)
        if (isUsingPlaceholderFirebase() || wasPendingOnly) {
            return@runCatching
        }

        val queueDelete = {
            LocalDemoMemory.enqueuePendingOp(
                type = "SALE_DELETE",
                storeId = storeId,
                payload = org.json.JSONObject().apply {
                    put("saleId", sale.id)
                    put("shiftId", sale.shiftId.ifBlank { "owner_shift" })
                    put("amount", sale.amount)
                }
            )
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            queueDelete()
            return@runCatching
        }

        try {
            storesRef.document(storeId).collection("sales").document(sale.id).delete().await()
            if (sale.shiftId.isNotBlank() && sale.shiftId != "owner_shift") {
                runCatching {
                    storesRef.document(storeId).collection("shifts").document(sale.shiftId)
                        .update(
                            mapOf(
                                "totalSales" to FieldValue.increment(-sale.amount),
                                "saleCount" to FieldValue.increment(-1)
                            )
                        ).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                queueDelete()
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("Solo el dueño puede eliminar ingresos en Firestore.")
                }
                throw err
            }
        }
    }

    suspend fun deleteExpense(storeId: String, expense: Expense): Result<Unit> = runCatching {
        LocalDemoMemory.deleteExpense(storeId, expense.id)
        if (isUsingPlaceholderFirebase() || expense.pendingSync || !isDeviceOnline() || auth.currentUser == null) {
            return@runCatching
        }
        storesRef.document(storeId).collection("expenses").document(expense.id).delete().await()
    }

    suspend fun closeShift(
        storeId: String,
        shiftId: String,
        sentWhatsapp: Boolean,
        closedWithoutWhatsapp: Boolean = false
    ): Result<Unit> = runCatching {
        LocalDemoMemory.closeShift(storeId, shiftId, sentWhatsapp, closedWithoutWhatsapp)
        if (isUsingPlaceholderFirebase() || shiftId == "owner_shift") return@runCatching
        if (!isDeviceOnline() || auth.currentUser == null) {
            LocalDemoMemory.enqueuePendingOp(
                type = "CLOSE_SHIFT",
                storeId = storeId,
                payload = org.json.JSONObject().apply {
                    put("shiftId", shiftId)
                    put("sentWhatsapp", sentWhatsapp)
                    put("closedWithoutWhatsapp", closedWithoutWhatsapp)
                }
            )
            return@runCatching
        }
        storesRef.document(storeId).collection("shifts").document(shiftId)
            .set(
                mapOf(
                    "closedAt" to FieldValue.serverTimestamp(),
                    "sentWhatsapp" to sentWhatsapp,
                    "closedWithoutWhatsapp" to closedWithoutWhatsapp
                ),
                SetOptions.merge()
            ).await()
    }

    suspend fun verifyOwnerPin(storeId: String, plainPin: String): Boolean {
        if (isUsingPlaceholderFirebase() || !isDeviceOnline()) {
            val store = LocalDemoMemory.findStore(storeId) ?: return false
            return PinHasher.verifyPin(plainPin, store.pinHash)
        }
        return runCatching {
            val snap = storesRef.document(storeId).get().await()
            val hash = snap.getString("pinHash") ?: LocalDemoMemory.findStore(storeId)?.pinHash ?: return false
            PinHasher.verifyPin(plainPin, hash)
        }.getOrElse {
            val cached = LocalDemoMemory.findStore(storeId) ?: return false
            PinHasher.verifyPin(plainPin, cached.pinHash)
        }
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
        val updated = storesRef.document(storeId).get().await().toObject(Store::class.java)?.copy(id = storeId)
        if (updated != null) LocalDemoMemory.cacheStoreSnapshot(updated)
        updated
    }

    fun observeStoreCatalog(storeId: String): Flow<List<CatalogItem>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.catalogFlow(storeId)
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.catalogFlow(storeId).collect { trySend(it) }
            }
            val reg = storesRef.document(storeId).collection("catalog")
                .addSnapshotListener { snap, _ ->
                    if (snap != null) {
                        val list = snap.documents.mapNotNull { it.toObject(CatalogItem::class.java)?.copy(id = it.id) }
                        LocalDemoMemory.mergeRemoteCatalog(storeId, list)
                    }
                }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
        }
    }

    fun observeStoreShifts(storeId: String): Flow<List<Shift>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.shiftsFlow(storeId)
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.shiftsFlow(storeId).collect { trySend(it) }
            }
            val reg = storesRef.document(storeId).collection("shifts")
                .orderBy("openedAt", Query.Direction.DESCENDING)
                .limit(100)
                .addSnapshotListener { snap, _ ->
                    if (snap != null) {
                        val list = snap.documents.mapNotNull { it.toObject(Shift::class.java)?.copy(id = it.id) }
                        LocalDemoMemory.mergeRemoteShifts(storeId, list)
                    }
                }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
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
        val safeId = normalizedKey.replace(Regex("[^a-z0-9]+"), "_").trim('_').ifBlank { "prod_${System.currentTimeMillis()}" }
        val docId = itemId?.takeIf { it.isNotBlank() && it.matches(Regex("^[a-zA-Z0-9_\\-]+$")) } ?: safeId

        val saveLocal = { queueSync: Boolean ->
            LocalDemoMemory.saveProduct(
                storeId = storeId,
                name = name.trim(),
                normalizedKey = normalizedKey,
                barcode = barcode.trim(),
                referencePrice = referencePrice,
                note = note?.trim()?.ifBlank { null },
                trackStock = trackStock,
                stock = stock.coerceAtLeast(0),
                itemId = docId,
                photoBase64 = photoBase64,
                pendingSync = queueSync
            )
            if (queueSync) {
                LocalDemoMemory.enqueuePendingOp(
                    type = "CATALOG_SAVE",
                    storeId = storeId,
                    payload = org.json.JSONObject().apply {
                        put("docId", docId)
                        put("name", name.trim())
                        put("normalizedKey", normalizedKey)
                        put("barcode", barcode.trim())
                        put("referencePrice", referencePrice)
                        put("note", note?.trim().orEmpty())
                        put("trackStock", trackStock)
                        put("stock", if (trackStock) stock.coerceAtLeast(0) else 0)
                        put("photoBase64", photoBase64.orEmpty())
                    }
                )
            }
        }

        if (isUsingPlaceholderFirebase()) {
            saveLocal(false)
            return@runCatching
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            saveLocal(true)
            return@runCatching
        }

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
        try {
            storesRef.document(storeId).collection("catalog").document(docId)
                .set(payload, SetOptions.merge()).await()
            saveLocal(false)
        } catch (err: Exception) {
            if (isNetworkError(err)) saveLocal(true) else throw err
        }
    }

    suspend fun deleteCatalogProduct(storeId: String, itemId: String): Result<Unit> = runCatching {
        LocalDemoMemory.deleteProduct(storeId, itemId)
        if (isUsingPlaceholderFirebase() || !isDeviceOnline() || auth.currentUser == null) return@runCatching
        storesRef.document(storeId).collection("catalog").document(itemId).delete().await()
    }

    suspend fun setProductStock(storeId: String, itemId: String, newStock: Int): Result<Unit> = runCatching {
        val safeStock = newStock.coerceIn(0, 999999)
        LocalDemoMemory.setStock(storeId, itemId, safeStock)
        if (isUsingPlaceholderFirebase() || !isDeviceOnline() || auth.currentUser == null) return@runCatching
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
        LocalDemoMemory.adjustStock(storeId, itemId, delta)
        if (isUsingPlaceholderFirebase() || !isDeviceOnline() || auth.currentUser == null) return@runCatching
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
        observeStoreSales(storeId).map { list -> list.filter { it.shiftId == shiftId } }

    fun observeStoreSales(storeId: String): Flow<List<Sale>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.salesFlow(storeId)
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.salesFlow(storeId).collect { trySend(it) }
            }
            val reg = storesRef.document(storeId).collection("sales")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(200)
                .addSnapshotListener { snap, _ ->
                    if (snap != null) {
                        val list = snap.documents.mapNotNull { it.toObject(Sale::class.java)?.copy(id = it.id) }
                        LocalDemoMemory.mergeRemoteSales(storeId, list)
                    }
                }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
        }
    }

    fun observeStoreExpenses(
        storeId: String,
        isOwner: Boolean,
        employeeId: String = ""
    ): Flow<List<Expense>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.expensesFlow(storeId).map { list ->
                if (isOwner) list else list.filter { it.employeeId == employeeId && it.category != ExpenseCategory.PERSONAL.label }
            }
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.expensesFlow(storeId).collect { list ->
                    val filtered = if (isOwner) list else list.filter { it.employeeId == employeeId && it.category != ExpenseCategory.PERSONAL.label }
                    trySend(filtered)
                }
            }
            val query: Query = if (isOwner) {
                storesRef.document(storeId).collection("expenses")
                    .orderBy("createdAt", Query.Direction.DESCENDING)
                    .limit(200)
            } else {
                // Coincide exactamente con firestore.rules (staff solo lista sus egresos no-Personal)
                storesRef.document(storeId).collection("expenses")
                    .whereEqualTo("employeeId", employeeId)
                    .whereIn("category", listOf("Mercadería", "Servicios", "Otros"))
            }
            val reg = query.addSnapshotListener { snap, _ ->
                if (snap != null) {
                    val list = snap.documents
                        .mapNotNull { it.toObject(Expense::class.java)?.copy(id = it.id) }
                        .sortedByDescending { it.createdAt?.seconds ?: 0L }
                    LocalDemoMemory.mergeRemoteExpenses(storeId, list)
                }
            }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
        }
    }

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
        val cached = LocalDemoMemory.getEmployees(storeId)
        if (cached.isNotEmpty() || isUsingPlaceholderFirebase()) {
            trySend(cached)
        }
        if (isUsingPlaceholderFirebase()) {
            awaitClose {}
            return@callbackFlow
        }
        val reg = storesRef.document(storeId).collection("employees")
            .addSnapshotListener { snap, _ ->
                if (snap != null) {
                    val list = snap.documents
                        .mapNotNull { it.toObject(Employee::class.java)?.copy(id = it.id) }
                        .sortedByDescending { it.createdAt?.seconds ?: Long.MAX_VALUE }
                    LocalDemoMemory.cacheEmployeesSnapshot(storeId, list)
                    trySend(list)
                }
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
        LocalDemoMemory.upsertCachedEmployee(storeId, emp)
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

        val newPinHash = if (cleanPin.isNotEmpty()) PinHasher.hashPin(cleanPin) else null
        val empUpdate = mutableMapOf<String, Any>(
            "name" to cleanName,
            "role" to cleanRole,
            "staffUid" to targetUid,
            "staffEmail" to targetEmail,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (newPinHash != null) {
            empUpdate["pinHash"] = newPinHash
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
        LocalDemoMemory.updateEmployee(storeId, employee.id, cleanName, cleanRole, newPinHash)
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
        LocalDemoMemory.setEmployeeActive(storeId, employee.id, active)
    }

    /**
     * Elimina el acceso y ficha del colaborador SIN borrar sus ventas, egresos ni turnos pasados.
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
        LocalDemoMemory.deleteEmployee(storeId, employee.id)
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
        var fallbackReg: ListenerRegistration? = null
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
        if (isUsingPlaceholderFirebase() || !isDeviceOnline()) {
            return TrialConfig(trialCap = 100, registeredTrialCount = LocalDemoMemory.listStores("free_trial").size)
        }
        val snap = runCatching { trialConfigRef.get().await() }.getOrNull()
        return TrialConfig(
            trialCap = (snap?.getLong("trialCap") ?: 100L).toInt(),
            registeredTrialCount = (snap?.getLong("registeredTrialCount") ?: 0L).toInt(),
            supportWhatsapp = snap?.getString("supportWhatsapp") ?: "51987654321"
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
        for (sub in listOf("employees", "staff", "shifts", "sales", "expenses", "catalog")) {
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
        LocalDemoMemory.deleteStore(store.id)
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
            for (sub in listOf("employees", "staff", "shifts", "sales", "expenses", "catalog")) {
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
        LocalDemoMemory.clearAllStores()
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

data class PendingSyncOp(
    val id: String,
    val type: String,
    val storeId: String,
    val payloadJson: String,
    val createdAtMs: Long
)

/**
 * Persistencia offline local + cola de sincronización en SharedPreferences (org.json).
 * Permite iniciar sesión por PIN sin internet, registrar ventas/egresos/turnos offline y sincronizarlos al recuperar señal.
 */
object LocalDemoMemory {
    private const val PREFS_NAME = "vozcaja_offline_db_v2"
    private const val KEY_JSON = "db_snapshot"
    private const val KEY_LAST_EMAIL = "last_owner_email"
    private const val KEY_PENDING_OPS = "pending_sync_ops"

    private var prefs: android.content.SharedPreferences? = null
    private val stores = mutableListOf<Store>()
    private val employees = mutableMapOf<String, MutableList<Employee>>()
    private val salesByStore = mutableMapOf<String, MutableStateFlow<List<Sale>>>()
    private val expensesByStore = mutableMapOf<String, MutableStateFlow<List<Expense>>>()
    private val catalogByStore = mutableMapOf<String, MutableStateFlow<List<CatalogItem>>>()
    private val shiftsByStore = mutableMapOf<String, MutableStateFlow<List<Shift>>>()
    private val pendingOps = mutableListOf<PendingSyncOp>()
    private val pendingCountByStore = MutableStateFlow<Map<String, Int>>(emptyMap())

    fun init(context: Context) {
        if (prefs != null) return
        prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        loadFromPrefs()
    }

    fun getLastOwnerEmail(): String = prefs?.getString(KEY_LAST_EMAIL, "").orEmpty()

    fun saveLastOwnerEmail(email: String) {
        prefs?.edit()?.putString(KEY_LAST_EMAIL, email.trim().lowercase(Locale.US))?.apply()
    }

    fun pendingCountFlow(): StateFlow<Map<String, Int>> = pendingCountByStore

    fun pendingOpsFor(storeId: String): List<PendingSyncOp> =
        pendingOps.filter { it.storeId == storeId }.sortedBy { it.createdAtMs }

    fun enqueuePendingOp(type: String, storeId: String, payload: org.json.JSONObject) {
        pendingOps.add(
            PendingSyncOp(
                id = "op_${System.currentTimeMillis()}_${Random.nextInt(100, 999)}",
                type = type,
                storeId = storeId,
                payloadJson = payload.toString(),
                createdAtMs = System.currentTimeMillis()
            )
        )
        refreshPendingCounts()
        persistPendingOps()
    }

    fun removePendingOp(opId: String) {
        pendingOps.removeAll { it.id == opId }
        refreshPendingCounts()
        persistPendingOps()
    }

    fun removePendingOpsForField(storeId: String, field: String, value: String) {
        pendingOps.removeAll { op ->
            if (op.storeId != storeId) false
            else runCatching { org.json.JSONObject(op.payloadJson).optString(field) == value }.getOrDefault(false)
        }
        refreshPendingCounts()
        persistPendingOps()
    }

    private fun refreshPendingCounts() {
        pendingCountByStore.value = pendingOps.groupingBy { it.storeId }.eachCount()
    }

    fun findStore(storeId: String): Store? = stores.firstOrNull { it.id == storeId }

    fun cacheStoreSnapshot(store: Store) {
        val idx = stores.indexOfFirst { it.id == store.id }
        if (idx >= 0) stores[idx] = store else stores.add(0, store)
        persistToPrefs()
    }

    fun cacheEmployeesSnapshot(storeId: String, list: List<Employee>) {
        employees[storeId] = list.toMutableList()
        persistToPrefs()
    }

    fun upsertCachedEmployee(storeId: String, emp: Employee) {
        val list = employees.getOrPut(storeId) { mutableListOf() }
        val idx = list.indexOfFirst { it.id == emp.id }
        if (idx >= 0) list[idx] = emp else list.add(0, emp)
        persistToPrefs()
    }

    fun upsertCachedShift(storeId: String, shift: Shift) {
        val flow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val current = flow.value.toMutableList()
        val idx = current.indexOfFirst { it.id == shift.id }
        if (idx >= 0) current[idx] = shift else current.add(0, shift)
        flow.value = current
        persistToPrefs()
    }

    fun mergeRemoteSales(storeId: String, remote: List<Sale>) {
        val flow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun mergeRemoteExpenses(storeId: String, remote: List<Expense>) {
        val flow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun mergeRemoteCatalog(storeId: String, remote: List<CatalogItem>) {
        val flow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun mergeRemoteShifts(storeId: String, remote: List<Shift>) {
        val flow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun markSaleSynced(storeId: String, saleId: String) {
        val flow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        flow.value = flow.value.map { if (it.id == saleId) it.copy(pendingSync = false) else it }
        persistToPrefs()
    }

    fun markExpenseSynced(storeId: String, expenseId: String) {
        val flow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        flow.value = flow.value.map { if (it.id == expenseId) it.copy(pendingSync = false) else it }
        persistToPrefs()
    }

    fun markShiftSynced(storeId: String, shiftId: String) {
        val flow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        flow.value = flow.value.map { if (it.id == shiftId) it.copy(pendingSync = false) else it }
        persistToPrefs()
    }

    fun salesFlow(storeId: String): StateFlow<List<Sale>> =
        salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun expensesFlow(storeId: String): StateFlow<List<Expense>> =
        expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun catalogFlow(storeId: String): StateFlow<List<CatalogItem>> =
        catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun shiftsFlow(storeId: String): StateFlow<List<Shift>> =
        shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun recordSale(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        rawVoiceText: String,
        itemName: String,
        amount: Double,
        barcode: String? = null,
        note: String? = null,
        pendingSync: Boolean = false,
        id: String? = null
    ): Sale {
        val now = Timestamp.now()
        val sFlow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val resolvedId = id?.takeIf { it.isNotBlank() }
            ?: "sale_${System.currentTimeMillis()}_${Random.nextInt(100, 999)}"
        val sale = Sale(
            id = resolvedId,
            rawVoiceText = rawVoiceText,
            itemName = itemName,
            amount = amount,
            employeeId = employeeId,
            employeeName = employeeName,
            shiftId = shiftId,
            barcode = barcode,
            note = note,
            createdAt = now,
            pendingSync = pendingSync
        )
        sFlow.value = listOf(sale) + sFlow.value.filterNot { it.id == resolvedId }

        val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val existingShift = shFlow.value.firstOrNull { it.id == shiftId }
        if (existingShift != null) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) it.copy(totalSales = it.totalSales + amount, saleCount = it.saleCount + 1) else it
            }
        } else if (shiftId != "owner_shift") {
            shFlow.value = listOf(
                Shift(
                    id = shiftId,
                    employeeId = employeeId,
                    employeeName = employeeName,
                    openedAt = now,
                    totalSales = amount,
                    saleCount = 1,
                    pendingSync = pendingSync
                )
            ) + shFlow.value
        }

        val norm = Normalizer.normalize(itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .trim()
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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

    fun recordExpense(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        description: String,
        amount: Double,
        category: String,
        paymentSource: String,
        note: String? = null,
        rawVoiceText: String? = null,
        pendingSync: Boolean = false,
        id: String? = null
    ): Expense {
        val now = Timestamp.now()
        val eFlow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val resolvedId = id?.takeIf { it.isNotBlank() }
            ?: "exp_${System.currentTimeMillis()}_${Random.nextInt(100, 999)}"
        val exp = Expense(
            id = resolvedId,
            description = description,
            amount = amount,
            category = category,
            paymentSource = paymentSource,
            employeeId = employeeId,
            employeeName = employeeName,
            shiftId = shiftId,
            note = note,
            rawVoiceText = rawVoiceText,
            createdAt = now,
            pendingSync = pendingSync
        )
        eFlow.value = listOf(exp) + eFlow.value.filterNot { it.id == resolvedId }

        val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val existingShift = shFlow.value.firstOrNull { it.id == shiftId }
        if (existingShift != null) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) it.copy(totalExpenses = it.totalExpenses + amount, expenseCount = it.expenseCount + 1) else it
            }
        }

        persistToPrefs()
        return exp
    }

    fun updateSale(
        storeId: String,
        saleId: String,
        itemName: String,
        amount: Double,
        note: String?,
        pendingSync: Boolean = false
    ): Double {
        val sFlow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val existing = sFlow.value.firstOrNull { it.id == saleId } ?: return 0.0
        val delta = amount - existing.amount
        sFlow.value = sFlow.value.map {
            if (it.id == saleId) {
                it.copy(
                    itemName = itemName,
                    amount = amount,
                    note = note,
                    pendingSync = it.pendingSync || pendingSync
                )
            } else {
                it
            }
        }

        if (existing.shiftId != "owner_shift" && delta != 0.0) {
            val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
            shFlow.value = shFlow.value.map {
                if (it.id == existing.shiftId) {
                    it.copy(totalSales = (it.totalSales + delta).coerceAtLeast(0.0))
                } else {
                    it
                }
            }
        }

        // Si había una operación SALE pendiente offline con ese saleId, actualizar sus datos en cola
        for (idx in pendingOps.indices) {
            val op = pendingOps[idx]
            if (op.storeId == storeId && op.type == "SALE") {
                val obj = runCatching { org.json.JSONObject(op.payloadJson) }.getOrNull()
                if (obj?.optString("saleId") == saleId) {
                    obj.put("itemName", itemName)
                    obj.put("amount", amount)
                    obj.put("note", note.orEmpty())
                    pendingOps[idx] = op.copy(payloadJson = obj.toString())
                }
            }
        }
        persistPendingOps()
        persistToPrefs()
        return delta
    }

    fun deleteSale(storeId: String, saleId: String) {
        val sFlow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val target = sFlow.value.firstOrNull { it.id == saleId }
        sFlow.value = sFlow.value.filterNot { it.id == saleId }
        if (target != null && target.shiftId != "owner_shift") {
            val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
            shFlow.value = shFlow.value.map {
                if (it.id == target.shiftId) {
                    it.copy(
                        totalSales = (it.totalSales - target.amount).coerceAtLeast(0.0),
                        saleCount = (it.saleCount - 1).coerceAtLeast(0)
                    )
                } else {
                    it
                }
            }
        }
        removePendingOpsForField(storeId, "saleId", saleId)
        persistToPrefs()
    }

    fun deleteExpense(storeId: String, expenseId: String) {
        val eFlow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        eFlow.value = eFlow.value.filterNot { it.id == expenseId }
        persistToPrefs()
    }

    fun closeShift(storeId: String, shiftId: String, sentWhatsapp: Boolean, closedWithoutWhatsapp: Boolean) {
        val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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
        photoBase64: String? = null,
        pendingSync: Boolean = false
    ) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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
                        updatedAt = now,
                        pendingSync = pendingSync
                    )
                } else {
                    it
                }
            }
        } else {
            listOf(
                CatalogItem(
                    id = itemId?.takeIf { it.isNotBlank() } ?: "cat_${System.currentTimeMillis()}",
                    name = name,
                    normalizedKey = normalizedKey,
                    barcode = barcode,
                    referencePrice = referencePrice,
                    note = note,
                    trackStock = trackStock,
                    stock = if (trackStock) stock else 0,
                    lowStockThreshold = 3,
                    photoBase64 = photoBase64?.ifBlank { null },
                    salesCount = 0,
                    totalRevenue = 0.0,
                    updatedAt = now,
                    pendingSync = pendingSync
                )
            ) + cFlow.value
        }
        persistToPrefs()
    }

    fun deleteProduct(storeId: String, itemId: String) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        cFlow.value = cFlow.value.filterNot { it.id == itemId }
        persistToPrefs()
    }

    fun setStock(storeId: String, itemId: String, newStock: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val safe = newStock.coerceIn(0, 999999)
        cFlow.value = cFlow.value.map {
            if (it.id == itemId) it.copy(trackStock = true, stock = safe, updatedAt = now) else it
        }
        persistToPrefs()
    }

    fun adjustStock(storeId: String, itemId: String, delta: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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

    fun loginOwnerOffline(email: String, pin: String): Store {
        val store = stores.firstOrNull { it.ownerEmail.equals(email, ignoreCase = true) }
            ?: error("Sin internet y sin sesión guardada previamente para $email en este teléfono. Conéctate una vez para iniciar sesión.")
        if (!PinHasher.verifyPin(pin, store.pinHash)) {
            throw SecurityException("PIN de negocio incorrecto (modo sin internet).")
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
        expensesByStore.remove(storeId)
        catalogByStore.remove(storeId)
        shiftsByStore.remove(storeId)
        pendingOps.removeAll { it.storeId == storeId }
        refreshPendingCounts()
        persistToPrefs()
        persistPendingOps()
    }

    fun clearAllStores(): Int {
        val count = stores.size
        stores.clear()
        employees.clear()
        salesByStore.clear()
        expensesByStore.clear()
        catalogByStore.clear()
        shiftsByStore.clear()
        pendingOps.clear()
        refreshPendingCounts()
        persistToPrefs()
        persistPendingOps()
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
        employees[storeId]?.removeAll { it.id == empId }
        persistToPrefs()
    }

    fun loginEmployee(
        storeCodeRaw: String,
        employeeName: String,
        plainPin: String,
        queueOfflineOp: Boolean = false
    ): Pair<Store, Shift> {
        val store = stores.firstOrNull { it.code.equals(storeCodeRaw.trim(), ignoreCase = true) }
            ?: error("Sin internet o código no guardado aún en este dispositivo. Conéctate la primera vez.")
        if (!store.canOperate) return Pair(store, Shift())
        val normTarget = PinHasher.normalizeStaffName(employeeName)
        val emp = employees[store.id]?.firstOrNull {
            it.active && PinHasher.normalizeStaffName(it.name) == normTarget
        } ?: error("Colaborador no encontrado o deshabilitado en este dispositivo.")
        if (!PinHasher.verifyPin(plainPin, emp.pinHash)) {
            throw SecurityException("PIN de colaborador incorrecto.")
        }
        val shift = Shift(
            id = "shift_${System.currentTimeMillis()}_${Random.nextInt(100, 999)}",
            employeeId = emp.id,
            employeeName = emp.name,
            openedAt = Timestamp.now(),
            pendingSync = queueOfflineOp
        )
        val shFlow = shiftsByStore.getOrPut(store.id) { MutableStateFlow(emptyList()) }
        shFlow.value = listOf(shift) + shFlow.value
        if (queueOfflineOp) {
            enqueuePendingOp(
                type = "OPEN_SHIFT",
                storeId = store.id,
                payload = org.json.JSONObject().apply {
                    put("shiftId", shift.id)
                    put("employeeId", emp.id)
                    put("employeeName", emp.name)
                }
            )
        }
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
        root.put("version", 2)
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
                    put("staffUid", e.staffUid); put("staffEmail", e.staffEmail)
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
                    put("pendingSync", sl.pendingSync)
                })
            }
            salesObj.put(sid, arr)
        }
        root.put("sales", salesObj)

        val expObj = org.json.JSONObject()
        expensesByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { ex ->
                arr.put(org.json.JSONObject().apply {
                    put("id", ex.id); put("description", ex.description); put("amount", ex.amount)
                    put("category", ex.category); put("paymentSource", ex.paymentSource)
                    put("employeeId", ex.employeeId); put("employeeName", ex.employeeName)
                    put("shiftId", ex.shiftId); put("note", ex.note ?: ""); put("rawVoiceText", ex.rawVoiceText ?: "")
                    put("createdAtMs", ex.createdAt?.toDate()?.time ?: System.currentTimeMillis())
                    put("pendingSync", ex.pendingSync)
                })
            }
            expObj.put(sid, arr)
        }
        root.put("expenses", expObj)

        val shiftsObj = org.json.JSONObject()
        shiftsByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { sh ->
                arr.put(org.json.JSONObject().apply {
                    put("id", sh.id); put("employeeId", sh.employeeId); put("employeeName", sh.employeeName)
                    put("openedAtMs", sh.openedAt?.toDate()?.time ?: 0L)
                    put("closedAtMs", sh.closedAt?.toDate()?.time ?: 0L)
                    put("totalSales", sh.totalSales); put("saleCount", sh.saleCount)
                    put("totalExpenses", sh.totalExpenses); put("expenseCount", sh.expenseCount)
                    put("sentWhatsapp", sh.sentWhatsapp); put("closedWithoutWhatsapp", sh.closedWithoutWhatsapp)
                    put("pendingSync", sh.pendingSync)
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
                    put("pendingSync", c.pendingSync)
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
                    createdAt = Timestamp(Date(o.optLong("createdAtMs", System.currentTimeMillis())))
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
                            active = o.optBoolean("active", true),
                            staffUid = o.optString("staffUid", ""),
                            staffEmail = o.optString("staffEmail", "")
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
                            createdAt = Timestamp(Date(o.optLong("createdAtMs", System.currentTimeMillis()))),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                salesByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
            }
        }
        root.optJSONObject("expenses")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Expense>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Expense(
                            id = o.getString("id"),
                            description = o.optString("description"),
                            amount = o.optDouble("amount", 0.0),
                            category = o.optString("category", ExpenseCategory.MERCADERIA.label),
                            paymentSource = o.optString("paymentSource", ExpensePaymentSource.CAJA.value),
                            employeeId = o.optString("employeeId"),
                            employeeName = o.optString("employeeName"),
                            shiftId = o.optString("shiftId"),
                            note = o.optString("note").ifBlank { null },
                            rawVoiceText = o.optString("rawVoiceText").ifBlank { null },
                            createdAt = Timestamp(Date(o.optLong("createdAtMs", System.currentTimeMillis()))),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                expensesByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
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
                            openedAt = if (openMs > 0L) Timestamp(Date(openMs)) else null,
                            closedAt = if (closeMs > 0L) Timestamp(Date(closeMs)) else null,
                            totalSales = o.optDouble("totalSales", 0.0),
                            saleCount = o.optInt("saleCount", 0),
                            totalExpenses = o.optDouble("totalExpenses", 0.0),
                            expenseCount = o.optInt("expenseCount", 0),
                            sentWhatsapp = o.optBoolean("sentWhatsapp", false),
                            closedWithoutWhatsapp = o.optBoolean("closedWithoutWhatsapp", false),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                shiftsByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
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
                            totalRevenue = o.optDouble("totalRevenue", 0.0),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                catalogByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
            }
        }
        persistToPrefs()
    }

    fun exportCsvSales(storeId: String): String {
        val sb = StringBuilder("Tipo,Fecha,Detalle,Categoria,Origen,Monto_Soles,Responsable,Codigo\n")
        val fmt = java.text.SimpleDateFormat("dd/MM/yyyy HH:mm", Locale("es", "PE"))
        val clean = { v: String -> "\"${v.replace("\"", "\"\"")}\"" }
        salesByStore[storeId]?.value.orEmpty().forEach { sl ->
            val date = sl.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            sb.append(clean("INGRESO")).append(",")
                .append(clean(date)).append(",")
                .append(clean(sl.itemName)).append(",")
                .append(clean("Venta")).append(",")
                .append(clean("caja")).append(",")
                .append(String.format(Locale.US, "%.2f", sl.amount)).append(",")
                .append(clean(sl.employeeName)).append(",")
                .append(clean(sl.barcode.orEmpty())).append("\n")
        }
        expensesByStore[storeId]?.value.orEmpty().forEach { ex ->
            val date = ex.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            sb.append(clean("EGRESO")).append(",")
                .append(clean(date)).append(",")
                .append(clean(ex.description)).append(",")
                .append(clean(ex.category)).append(",")
                .append(clean(ex.paymentSource)).append(",")
                .append(String.format(Locale.US, "-%.2f", ex.amount)).append(",")
                .append(clean(ex.employeeName)).append(",")
                .append(clean("")).append("\n")
        }
        return sb.toString()
    }

    private fun persistPendingOps() {
        runCatching {
            val arr = org.json.JSONArray()
            pendingOps.forEach { op ->
                arr.put(org.json.JSONObject().apply {
                    put("id", op.id)
                    put("type", op.type)
                    put("storeId", op.storeId)
                    put("payloadJson", op.payloadJson)
                    put("createdAtMs", op.createdAtMs)
                })
            }
            prefs?.edit()?.putString(KEY_PENDING_OPS, arr.toString())?.apply()
        }
    }

    private fun persistToPrefs() {
        runCatching {
            prefs?.edit()?.putString(KEY_JSON, exportBackupJson(""))?.apply()
        }
    }

    private fun loadFromPrefs() {
        prefs?.getString(KEY_JSON, null)?.let { raw ->
            runCatching { restoreBackupJson(raw) }
        }
        prefs?.getString(KEY_PENDING_OPS, null)?.let { opsRaw ->
            runCatching {
                val arr = org.json.JSONArray(opsRaw)
                pendingOps.clear()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    pendingOps.add(
                        PendingSyncOp(
                            id = o.getString("id"),
                            type = o.getString("type"),
                            storeId = o.getString("storeId"),
                            payloadJson = o.getString("payloadJson"),
                            createdAtMs = o.optLong("createdAtMs", System.currentTimeMillis())
                        )
                    )
                }
                refreshPendingCounts()
            }
        }
    }
}
