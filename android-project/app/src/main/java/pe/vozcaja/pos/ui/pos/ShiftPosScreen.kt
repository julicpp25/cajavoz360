package pe.vozcaja.pos.ui.pos

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.provider.Settings
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import androidx.compose.foundation.Image
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.core.voice.VoiceSaleParser
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import pe.vozcaja.pos.ui.theme.BrandIndigo
import pe.vozcaja.pos.ui.theme.WhatsappGreen
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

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
    val catalogFlow = remember(activeStore.id) { repository.observeStoreCatalog(activeStore.id) }
    val savedCatalog by catalogFlow.collectAsState(initial = emptyList())
    val total = savedSales.sumOf { it.amount }

    var voiceDraft by remember { mutableStateOf("") }
    var hasPendingSale by remember { mutableStateOf(false) }
    var pendingRawText by remember { mutableStateOf("") }
    var pendingItemName by remember { mutableStateOf("") }
    var pendingAmountText by remember { mutableStateOf("") }
    var pendingNote by remember { mutableStateOf("") }
    var pendingBarcode by remember { mutableStateOf<String?>(null) }

    var quickPickOpen by remember { mutableStateOf(false) }
    var ownerPinDialogOpen by remember { mutableStateOf(false) }
    var ownerPinDraft by remember { mutableStateOf("") }
    var ownerPinError by remember { mutableStateOf<String?>(null) }

    var statusMessage by remember { mutableStateOf<String?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    fun loadForConfirmation(rawText: String) {
        val clean = rawText.trim()
        if (clean.isBlank()) return
        val parsed = VoiceSaleParser.parse(clean)
        pendingRawText = clean
        pendingItemName = parsed?.itemName ?: clean
        pendingAmountText = parsed?.let {
            String.format(Locale.US, "%.2f", it.amount).removeSuffix(".00")
        } ?: ""
        pendingNote = ""
        pendingBarcode = null
        hasPendingSale = true
        errorMessage = if (parsed == null) {
            "No detecté el monto exacto. Ingresa el precio abajo y pulsa Guardar venta."
        } else null
        statusMessage = "Verifica los datos antes de guardar."
        voiceDraft = ""
    }

    fun confirmAndSaveSale() {
        val amount = pendingAmountText.trim().replace(',', '.').toDoubleOrNull()
        val itemName = pendingItemName.trim()
        if (itemName.isBlank()) {
            errorMessage = "Ingresa el nombre."
            return
        }
        if (amount == null || amount <= 0.0) {
            errorMessage = "Ingresa un monto válido mayor a 0."
            return
        }
        val activeShift = shift ?: Shift(
            id = "owner_shift",
            employeeId = activeStore.ownerUid,
            employeeName = "Dueño"
        )
        val rawToStore = pendingRawText.ifBlank { "$itemName, $amount soles" }

        scope.launch {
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
                statusMessage = "Guardado: $itemName — S/ ${String.format(Locale("es", "PE"), "%.2f", amount)}"
            }.onFailure { err ->
                errorMessage = err.message ?: "No se pudo guardar la venta."
            }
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
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        if (!online) {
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
                    text = "Sin internet · todo se guarda local.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF92400E),
                    modifier = Modifier.weight(1f)
                )
                TextButton(
                    onClick = { openOfflineVoiceSettings(context) },
                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)
                ) {
                    Text("Voz offline", style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        // Balance Hero Card con degradado vivo del rubro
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
                .padding(horizontal = 18.dp, vertical = 16.dp)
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
                            text = "${rubric.labelStaff}: ${shift?.employeeName ?: "Dueño"} · ${savedSales.size} ventas",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.85f)
                        )
                    }
                    OutlinedButton(
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.45f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        onClick = { if (savedCatalog.isNotEmpty()) quickPickOpen = true else onOpenCatalog() }
                    ) {
                        Text(rubric.labelCatalog, style = MaterialTheme.typography.labelMedium)
                    }
                }
                Text(
                    text = String.format(Locale("es", "PE"), "S/ %.2f", total),
                    style = MaterialTheme.typography.displaySmall,
                    fontWeight = FontWeight.ExtraBold,
                    color = Color.White
                )
            }
        }

        Column(
            modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(102.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.7f)),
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
                            putExtra(RecognizerIntent.EXTRA_PROMPT, "Ej. ${rubric.voiceExamples.first()}")
                        }
                        runCatching { voiceLauncher.launch(intent) }.onFailure {
                            errorMessage = if (!currentlyOnline) {
                                "Sin red y sin paquete de voz offline. Descárgalo en Ajustes o elige de ${rubric.labelCatalog.lowercase()}."
                            } else {
                                "Voz no disponible ahora. Escribe abajo o elige de ${rubric.labelCatalog.lowercase()}."
                            }
                        }
                    },
                    shape = CircleShape,
                    contentPadding = PaddingValues(0.dp),
                    modifier = Modifier.size(82.dp)
                ) {
                    Icon(Icons.Default.Mic, contentDescription = "Dictar venta", modifier = Modifier.size(38.dp))
                }
            }
            Spacer(modifier = Modifier.height(6.dp))
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f),
                modifier = Modifier.clickable { loadForConfirmation(rubric.voiceExamples.first()) }
            ) {
                Text(
                    text = "Toca mic o prueba: \"${rubric.voiceExamples.first()}\"",
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
                )
            }
        }

        if (hasPendingSale) {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Verifica antes de guardar", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = pendingItemName,
                            onValueChange = { pendingItemName = it },
                            label = { Text(rubric.labelCatalogSingular) },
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
                    OutlinedTextField(
                        value = pendingNote,
                        onValueChange = { pendingNote = it },
                        label = { Text("${rubric.labelNote} (opcional)") },
                        shape = RoundedCornerShape(10.dp),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(onClick = { confirmAndSaveSale() }, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                            Text("  Guardar venta")
                        }
                        OutlinedButton(
                            shape = RoundedCornerShape(10.dp),
                            onClick = {
                                hasPendingSale = false
                                errorMessage = null
                            }
                        ) { Text("Descartar") }
                    }
                }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                OutlinedTextField(
                    value = voiceDraft,
                    onValueChange = { voiceDraft = it },
                    label = { Text("O escribe ej. ${rubric.voiceExamples.first()}") },
                    shape = RoundedCornerShape(12.dp),
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                Button(
                    onClick = { loadForConfirmation(voiceDraft) },
                    enabled = voiceDraft.isNotBlank(),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.height(54.dp)
                ) { Text("Revisar") }
            }
        }

        errorMessage?.let { Text(text = it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        statusMessage?.let { Text(text = it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium) }

        if (savedSales.isEmpty()) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.weight(1f).fillMaxWidth()
            ) {
                Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Aún no hay ventas guardadas en este turno.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        } else {
            LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(savedSales, key = { it.id.ifBlank { it.createdAt.toString() + it.itemName } }) { sale ->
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
                                    text = "\"${sale.rawVoiceText}\" · ${sale.employeeName}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Text(
                                text = String.format(Locale("es", "PE"), "S/ %.2f", sale.amount),
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                    }
                }
            }
        }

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
                        totalSales = total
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
                    if (savedSales.isEmpty()) {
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
                    if (savedSales.isEmpty()) "Cerrar turno sin ventas" else "Salir sin WhatsApp (PIN dueño)",
                    style = MaterialTheme.typography.bodySmall
                )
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
}
