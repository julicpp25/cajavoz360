package pe.vozcaja.pos.ui.catalog

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import java.text.Normalizer
import java.util.Locale

@Composable
fun CatalogCleanupScreen(
    store: Store?,
    repository: FirestoreRepository = remember { FirestoreRepository() },
    onBack: () -> Unit
) {
    val activeStore = store ?: return
    val scope = rememberCoroutineScope()
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }

    val catalog by remember(activeStore.id) { repository.observeStoreCatalog(activeStore.id) }
        .collectAsState(initial = emptyList())
    val sales by remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
        .collectAsState(initial = emptyList())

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
    var trackStock by remember { mutableStateOf(rubric.defaultTrackStock) }
    var stockText by remember { mutableStateOf("5") }
    var feedback by remember { mutableStateOf<String?>(null) }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(rubric.labelCatalog, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                TextButton(onClick = onBack) { Text("Caja") }
            }
            Text(
                text = "Ordena los más vendidos por voz poco a poco. El stock es opcional.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Guardar ${rubric.labelCatalogSingular.lowercase()}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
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
                                    stock = stockText.toIntOrNull() ?: 0
                                ).onSuccess {
                                    feedback = "Guardado: $itemName"
                                    itemName = ""; barcode = ""; refPrice = ""; note = ""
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

        item {
            Text("Guardados (${catalog.size})", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        }
        items(catalog, key = { it.id }) { item ->
            Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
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
                if (item.trackStock) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(1, 5, 12).forEach { delta ->
                            OutlinedButton(onClick = {
                                scope.launch { repository.adjustProductStock(activeStore.id, item.id, delta) }
                            }) { Text("+$delta") }
                        }
                    }
                }
            }
            HorizontalDivider()
        }
    }
}
