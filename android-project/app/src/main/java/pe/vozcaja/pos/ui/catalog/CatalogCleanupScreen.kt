package pe.vozcaja.pos.ui.catalog

import android.Manifest
import android.content.pm.PackageManager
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.barcode.QrBarcodeHelper
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.CatalogItem
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import java.text.Normalizer
import java.util.Locale

@Composable
fun CatalogCleanupScreen(
    store: Store?,
    isOwner: Boolean = true,
    repository: FirestoreRepository = remember { FirestoreRepository() },
    onBack: () -> Unit
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }

    val catalog by remember(activeStore.id) { repository.observeStoreCatalog(activeStore.id) }
        .collectAsState(initial = emptyList())
    val sales by remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
        .collectAsState(initial = emptyList())

    var searchQuery by remember { mutableStateOf("") }
    val filteredCatalog = remember(catalog, searchQuery) {
        val q = searchQuery.trim().lowercase(Locale("es", "PE"))
        if (q.isBlank()) catalog
        else catalog.filter {
            it.name.lowercase(Locale("es", "PE")).contains(q) ||
                it.barcode.lowercase(Locale.US).contains(q) ||
                it.note.orEmpty().lowercase(Locale("es", "PE")).contains(q)
        }
    }

    val savedKeys = remember(catalog) { catalog.map { it.normalizedKey }.toSet() }
    val pendingFromVoice = remember(sales, savedKeys) {
        sales.groupBy {
            Normalizer.normalize(it.itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
                .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
                .trim()
        }
            .filterKeys { it.isNotBlank() && it !in savedKeys }
            .map { (key, list) -> Triple(key, list.first().itemName, list.map { it.amount }.average()) }
    }

    var itemName by remember { mutableStateOf("") }
    var barcode by remember { mutableStateOf("") }
    var refPrice by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var photoBase64 by remember { mutableStateOf("") }
    var trackStock by remember { mutableStateOf(rubric.defaultTrackStock) }
    var stockText by remember { mutableStateOf("5") }
    var feedback by remember { mutableStateOf<String?>(null) }
    val manualStockDrafts = remember { mutableStateMapOf<String, String>() }

    var editingItem by remember { mutableStateOf<CatalogItem?>(null) }
    var editName by remember { mutableStateOf("") }
    var editPrice by remember { mutableStateOf("") }
    var editNote by remember { mutableStateOf("") }
    var editBarcode by remember { mutableStateOf("") }
    var editPhotoBase64 by remember { mutableStateOf("") }
    var editTrackStock by remember { mutableStateOf(false) }
    var editStockText by remember { mutableStateOf("0") }
    var deleteConfirmItem by remember { mutableStateOf<CatalogItem?>(null) }
    var qrPreviewItem by remember { mutableStateOf<CatalogItem?>(null) }
    var scanTarget by remember { mutableStateOf("create") }

    val scanLauncher = rememberLauncherForActivityResult(ScanContract()) { res ->
        val code = res.contents?.trim().orEmpty()
        if (code.isNotBlank()) {
            if (scanTarget == "edit") editBarcode = code else barcode = code
            feedback = "Código escaneado: $code"
        }
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            scanLauncher.launch(
                ScanOptions().apply {
                    setDesiredBarcodeFormats(ScanOptions.ALL_CODE_TYPES)
                    setPrompt("Escanea código de barras o QR")
                    setBeepEnabled(true)
                    setOrientationLocked(false)
                }
            )
        } else {
            feedback = "Permite el acceso a la cámara para escanear códigos."
        }
    }

    fun startScan(target: String) {
        scanTarget = target
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) {
            scanLauncher.launch(
                ScanOptions().apply {
                    setDesiredBarcodeFormats(ScanOptions.ALL_CODE_TYPES)
                    setPrompt("Escanea código de barras o QR")
                    setBeepEnabled(true)
                    setOrientationLocked(false)
                }
            )
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    val createPhotoLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri ->
        if (uri != null) {
            val encoded = ReportExportHelper.uriToCompressedBase64(context, uri)
            if (encoded != null) photoBase64 = encoded
            else feedback = "No se pudo leer la imagen seleccionada."
        }
    }

    val editPhotoLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri ->
        if (uri != null) {
            val encoded = ReportExportHelper.uriToCompressedBase64(context, uri)
            if (encoded != null) editPhotoBase64 = encoded
        }
    }

    fun openEditor(item: CatalogItem) {
        editingItem = item
        editName = item.name
        editPrice = String.format(Locale.US, "%.2f", item.referencePrice).removeSuffix(".00")
        editNote = item.note.orEmpty()
        editBarcode = item.barcode
        editPhotoBase64 = item.photoBase64.orEmpty()
        editTrackStock = item.trackStock
        editStockText = item.stock.toString()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(rubric.labelCatalog, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (catalog.any { it.barcode.isNotBlank() }) {
                        OutlinedButton(
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                            onClick = {
                                feedback = ReportExportHelper.exportQrLabelsPdf(
                                    context = context,
                                    storeName = activeStore.name,
                                    storeCode = activeStore.code,
                                    items = catalog
                                )
                            }
                        ) {
                            Icon(Icons.Default.PictureAsPdf, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("PDF QR", style = MaterialTheme.typography.labelMedium)
                        }
                    }
                    TextButton(onClick = onBack) { Text("Caja") }
                }
            }
            Text(
                text = if (isOwner) "Escanea códigos de barras de fábrica o genera códigos QR internos para bodega e imprímelos en PDF."
                else "Solo lectura · pide al dueño editar precios, fotos, códigos o stock.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                label = { Text("Buscar ${rubric.labelCatalogSingular.lowercase()} o código...") },
                shape = RoundedCornerShape(12.dp),
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
            )
            feedback?.let {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
                ) {
                    Text(
                        text = it,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }
        }

        if (isOwner) {
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Guardar ${rubric.labelCatalogSingular.lowercase()}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            val preview = remember(photoBase64) {
                                ReportExportHelper.decodeBase64Bitmap(photoBase64)?.asImageBitmap()
                            }
                            if (preview != null) {
                                Image(
                                    bitmap = preview,
                                    contentDescription = "Foto",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(48.dp).clip(RoundedCornerShape(8.dp))
                                )
                            } else {
                                Box(
                                    modifier = Modifier
                                        .size(48.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(Color(0xFFE5E7EB)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text("Foto", style = MaterialTheme.typography.bodySmall, color = Color.DarkGray)
                                }
                            }
                            OutlinedButton(onClick = { createPhotoLauncher.launch("image/*") }) {
                                Text(if (photoBase64.isBlank()) "Subir foto" else "Cambiar")
                            }
                            if (photoBase64.isNotBlank()) {
                                TextButton(onClick = { photoBase64 = "" }) {
                                    Text("Quitar", color = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = itemName,
                                onValueChange = { itemName = it },
                                label = { Text("Nombre") },
                                singleLine = true,
                                modifier = Modifier.weight(1.4f)
                            )
                            OutlinedTextField(
                                value = refPrice,
                                onValueChange = { refPrice = it },
                                label = { Text("S/") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                singleLine = true,
                                modifier = Modifier.weight(0.8f)
                            )
                        }
                        OutlinedTextField(
                            value = note,
                            onValueChange = { note = it },
                            label = { Text("${rubric.labelNote} (opcional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = barcode,
                            onValueChange = { barcode = it },
                            label = { Text("Código de barras o QR interno (VC-...)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedButton(
                                onClick = { startScan("create") },
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Escanear")
                            }
                            OutlinedButton(
                                onClick = {
                                    barcode = QrBarcodeHelper.generateInternalCode(
                                        itemName = itemName.ifBlank { rubric.labelCatalogSingular },
                                        existingCodes = catalog.map { it.barcode }
                                    )
                                },
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.QrCode2, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Generar QR")
                            }
                        }
                        if (barcode.isNotBlank()) {
                            val qrBmp = remember(barcode) {
                                QrBarcodeHelper.encodeQrBitmap(barcode, 140)?.asImageBitmap()
                            }
                            if (qrBmp != null) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(Color(0xFFF8FAFC))
                                        .padding(8.dp)
                                ) {
                                    Image(bitmap = qrBmp, contentDescription = barcode, modifier = Modifier.size(56.dp))
                                    Column {
                                        Text(
                                            text = if (QrBarcodeHelper.isInternalQrCode(barcode)) "QR interno listo" else "Código vinculado",
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.Bold
                                        )
                                        Text(barcode, style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                                    }
                                }
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = trackStock, onCheckedChange = { trackStock = it })
                                Text("Controlar stock", style = MaterialTheme.typography.bodySmall)
                            }
                            if (trackStock) {
                                OutlinedTextField(
                                    value = stockText,
                                    onValueChange = { if (it.all(Char::isDigit)) stockText = it },
                                    label = { Text("Stock") },
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    singleLine = true,
                                    modifier = Modifier.weight(0.45f)
                                )
                            }
                        }
                        Button(
                            enabled = itemName.isNotBlank() && (refPrice.replace(',', '.').toDoubleOrNull() ?: 0.0) > 0.0,
                            onClick = {
                                scope.launch {
                                    repository.saveCatalogProduct(
                                        storeId = activeStore.id,
                                        name = itemName,
                                        barcode = barcode,
                                        referencePrice = refPrice.replace(',', '.').toDoubleOrNull() ?: 0.0,
                                        note = note,
                                        trackStock = trackStock,
                                        stock = stockText.toIntOrNull() ?: 0,
                                        photoBase64 = photoBase64
                                    ).onSuccess {
                                        feedback = "Guardado: $itemName"
                                        itemName = ""; barcode = ""; refPrice = ""; note = ""; photoBase64 = ""
                                    }.onFailure { feedback = it.message }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Guardar") }
                    }
                }
            }

            if (pendingFromVoice.isNotEmpty()) {
                item {
                    Text("Por ordenar (dictados por voz)", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                }
                items(pendingFromVoice, key = { it.first }) { (_, name, avg) ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(name, fontWeight = FontWeight.Medium)
                            Text(String.format(Locale("es", "PE"), "Prom. S/ %.2f", avg), style = MaterialTheme.typography.bodySmall)
                        }
                        TextButton(onClick = {
                            itemName = name
                            refPrice = String.format(Locale.US, "%.2f", avg).removeSuffix(".00")
                        }) { Text("Completar") }
                    }
                    HorizontalDivider()
                }
            }
        }

        item {
            Text("Guardados (${filteredCatalog.size})", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        }
        items(filteredCatalog, key = { it.id }) { item ->
            val thumb = remember(item.photoBase64) {
                ReportExportHelper.decodeBase64Bitmap(item.photoBase64)?.asImageBitmap()
            }
            val qrThumb = remember(item.barcode) {
                if (item.barcode.isNotBlank()) QrBarcodeHelper.encodeQrBitmap(item.barcode, 96)?.asImageBitmap() else null
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (thumb != null) {
                        Image(
                            bitmap = thumb,
                            contentDescription = item.name,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(44.dp)
                                .clip(RoundedCornerShape(8.dp))
                        )
                        Spacer(modifier = Modifier.size(10.dp))
                    } else if (qrThumb != null) {
                        Image(
                            bitmap = qrThumb,
                            contentDescription = item.barcode,
                            modifier = Modifier
                                .size(44.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { qrPreviewItem = item }
                        )
                        Spacer(modifier = Modifier.size(10.dp))
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.name, fontWeight = FontWeight.Medium)
                        Text(
                            String.format(Locale("es", "PE"), "S/ %.2f", item.referencePrice) +
                                (if (item.barcode.isNotBlank()) " · ${item.barcode}" else "") +
                                (if (!item.note.isNullOrBlank()) " · ${item.note}" else ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = if (item.trackStock) "Stock: ${item.stock}" else "Sin stock",
                            fontWeight = FontWeight.SemiBold,
                            color = if (item.trackStock && item.stock <= item.lowStockThreshold) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                        )
                        if (item.barcode.isNotBlank()) {
                            Text(
                                text = "Ver QR",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.clickable { qrPreviewItem = item }
                            )
                        }
                    }
                }
                if (isOwner) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (item.trackStock) {
                            val currentDraft = manualStockDrafts[item.id] ?: item.stock.toString()
                            OutlinedTextField(
                                value = currentDraft,
                                onValueChange = { raw ->
                                    if (raw.length <= 6 && raw.all(Char::isDigit)) {
                                        manualStockDrafts[item.id] = raw
                                    }
                                },
                                label = { Text("Stock") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedButton(
                                onClick = {
                                    val nextStock = currentDraft.toIntOrNull()
                                    if (nextStock == null) {
                                        feedback = "Ingresa un número válido para el stock."
                                    } else {
                                        scope.launch {
                                            repository.setProductStock(activeStore.id, item.id, nextStock)
                                                .onSuccess {
                                                    manualStockDrafts.remove(item.id)
                                                    feedback = "Stock de ${item.name}: $nextStock"
                                                }
                                                .onFailure { err ->
                                                    feedback = err.message ?: "No se pudo actualizar stock."
                                                }
                                        }
                                    }
                                }
                            ) { Text("Aplicar") }
                        } else {
                            Spacer(modifier = Modifier.weight(1f))
                        }
                        TextButton(onClick = { openEditor(item) }) {
                            Text("Editar / QR")
                        }
                    }
                }
            }
            HorizontalDivider()
        }
    }

    qrPreviewItem?.let { item ->
        val bigQr = remember(item.barcode) {
            QrBarcodeHelper.encodeQrBitmap(item.barcode, 360)?.asImageBitmap()
        }
        AlertDialog(
            onDismissRequest = { qrPreviewItem = null },
            title = { Text(item.name) },
            text = {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (bigQr != null) {
                        Image(bitmap = bigQr, contentDescription = item.barcode, modifier = Modifier.size(200.dp))
                    }
                    Text(item.barcode, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                    Text(String.format(Locale("es", "PE"), "Precio ref.: S/ %.2f", item.referencePrice), style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = {
                TextButton(onClick = { qrPreviewItem = null }) { Text("Cerrar") }
            }
        )
    }

    if (isOwner) {
        editingItem?.let { current ->
            AlertDialog(
                onDismissRequest = { editingItem = null },
                title = { Text("Editar ${rubric.labelCatalogSingular.lowercase()}") },
                text = {
                    Column(
                        modifier = Modifier.verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            val editPreview = remember(editPhotoBase64) {
                                ReportExportHelper.decodeBase64Bitmap(editPhotoBase64)?.asImageBitmap()
                            }
                            if (editPreview != null) {
                                Image(
                                    bitmap = editPreview,
                                    contentDescription = "Foto",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(48.dp).clip(RoundedCornerShape(8.dp))
                                )
                            }
                            OutlinedButton(onClick = { editPhotoLauncher.launch("image/*") }) {
                                Text(if (editPhotoBase64.isBlank()) "Subir foto" else "Cambiar foto")
                            }
                            if (editPhotoBase64.isNotBlank()) {
                                TextButton(onClick = { editPhotoBase64 = "" }) {
                                    Text("Quitar", color = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                        OutlinedTextField(
                            value = editName,
                            onValueChange = { editName = it },
                            label = { Text("Nombre") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = editPrice,
                            onValueChange = { editPrice = it },
                            label = { Text("Precio (S/)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = editNote,
                            onValueChange = { editNote = it },
                            label = { Text("${rubric.labelNote} (opcional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = editBarcode,
                            onValueChange = { editBarcode = it },
                            label = { Text("Código de barras / QR") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedButton(onClick = { startScan("edit") }, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Escanear")
                            }
                            OutlinedButton(
                                onClick = {
                                    editBarcode = QrBarcodeHelper.generateInternalCode(
                                        itemName = editName.ifBlank { current.name },
                                        existingCodes = catalog.map { it.barcode }
                                    )
                                },
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.QrCode2, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Generar QR")
                            }
                        }
                        if (editBarcode.isNotBlank()) {
                            val editQrBmp = remember(editBarcode) {
                                QrBarcodeHelper.encodeQrBitmap(editBarcode, 150)?.asImageBitmap()
                            }
                            if (editQrBmp != null) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Image(bitmap = editQrBmp, contentDescription = editBarcode, modifier = Modifier.size(56.dp))
                                    Text(editBarcode, style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                                }
                            }
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = editTrackStock, onCheckedChange = { editTrackStock = it })
                                Text("Controlar stock", style = MaterialTheme.typography.bodySmall)
                            }
                            if (editTrackStock) {
                                OutlinedTextField(
                                    value = editStockText,
                                    onValueChange = { if (it.all(Char::isDigit)) editStockText = it },
                                    label = { Text("Stock") },
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    singleLine = true,
                                    modifier = Modifier.weight(0.5f)
                                )
                            }
                        }
                        TextButton(
                            onClick = {
                                deleteConfirmItem = current
                                editingItem = null
                            },
                            colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)
                        ) {
                            Text("Eliminar ${rubric.labelCatalogSingular.lowercase()}")
                        }
                    }
                },
                confirmButton = {
                    Button(
                        enabled = editName.isNotBlank() && (editPrice.replace(',', '.').toDoubleOrNull() ?: 0.0) > 0.0,
                        onClick = {
                            scope.launch {
                                repository.saveCatalogProduct(
                                    storeId = activeStore.id,
                                    name = editName,
                                    barcode = editBarcode,
                                    referencePrice = editPrice.replace(',', '.').toDoubleOrNull() ?: current.referencePrice,
                                    note = editNote,
                                    trackStock = editTrackStock,
                                    stock = editStockText.toIntOrNull() ?: 0,
                                    itemId = current.id,
                                    photoBase64 = editPhotoBase64
                                ).onSuccess {
                                    feedback = "Actualizado: $editName"
                                    editingItem = null
                                }.onFailure { feedback = it.message }
                            }
                        }
                    ) { Text("Guardar cambios") }
                },
                dismissButton = {
                    TextButton(onClick = { editingItem = null }) { Text("Cancelar") }
                }
            )
        }

        deleteConfirmItem?.let { victim ->
            AlertDialog(
                onDismissRequest = { deleteConfirmItem = null },
                title = { Text("Eliminar ${victim.name}") },
                text = { Text("Se quitará de la lista guardada. Tus ventas pasadas no se borrarán.") },
                confirmButton = {
                    Button(
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                        onClick = {
                            scope.launch {
                                repository.deleteCatalogProduct(activeStore.id, victim.id)
                                feedback = "Eliminado: ${victim.name}"
                                deleteConfirmItem = null
                            }
                        }
                    ) { Text("Eliminar") }
                },
                dismissButton = {
                    TextButton(onClick = { deleteConfirmItem = null }) { Text("Cancelar") }
                }
            )
        }
    }
}
