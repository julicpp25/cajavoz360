package pe.vozcaja.pos.ui.catalog

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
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

    // Formulario para crear o completar desde dictados por voz (solo dueño)
    var itemName by remember { mutableStateOf("") }
    var barcode by remember { mutableStateOf("") }
    var refPrice by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var photoBase64 by remember { mutableStateOf("") }
    var trackStock by remember { mutableStateOf(rubric.defaultTrackStock) }
    var stockText by remember { mutableStateOf("5") }
    var feedback by remember { mutableStateOf<String?>(null) }
    val manualStockDrafts = remember { mutableStateMapOf<String, String>() }

    val createPhotoLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri ->
        if (uri != null) {
            val encoded = ReportExportHelper.uriToCompressedBase64(context, uri)
            if (encoded != null) photoBase64 = encoded
            else feedback = "No se pudo leer la imagen seleccionada."
        }
    }

    // Diálogo de edición completa (solo dueño)
    var editingItem by remember { mutableStateOf<CatalogItem?>(null) }
    var editName by remember { mutableStateOf("") }
    var editPrice by remember { mutableStateOf("") }
    var editNote by remember { mutableStateOf("") }
    var editBarcode by remember { mutableStateOf("") }
    var editPhotoBase64 by remember { mutableStateOf("") }
    var editTrackStock by remember { mutableStateOf(false) }
    var editStockText by remember { mutableStateOf("0") }
    var deleteConfirmItem by remember { mutableStateOf<CatalogItem?>(null) }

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
                TextButton(onClick = onBack) { Text("Caja") }
            }
            Text(
                text = if (isOwner) "Ordena los más vendidos poco a poco. Foto y stock son opcionales."
                else "Solo lectura · pide al dueño editar precios, fotos o stock.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                label = { Text("Buscar ${rubric.labelCatalogSingular.lowercase()}...") },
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
                            label = { Text("Código de barras / QR (opcional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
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
                        feedback?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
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
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.name, fontWeight = FontWeight.Medium)
                        Text(
                            String.format(Locale("es", "PE"), "S/ %.2f", item.referencePrice) +
                                (if (!item.note.isNullOrBlank()) " · ${item.note}" else ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Text(
                        text = if (item.trackStock) "Stock: ${item.stock}" else "Sin stock",
                        fontWeight = FontWeight.SemiBold,
                        color = if (item.trackStock && item.stock <= item.lowStockThreshold) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
                    )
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
                            Text("Editar")
                        }
                    }
                }
            }
            HorizontalDivider()
        }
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
                            label = { Text("Código de barras / QR (opcional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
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
