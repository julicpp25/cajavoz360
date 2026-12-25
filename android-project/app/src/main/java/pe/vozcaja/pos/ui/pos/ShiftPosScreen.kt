package pe.vozcaja.pos.ui.pos

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.provider.Settings
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.barcode.QrBarcodeHelper
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.core.voice.MovementType
import pe.vozcaja.pos.core.voice.VoiceSaleParser
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper
import pe.vozcaja.pos.data.model.Expense
import pe.vozcaja.pos.data.model.ExpenseCategory
import pe.vozcaja.pos.data.model.ExpensePaymentSource
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import pe.vozcaja.pos.ui.theme.BrandIndigo
import pe.vozcaja.pos.ui.theme.WhatsappGreen
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private sealed class ShiftMovementRow(val sortMs: Long) {
    data class SaleRow(val sale: Sale, val ts: Long) : ShiftMovementRow(ts)
    data class ExpenseRow(val expense: Expense, val ts: Long) : ShiftMovementRow(ts)
}

private fun isDeviceOnline(context: Context): Boolean {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
    val network = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(network) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

private fun openOfflineVoiceSettings(context: Context) {
    val candidates = listOf(
        Intent("com.android.settings.VOICE_INPUT_SETTINGS"),
        Intent(Settings.ACTION_INPUT_METHOD_SETTINGS),
        Intent(Settings.ACTION_SETTINGS)
    )
    for (candidate in candidates) {
        if (runCatching { context.startActivity(candidate) }.isSuccess) break
    }
}

@Composable
fun ShiftPosScreen(
    store: Store?,
    shift: Shift?,
    isOwner: Boolean = true,
    repository: FirestoreRepository = remember { FirestoreRepository() },
    onOpenCatalog: () -> Unit,
    onLockCashier: () -> Unit = {},
    onLogout: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val activeStore = store ?: return
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }
    var online by remember { mutableStateOf(isDeviceOnline(context)) }
    DisposableEffect(context) {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { online = true }
            override fun onLost(network: Network) { online = isDeviceOnline(context) }
        }
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        runCatching { cm?.registerNetworkCallback(req, callback) }
        onDispose { runCatching { cm?.unregisterNetworkCallback(callback) } }
    }

    val salesFlow = remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
    val allSales by salesFlow.collectAsState(initial = emptyList())
    val savedSales = remember(allSales, shift?.id, isOwner) {
        if (!isOwner && shift != null) allSales.filter { it.shiftId == shift.id } else allSales
    }

    val empIdForExpenses = shift?.employeeId?.ifBlank { null }
        ?: activeStore.ownerUid.ifBlank { repository.currentUserUidOrFallback() }
    val expensesFlow = remember(activeStore.id, isOwner, empIdForExpenses) {
        repository.observeStoreExpenses(activeStore.id, isOwner, empIdForExpenses)
    }
    val allExpenses by expensesFlow.collectAsState(initial = emptyList())
    val shiftExpenses = remember(allExpenses, shift?.id, isOwner) {
        if (!isOwner && shift != null) allExpenses.filter { it.shiftId == shift.id } else allExpenses
    }

    val pendingSyncCount by remember(activeStore.id) { repository.observePendingSyncCount(activeStore.id) }
        .collectAsState(initial = 0)

    LaunchedEffect(online, pendingSyncCount) {
        if (online && pendingSyncCount > 0) {
            repository.syncPendingOfflineWrites(activeStore.id)
        }
    }

    val catalogFlow = remember(activeStore.id) { repository.observeStoreCatalog(activeStore.id) }
    val savedCatalog by catalogFlow.collectAsState(initial = emptyList())

    val totalIncome = savedSales.sumOf { it.amount }
    val totalExpenses = shiftExpenses.sumOf { it.amount }
    val cashExpenses = shiftExpenses
        .filter { it.paymentSource == ExpensePaymentSource.CAJA.value }
        .sumOf { it.amount }
    val netCash = totalIncome - cashExpenses

    val timelineRows = remember(savedSales, shiftExpenses) {
        val list = mutableListOf<ShiftMovementRow>()
        savedSales.forEach { s -> list.add(ShiftMovementRow.SaleRow(s, s.createdAt?.toDate()?.time ?: 0L)) }
        shiftExpenses.forEach { e -> list.add(ShiftMovementRow.ExpenseRow(e, e.createdAt?.toDate()?.time ?: 0L)) }
        list.sortedByDescending { it.sortMs }
    }

    var movementMode by remember { mutableStateOf("sale") } // "sale" o "expense"
    var expenseCategory by remember { mutableStateOf(ExpenseCategory.MERCADERIA) }
    var expenseSource by remember { mutableStateOf(ExpensePaymentSource.CAJA) }

    var voiceDraft by remember { mutableStateOf("") }
    var hasPendingSale by remember { mutableStateOf(false) }
    var isSavingMovement by remember { mutableStateOf(false) }
    var pendingRawText by remember { mutableStateOf("") }
    var pendingItemName by remember { mutableStateOf("") }
    var pendingAmountText by remember { mutableStateOf("") }
    var pendingNote by remember { mutableStateOf("") }
    var pendingBarcode by remember { mutableStateOf<String?>(null) }

    var quickPickOpen by remember { mutableStateOf(false) }
    var ownerPinDialogOpen by remember { mutableStateOf(false) }
    var ownerPinDraft by remember { mutableStateOf("") }
    var ownerPinError by remember { mutableStateOf<String?>(null) }

    var saleToEdit by remember { mutableStateOf<Sale?>(null) }
    var editSaleName by remember { mutableStateOf("") }
    var editSaleAmount by remember { mutableStateOf("") }
    var editSaleNote by remember { mutableStateOf("") }
    var editSaleError by remember { mutableStateOf<String?>(null) }
    var saleToDelete by remember { mutableStateOf<Sale?>(null) }

    var statusMessage by remember { mutableStateOf<String?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    fun openManualMovement(targetMode: String) {
        movementMode = targetMode
        if (targetMode == "expense" && !isOwner && expenseCategory == ExpenseCategory.PERSONAL) {
            expenseCategory = ExpenseCategory.OTROS
        }
        pendingRawText = if (targetMode == "expense") "Egreso manual" else "Registro manual"
        pendingItemName = ""
        pendingAmountText = ""
        pendingNote = ""
        pendingBarcode = null
        hasPendingSale = true
        errorMessage = null
        statusMessage = if (targetMode == "expense") {
            "Completa el concepto y monto del egreso."
        } else {
            "Completa el producto y monto de la venta."
        }
    }

    fun loadForConfirmation(rawText: String, forcedMode: String? = null) {
        val clean = rawText.trim()
        if (clean.isBlank()) return
        val parsed = VoiceSaleParser.parseMovement(clean)
        val effectiveMode = when {
            forcedMode != null -> forcedMode
            parsed?.type == MovementType.EXPENSE -> "expense"
            movementMode == "expense" -> "expense"
            else -> "sale"
        }
        movementMode = effectiveMode
        if (effectiveMode == "expense") {
            val inferred = parsed?.takeIf { it.type == MovementType.EXPENSE }?.category
                ?: VoiceSaleParser.inferExpenseCategory(clean)
            expenseCategory = if (!isOwner && inferred == ExpenseCategory.PERSONAL) {
                ExpenseCategory.OTROS
            } else {
                inferred
            }
        }
        pendingRawText = clean
        pendingItemName = parsed?.itemName ?: clean
        pendingAmountText = parsed?.let {
            String.format(Locale.US, "%.2f", it.amount).removeSuffix(".00")
        } ?: ""
        pendingNote = ""
        pendingBarcode = null
        hasPendingSale = true
        errorMessage = if (parsed == null) {
            "No detecté el monto exacto. Ingresa el monto abajo y pulsa Guardar."
        } else null
        statusMessage = if (effectiveMode == "expense") "Verifica el egreso antes de guardar." else "Verifica los datos antes de guardar."
        voiceDraft = ""
    }

    fun confirmAndSaveMovement() {
        if (isSavingMovement) return
        val amount = pendingAmountText.trim().replace(',', '.').toDoubleOrNull()
        val itemName = pendingItemName.trim()
        if (itemName.isBlank()) {
            errorMessage = if (movementMode == "expense") "Ingresa el detalle del egreso." else "Ingresa el nombre."
            return
        }
        if (amount == null || amount <= 0.0) {
            errorMessage = "Ingresa un monto válido mayor a 0."
            return
        }
        val safeOwnerUid = activeStore.ownerUid.ifBlank { repository.currentUserUidOrFallback() }
        val activeShift = shift?.let {
            it.copy(
                id = it.id.ifBlank { "owner_shift" },
                employeeId = it.employeeId.ifBlank { safeOwnerUid },
                employeeName = it.employeeName.ifBlank { if (isOwner) "Dueño" else "Colaborador" }
            )
        } ?: Shift(
            id = "owner_shift",
            employeeId = safeOwnerUid,
            employeeName = "Dueño"
        )

        isSavingMovement = true
        scope.launch {
            try {
                if (movementMode == "expense") {
                    repository.recordExpense(
                        storeId = activeStore.id,
                        shiftId = activeShift.id,
                        employeeId = activeShift.employeeId,
                        employeeName = activeShift.employeeName,
                        description = itemName,
                        amount = amount,
                        category = expenseCategory.label,
                        paymentSource = expenseSource.value,
                        isOwner = isOwner,
                        note = pendingNote.trim().ifBlank { null },
                        rawVoiceText = pendingRawText.ifBlank { null }
                    ).onSuccess {
                        hasPendingSale = false
                        pendingRawText = ""
                        pendingItemName = ""
                        pendingAmountText = ""
                        pendingNote = ""
                        pendingBarcode = null
                        errorMessage = null
                        statusMessage = "Egreso guardado: $itemName (-S/ ${String.format(Locale("es", "PE"), "%.2f", amount)})"
                    }.onFailure { err ->
                        errorMessage = err.message ?: "No se pudo guardar el egreso."
                    }
                } else {
                    val rawToStore = pendingRawText.ifBlank { "$itemName, $amount soles" }
                    repository.recordVoiceSale(
                        storeId = activeStore.id,
                        shiftId = activeShift.id,
                        employeeId = activeShift.employeeId,
                        employeeName = activeShift.employeeName,
                        rawVoiceText = rawToStore,
                        itemName = itemName,
                        amount = amount,
                        barcode = pendingBarcode,
                        note = pendingNote.trim().ifBlank { null }
                    ).onSuccess {
                        hasPendingSale = false
                        pendingRawText = ""
                        pendingItemName = ""
                        pendingAmountText = ""
                        pendingNote = ""
                        pendingBarcode = null
                        errorMessage = null
                        statusMessage = "Venta guardada: $itemName (+S/ ${String.format(Locale("es", "PE"), "%.2f", amount)})"
                    }.onFailure { err ->
                        errorMessage = err.message ?: "No se pudo guardar la venta."
                    }
                }
            } finally {
                isSavingMovement = false
            }
        }
    }

    val scanLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        val code = result.contents?.trim().orEmpty()
        if (code.isBlank()) return@rememberLauncherForActivityResult
        movementMode = "sale"
        val match = QrBarcodeHelper.findCatalogMatch(code, savedCatalog)
        if (match != null) {
            pendingRawText = "Escaneo: ${match.name} ($code)"
            pendingItemName = match.name
            pendingAmountText = String.format(Locale.US, "%.2f", match.referencePrice).removeSuffix(".00")
            pendingNote = match.note.orEmpty()
            pendingBarcode = match.barcode.ifBlank { code }
            hasPendingSale = true
            errorMessage = null
            statusMessage = "Escaneado: ${match.name} (S/ ${String.format(Locale("es", "PE"), "%.2f", match.referencePrice)})"
        } else {
            pendingRawText = "Código escaneado: $code"
            pendingItemName = ""
            pendingAmountText = ""
            pendingNote = ""
            pendingBarcode = code
            hasPendingSale = true
            errorMessage = null
            statusMessage = "Código $code leído. Completa nombre y monto para cobrar."
        }
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            scanLauncher.launch(
                ScanOptions().apply {
                    setDesiredBarcodeFormats(ScanOptions.ALL_CODE_TYPES)
                    setPrompt("Escanea código de barras o QR del producto")
                    setBeepEnabled(true)
                    setOrientationLocked(false)
                }
            )
        } else {
            errorMessage = "Permite el acceso a la cámara para escanear códigos de barras y QR."
        }
    }

    fun launchBarcodeScanner() {
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) {
            scanLauncher.launch(
                ScanOptions().apply {
                    setDesiredBarcodeFormats(ScanOptions.ALL_CODE_TYPES)
                    setPrompt("Escanea código de barras o QR del producto")
                    setBeepEnabled(true)
                    setOrientationLocked(false)
                }
            )
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    val voiceLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            val heard = matches?.firstOrNull().orEmpty()
            if (heard.isNotBlank()) loadForConfirmation(heard)
            else errorMessage = "No se escuchó ninguna frase. Intenta nuevamente."
        } else if (!isDeviceOnline(context)) {
            errorMessage = "Sin conexión y sin paquete de voz offline. Descarga Español offline en Ajustes o toca ${rubric.labelCatalog}."
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .imePadding()
            .padding(horizontal = 18.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (!online || pendingSyncCount > 0) {
                item(key = "offline_banner") {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color(0xFFFFFBEB))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (!online) "Sin internet · guardado local (${pendingSyncCount} por subir)"
                            else "${pendingSyncCount} registros pendientes de subir...",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF92400E),
                            modifier = Modifier.weight(1f)
                        )
                        if (!online) {
                            TextButton(
                                onClick = { openOfflineVoiceSettings(context) },
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)
                            ) {
                                Text("Voz offline", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }

            // Balance Hero Card con Ingresos, Egresos y Efectivo neto en caja
            item(key = "hero_card") {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(
                            Brush.linearGradient(
                                colors = listOf(
                                    MaterialTheme.colorScheme.primary,
                                    BrandIndigo
                                )
                            )
                        )
                        .padding(horizontal = 16.dp, vertical = 14.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = activeStore.name,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                )
                                Text(
                                    text = "${rubric.labelStaff}: ${shift?.employeeName ?: "Dueño"}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color.White.copy(alpha = 0.85f)
                                )
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                IconButton(onClick = onLockCashier, modifier = Modifier.size(34.dp)) {
                                    Icon(
                                        imageVector = Icons.Default.Lock,
                                        contentDescription = "Cambiar cajero",
                                        tint = Color.White,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                                OutlinedButton(
                                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.45f)),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                                    shape = RoundedCornerShape(12.dp),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                    onClick = { if (savedCatalog.isNotEmpty()) quickPickOpen = true else onOpenCatalog() }
                                ) {
                                    Text(rubric.labelCatalog, style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                        Text(
                            text = String.format(Locale("es", "PE"), "S/ %.2f", netCash),
                            style = MaterialTheme.typography.headlineLarge,
                            fontWeight = FontWeight.ExtraBold,
                            color = Color.White
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "Ingresos (${savedSales.size}): +S/ ${String.format(Locale("es", "PE"), "%.2f", totalIncome)}",
                                style = MaterialTheme.typography.labelMedium,
                                color = Color.White.copy(alpha = 0.92f)
                            )
                            Text(
                                text = "Egresos (${shiftExpenses.size}): -S/ ${String.format(Locale("es", "PE"), "%.2f", totalExpenses)}",
                                style = MaterialTheme.typography.labelMedium,
                                color = Color(0xFFFECACA),
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            // Toggle rápido Ingreso (Venta) vs Egreso (Gasto / Compra) + Escáner QR/Barras
            item(key = "mode_toggle") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    FilterChip(
                        selected = movementMode == "sale",
                        onClick = { movementMode = "sale" },
                        label = { Text("Ingreso (+)") },
                        modifier = Modifier.weight(1f)
                    )
                    FilterChip(
                        selected = movementMode == "expense",
                        onClick = {
                            movementMode = "expense"
                            if (!isOwner && expenseCategory == ExpenseCategory.PERSONAL) {
                                expenseCategory = ExpenseCategory.OTROS
                            }
                        },
                        label = { Text("Egreso (-)") },
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedButton(
                        onClick = { launchBarcodeScanner() },
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
                    ) {
                        Icon(Icons.Default.QrCodeScanner, contentDescription = "Escanear", modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Escanear", style = MaterialTheme.typography.labelMedium)
                    }
                }
            }

            if (!hasPendingSale) {
                item(key = "mic_block") {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Box(
                            modifier = Modifier
                                .size(92.dp)
                                .clip(CircleShape)
                                .background(
                                    if (movementMode == "expense") Color(0xFFFEE2E2)
                                    else MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.7f)
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Button(
                                onClick = {
                                    val currentlyOnline = isDeviceOnline(context)
                                    online = currentlyOnline
                                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, if (currentlyOnline) "es-PE" else "es-US")
                                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, if (currentlyOnline) "es-PE" else "es-US")
                                        if (!currentlyOnline) {
                                            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                                        }
                                        putExtra(
                                            RecognizerIntent.EXTRA_PROMPT,
                                            if (movementMode == "expense") "Ej. egreso gaseosas, doscientos soles" else "Ej. ${rubric.voiceExamples.first()}"
                                        )
                                    }
                                    runCatching { voiceLauncher.launch(intent) }.onFailure {
                                        errorMessage = if (!currentlyOnline) {
                                            "Sin red y sin paquete de voz offline. Descárgalo en Ajustes o escribe abajo."
                                        } else {
                                            "Voz no disponible ahora. Escribe abajo o usa Escanear."
                                        }
                                    }
                                },
                                colors = if (movementMode == "expense") {
                                    ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                                } else {
                                    ButtonDefaults.buttonColors()
                                },
                                shape = CircleShape,
                                contentPadding = PaddingValues(0.dp),
                                modifier = Modifier.size(74.dp)
                            ) {
                                Icon(Icons.Default.Mic, contentDescription = "Dictar", modifier = Modifier.size(34.dp))
                            }
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                        val samplePhrase = if (movementMode == "expense") "egreso compra mercaderia, 200 soles" else rubric.voiceExamples.first()
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (movementMode == "expense") Color(0xFFFEE2E2) else MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f),
                            modifier = Modifier.clickable { loadForConfirmation(samplePhrase, forcedMode = movementMode) }
                        ) {
                            Text(
                                text = "Toca mic o prueba: \"$samplePhrase\"",
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.Medium,
                                color = if (movementMode == "expense") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)
                            )
                        }
                    }
                }
            }

            item(key = "movement_form") {
                if (hasPendingSale) {
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        border = BorderStroke(
                            1.5.dp,
                            if (movementMode == "expense") MaterialTheme.colorScheme.error.copy(alpha = 0.6f)
                            else MaterialTheme.colorScheme.primary.copy(alpha = 0.5f)
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = if (movementMode == "expense") "Confirmar Egreso" else "Verifica antes de guardar",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = if (movementMode == "expense") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                            )
                            if (!pendingBarcode.isNullOrBlank()) {
                                Text(
                                    text = "Código: $pendingBarcode",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                OutlinedTextField(
                                    value = pendingItemName,
                                    onValueChange = { pendingItemName = it },
                                    label = { Text(if (movementMode == "expense") "Concepto del egreso" else rubric.labelCatalogSingular) },
                                    shape = RoundedCornerShape(10.dp),
                                    singleLine = true,
                                    modifier = Modifier.weight(1.4f)
                                )
                                OutlinedTextField(
                                    value = pendingAmountText,
                                    onValueChange = { pendingAmountText = it },
                                    label = { Text("S/") },
                                    shape = RoundedCornerShape(10.dp),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                    singleLine = true,
                                    modifier = Modifier.weight(0.8f)
                                )
                            }
                            if (movementMode == "expense") {
                                val availableCategories = remember(isOwner) {
                                    if (isOwner) ExpenseCategory.entries else ExpenseCategory.entries.filter { it != ExpenseCategory.PERSONAL }
                                }
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    items(availableCategories) { cat ->
                                        FilterChip(
                                            selected = expenseCategory == cat,
                                            onClick = { expenseCategory = cat },
                                            label = { Text(cat.label, style = MaterialTheme.typography.labelSmall) }
                                        )
                                    }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                                    ExpensePaymentSource.entries.forEach { src ->
                                        FilterChip(
                                            selected = expenseSource == src,
                                            onClick = { expenseSource = src },
                                            label = { Text("Sale de: ${src.label}", style = MaterialTheme.typography.labelSmall) },
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                }
                            }
                            OutlinedTextField(
                                value = pendingNote,
                                onValueChange = { pendingNote = it },
                                label = { Text(if (movementMode == "expense") "Nota / Comprobante (opcional)" else "${rubric.labelNote} (opcional)") },
                                shape = RoundedCornerShape(10.dp),
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                Button(
                                    onClick = { confirmAndSaveMovement() },
                                    enabled = !isSavingMovement,
                                    colors = if (movementMode == "expense") ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error) else ButtonDefaults.buttonColors(),
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Text(
                                        when {
                                            isSavingMovement -> "  Guardando..."
                                            movementMode == "expense" -> "  Guardar egreso"
                                            else -> "  Guardar venta"
                                        }
                                    )
                                }
                                OutlinedButton(
                                    shape = RoundedCornerShape(10.dp),
                                    enabled = !isSavingMovement,
                                    onClick = {
                                        hasPendingSale = false
                                        pendingBarcode = null
                                        errorMessage = null
                                    }
                                ) { Text("Descartar") }
                            }
                        }
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            OutlinedTextField(
                                value = voiceDraft,
                                onValueChange = { voiceDraft = it },
                                label = {
                                    Text(if (movementMode == "expense") "Ej. pago gaseosa 200" else "O escribe ej. ${rubric.voiceExamples.first()}")
                                },
                                shape = RoundedCornerShape(12.dp),
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            Button(
                                onClick = { loadForConfirmation(voiceDraft, forcedMode = movementMode) },
                                enabled = voiceDraft.isNotBlank(),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.height(54.dp)
                            ) { Text("Revisar") }
                        }
                        OutlinedButton(
                            onClick = { openManualMovement(movementMode) },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(
                                1.dp,
                                if (movementMode == "expense") MaterialTheme.colorScheme.error.copy(alpha = 0.55f)
                                else MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)
                            ),
                            colors = ButtonDefaults.outlinedButtonColors(
                                contentColor = if (movementMode == "expense") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = if (movementMode == "expense") "+ Anotar egreso manual" else "+ Anotar ingreso manual",
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            if (errorMessage != null || statusMessage != null) {
                item(key = "feedback_messages") {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        errorMessage?.let { Text(text = it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                        statusMessage?.let { Text(text = it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium) }
                    }
                }
            }

            if (timelineRows.isEmpty()) {
                item(key = "empty_timeline") {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Box(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 28.dp, horizontal = 16.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("Aún no hay movimientos en este turno.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            } else {
                items(
                    items = timelineRows,
                    key = { row ->
                        when (row) {
                            is ShiftMovementRow.SaleRow -> "s_" + row.sale.id.ifBlank { "${row.ts}_${row.sale.itemName}" }
                            is ShiftMovementRow.ExpenseRow -> "e_" + row.expense.id.ifBlank { "${row.ts}_${row.expense.description}" }
                        }
                    }
                ) { row ->
                    when (row) {
                        is ShiftMovementRow.SaleRow -> {
                            val sale = row.sale
                            Card(
                                shape = RoundedCornerShape(14.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = sale.itemName + (if (!sale.note.isNullOrBlank()) " · ${sale.note}" else ""),
                                            fontWeight = FontWeight.Bold
                                        )
                                        Text(
                                            text = "\"${sale.rawVoiceText}\" · ${sale.employeeName}" +
                                                (if (sale.pendingSync) " · Pendiente nube" else ""),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            text = String.format(Locale("es", "PE"), "+S/ %.2f", sale.amount),
                                            fontWeight = FontWeight.Bold,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        if (isOwner) {
                                            IconButton(
                                                onClick = {
                                                    saleToEdit = sale
                                                    editSaleName = sale.itemName
                                                    editSaleAmount = String.format(Locale.US, "%.2f", sale.amount).removeSuffix(".00")
                                                    editSaleNote = sale.note.orEmpty()
                                                    editSaleError = null
                                                },
                                                modifier = Modifier.size(30.dp)
                                            ) {
                                                Icon(
                                                    imageVector = Icons.Default.Edit,
                                                    contentDescription = "Editar ingreso",
                                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                            }
                                            IconButton(
                                                onClick = { saleToDelete = sale },
                                                modifier = Modifier.size(30.dp)
                                            ) {
                                                Icon(
                                                    imageVector = Icons.Default.Delete,
                                                    contentDescription = "Eliminar ingreso",
                                                    tint = MaterialTheme.colorScheme.error,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        is ShiftMovementRow.ExpenseRow -> {
                            val exp = row.expense
                            Card(
                                shape = RoundedCornerShape(14.dp),
                                colors = CardDefaults.cardColors(containerColor = Color(0xFFFEF2F2)),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.3f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = exp.description,
                                            fontWeight = FontWeight.Bold,
                                            color = Color(0xFF7F1D1D)
                                        )
                                        Text(
                                            text = "Egreso · ${exp.category} · ${if (exp.paymentSource == "caja") "Caja" else "Externo"} · ${exp.employeeName}" +
                                                (if (exp.pendingSync) " · Pendiente nube" else ""),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = Color(0xFF991B1B)
                                        )
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            text = String.format(Locale("es", "PE"), "-S/ %.2f", exp.amount),
                                            fontWeight = FontWeight.Bold,
                                            color = MaterialTheme.colorScheme.error
                                        )
                                        if (isOwner) {
                                            IconButton(
                                                onClick = {
                                                    scope.launch {
                                                        repository.deleteExpense(activeStore.id, exp)
                                                    }
                                                },
                                                modifier = Modifier.size(32.dp)
                                            ) {
                                                Icon(
                                                    imageVector = Icons.Default.Delete,
                                                    contentDescription = "Borrar egreso",
                                                    tint = MaterialTheme.colorScheme.error,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if (!hasPendingSale) {
            // Control de cierre: el colaborador solo cierra enviando resumen por WhatsApp (o PIN del dueño si falla WhatsApp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsappGreen),
                    shape = RoundedCornerShape(14.dp),
                    onClick = {
                        val now = SimpleDateFormat("HH:mm", Locale("es", "PE")).format(Date())
                        val text = WhatsappShareHelper.buildShiftSummaryText(
                            storeName = activeStore.name,
                            storeCode = activeStore.code,
                            employeeName = shift?.employeeName ?: "Dueño",
                            openedTime = "Inicio",
                            closedTime = now,
                            saleCount = savedSales.size,
                            totalSales = totalIncome,
                            expenseCount = shiftExpenses.size,
                            totalExpenses = totalExpenses,
                            cashExpenses = cashExpenses
                        )
                        scope.launch {
                            shift?.id?.let { repository.closeShift(activeStore.id, it, sentWhatsapp = true, closedWithoutWhatsapp = false) }
                        }
                        WhatsappShareHelper.openWhatsappChat(context, activeStore.whatsapp, text)
                        if (!isOwner) onLogout()
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Text(if (isOwner) "Cerrar y WhatsApp" else "Cerrar turno y enviar por WhatsApp", fontWeight = FontWeight.Bold)
                }
                if (isOwner) {
                    OutlinedButton(shape = RoundedCornerShape(14.dp), onClick = onLogout) { Text("Salir") }
                }
            }

            if (!isOwner) {
                TextButton(
                    onClick = {
                        if (savedSales.isEmpty() && shiftExpenses.isEmpty()) {
                            scope.launch {
                                shift?.id?.let { repository.closeShift(activeStore.id, it, sentWhatsapp = false, closedWithoutWhatsapp = true) }
                            }
                            onLogout()
                        } else {
                            ownerPinDialogOpen = true
                        }
                    },
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                ) {
                    Text(
                        if (savedSales.isEmpty() && shiftExpenses.isEmpty()) "Cerrar turno sin movimientos" else "Salir sin WhatsApp (PIN dueño)",
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        }
    }

    if (quickPickOpen) {
        AlertDialog(
            onDismissRequest = { quickPickOpen = false },
            title = { Text("Elegir de ${rubric.labelCatalog}") },
            text = {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(savedCatalog, key = { it.id }) { item ->
                        val thumb = remember(item.photoBase64) {
                            ReportExportHelper.decodeBase64Bitmap(item.photoBase64)?.asImageBitmap()
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    movementMode = "sale"
                                    pendingRawText = "${rubric.labelCatalogSingular}: ${item.name}"
                                    pendingItemName = item.name
                                    pendingAmountText = String.format(Locale.US, "%.2f", item.referencePrice).removeSuffix(".00")
                                    pendingNote = item.note.orEmpty()
                                    pendingBarcode = item.barcode.ifBlank { null }
                                    hasPendingSale = true
                                    quickPickOpen = false
                                }
                                .padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (thumb != null) {
                                Image(
                                    bitmap = thumb,
                                    contentDescription = item.name,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier
                                        .size(38.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                )
                                Spacer(modifier = Modifier.size(10.dp))
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.name, fontWeight = FontWeight.Medium)
                                Text(
                                    if (item.trackStock) "Stock: ${item.stock}" else "Sin control de stock",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Text(String.format(Locale("es", "PE"), "S/ %.2f", item.referencePrice), fontWeight = FontWeight.SemiBold)
                        }
                        HorizontalDivider()
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    quickPickOpen = false
                    onOpenCatalog()
                }) { Text(if (isOwner) "Administrar" else "Ver lista") }
            },
            dismissButton = {
                TextButton(onClick = { quickPickOpen = false }) { Text("Cerrar") }
            }
        )
    }

    if (ownerPinDialogOpen) {
        AlertDialog(
            onDismissRequest = { ownerPinDialogOpen = false },
            title = { Text("Autorización del dueño") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("El turno quedará registrado como cerrado sin WhatsApp.", style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(
                        value = ownerPinDraft,
                        onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) ownerPinDraft = it },
                        label = { Text("PIN del dueño") },
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        singleLine = true
                    )
                    ownerPinError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        if (repository.verifyOwnerPin(activeStore.id, ownerPinDraft)) {
                            shift?.id?.let { repository.closeShift(activeStore.id, it, sentWhatsapp = false, closedWithoutWhatsapp = true) }
                            ownerPinDialogOpen = false
                            ownerPinDraft = ""
                            ownerPinError = null
                            onLogout()
                        } else {
                            ownerPinError = "PIN incorrecto."
                        }
                    }
                }) { Text("Autorizar") }
            },
            dismissButton = {
                TextButton(onClick = { ownerPinDialogOpen = false; ownerPinError = null }) { Text("Cancelar") }
            }
        )
    }

    if (isOwner && saleToEdit != null) {
        val target = saleToEdit!!
        AlertDialog(
            onDismissRequest = { saleToEdit = null; editSaleError = null },
            title = { Text("Corregir ingreso") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Solo el dueño puede editar un ingreso registrado por error.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedTextField(
                        value = editSaleName,
                        onValueChange = { editSaleName = it },
                        label = { Text(rubric.labelCatalogSingular) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editSaleAmount,
                        onValueChange = { editSaleAmount = it },
                        label = { Text("Monto (S/)") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editSaleNote,
                        onValueChange = { editSaleNote = it },
                        label = { Text("Nota / motivo (opcional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    editSaleError?.let {
                        Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val cleanName = editSaleName.trim()
                    val nextAmount = editSaleAmount.trim().replace(',', '.').toDoubleOrNull()
                    if (cleanName.isBlank()) {
                        editSaleError = "Ingresa el producto o concepto."
                        return@Button
                    }
                    if (nextAmount == null || nextAmount <= 0.0 || nextAmount >= 100000.0) {
                        editSaleError = "Ingresa un monto válido mayor a 0."
                        return@Button
                    }
                    scope.launch {
                        repository.updateSale(
                            storeId = activeStore.id,
                            sale = target,
                            itemName = cleanName,
                            amount = nextAmount,
                            note = editSaleNote.trim().ifBlank { null },
                            isOwner = isOwner
                        ).onSuccess {
                            saleToEdit = null
                            editSaleError = null
                            errorMessage = null
                            statusMessage = "Ingreso actualizado: $cleanName (+S/ ${String.format(Locale("es", "PE"), "%.2f", nextAmount)})"
                        }.onFailure { err ->
                            editSaleError = err.message ?: "No se pudo actualizar el ingreso."
                        }
                    }
                }) { Text("Guardar") }
            },
            dismissButton = {
                TextButton(onClick = { saleToEdit = null; editSaleError = null }) { Text("Cancelar") }
            }
        )
    }

    if (isOwner && saleToDelete != null) {
        val target = saleToDelete!!
        AlertDialog(
            onDismissRequest = { saleToDelete = null },
            title = { Text("¿Eliminar ingreso?") },
            text = {
                Text(
                    "Se eliminará ${target.itemName} (+S/ ${String.format(Locale("es", "PE"), "%.2f", target.amount)}). Solo el dueño puede usar esta contingencia ante un error."
                )
            },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = {
                        scope.launch {
                            repository.deleteSale(activeStore.id, target, isOwner = isOwner).onSuccess {
                                saleToDelete = null
                                errorMessage = null
                                statusMessage = "Ingreso eliminado por el dueño."
                            }.onFailure { err ->
                                saleToDelete = null
                                errorMessage = err.message ?: "No se pudo eliminar el ingreso."
                            }
                        }
                    }
                ) { Text("Eliminar") }
            },
            dismissButton = {
                TextButton(onClick = { saleToDelete = null }) { Text("Cancelar") }
            }
        )
    }
}
