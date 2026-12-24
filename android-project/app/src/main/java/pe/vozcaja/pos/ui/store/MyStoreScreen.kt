package pe.vozcaja.pos.ui.store

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MyStoreScreen(
    store: Store?,
    repository: FirestoreRepository = remember { FirestoreRepository() },
    onStoreUpdated: (Store) -> Unit,
    onLogout: () -> Unit
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val employees by repository.observeEmployees(activeStore.id).collectAsState(initial = emptyList())
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }

    var rubricMenuOpen by remember { mutableStateOf(false) }
    var newEmpName by remember { mutableStateOf("") }
    var newEmpPin by remember { mutableStateOf("") }
    var showStoreCode by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf<String?>(null) }

    val restoreLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                    ?: error("No se pudo leer el archivo.")
            }.onSuccess { content ->
                repository.restoreBackupJson(content)
                    .onSuccess { feedback = "Copia de seguridad restaurada correctamente." }
                    .onFailure { feedback = it.message ?: "Archivo inválido." }
            }.onFailure { feedback = it.message }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text(activeStore.name, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                text = activeStore.subCategory.ifBlank { activeStore.category },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Código para vincular colaborador",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (showStoreCode) activeStore.code else "•••-••••",
                            style = MaterialTheme.typography.titleLarge,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold
                        )
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            IconButton(onClick = { showStoreCode = !showStoreCode }) {
                                Icon(
                                    imageVector = if (showStoreCode) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = if (showStoreCode) "Ocultar código" else "Ver código"
                                )
                            }
                            OutlinedButton(
                                onClick = {
                                    clipboardManager.setText(AnnotatedString(activeStore.code))
                                    feedback = "Código copiado: ${activeStore.code}"
                                }
                            ) {
                                Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Copiar")
                            }
                        }
                    }
                    feedback?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }

        item {
            HorizontalDivider()
            Text("Rubro y color del tema", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            ExposedDropdownMenuBox(
                expanded = rubricMenuOpen,
                onExpandedChange = { rubricMenuOpen = !rubricMenuOpen }
            ) {
                OutlinedTextField(
                    value = "${rubric.category} (${rubric.labelCatalog} · ${rubric.labelStaff})",
                    onValueChange = {},
                    readOnly = true,
                    label = { Text("Categoría") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = rubricMenuOpen) },
                    modifier = Modifier
                        .menuAnchor()
                        .fillMaxWidth()
                        .padding(top = 6.dp)
                )
                ExposedDropdownMenu(
                    expanded = rubricMenuOpen,
                    onDismissRequest = { rubricMenuOpen = false }
                ) {
                    RubricCatalog.all.forEach { option ->
                        DropdownMenuItem(
                            text = { Text("${option.category} (${option.labelCatalog} · ${option.labelStaff})") },
                            onClick = {
                                rubricMenuOpen = false
                                scope.launch {
                                    repository.updateStoreRubricAndColor(
                                        storeId = activeStore.id,
                                        rubricId = option.id,
                                        category = option.category,
                                        subCategory = option.subCategories.first(),
                                        accentColor = option.accentHex
                                    ).onSuccess { updated ->
                                        if (updated != null) onStoreUpdated(updated)
                                        feedback = "Rubro actualizado a ${option.category}."
                                    }
                                }
                            }
                        )
                    }
                }
            }
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.padding(top = 10.dp)
            ) {
                items(RubricCatalog.colorPalette) { colorOption ->
                    val isSelected = activeStore.accentColor.equals(colorOption.accentHex, ignoreCase = true)
                    val swatch = remember(colorOption.accentHex) {
                        Color(android.graphics.Color.parseColor(colorOption.accentHex))
                    }
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .background(swatch)
                            .then(
                                if (isSelected) Modifier.border(2.5.dp, Color.Black, CircleShape) else Modifier
                            )
                            .clickable {
                                scope.launch {
                                    repository.updateStoreRubricAndColor(
                                        storeId = activeStore.id,
                                        rubricId = activeStore.rubricId,
                                        category = activeStore.category,
                                        subCategory = activeStore.subCategory,
                                        accentColor = colorOption.accentHex
                                    ).onSuccess { updated ->
                                        if (updated != null) onStoreUpdated(updated)
                                    }
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        if (isSelected) {
                            Icon(Icons.Default.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }

        item {
            HorizontalDivider()
            Text("Agregar ${rubric.labelStaff.lowercase()}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                OutlinedTextField(
                    value = newEmpName,
                    onValueChange = { newEmpName = it },
                    label = { Text("Nombre") },
                    singleLine = true,
                    modifier = Modifier.weight(1.2f)
                )
                OutlinedTextField(
                    value = newEmpPin,
                    onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) newEmpPin = it },
                    label = { Text("PIN") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    singleLine = true,
                    modifier = Modifier.weight(0.8f)
                )
            }
            Button(
                enabled = newEmpName.trim().length >= 2 && newEmpPin.length in 4..6,
                onClick = {
                    scope.launch {
                        repository.addEmployee(activeStore.id, newEmpName, newEmpPin)
                            .onSuccess {
                                feedback = "${it.name} agregado con PIN protegido."
                                newEmpName = ""
                                newEmpPin = ""
                            }
                            .onFailure { feedback = it.message }
                    }
                },
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
            ) {
                Text("Guardar ${rubric.labelStaff.lowercase()}")
            }
        }

        items(employees, key = { it.id }) { emp ->
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text(emp.name, fontWeight = FontWeight.Medium)
                    Text(if (emp.active) "Habilitado" else "Revocado", style = MaterialTheme.typography.bodySmall)
                }
                OutlinedButton(onClick = {
                    scope.launch { repository.setEmployeeActive(activeStore.id, emp.id, !emp.active) }
                }) {
                    Text(if (emp.active) "Revocar" else "Reactivar")
                }
            }
            HorizontalDivider()
        }

        item {
            Text("Copia de seguridad y sin internet", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(
                text = "Para dictar sin conexión, descarga Español (Estados Unidos) o Español (España) offline en Ajustes de voz.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            OutlinedButton(
                onClick = {
                    val candidates = listOf(
                        Intent("com.android.settings.VOICE_INPUT_SETTINGS"),
                        Intent(android.provider.Settings.ACTION_INPUT_METHOD_SETTINGS),
                        Intent(android.provider.Settings.ACTION_SETTINGS)
                    )
                    for (candidate in candidates) {
                        val ok = runCatching { context.startActivity(candidate) }.isSuccess
                        if (ok) break
                    }
                },
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
            ) {
                Text("Configurar voz sin internet")
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                Button(
                    onClick = {
                        val json = repository.buildBackupJson(activeStore.id)
                        val share = Intent(Intent.ACTION_SEND).apply {
                            type = "application/json"
                            putExtra(Intent.EXTRA_SUBJECT, "Respaldo VozCaja ${activeStore.code}")
                            putExtra(Intent.EXTRA_TEXT, json)
                        }
                        runCatching { context.startActivity(Intent.createChooser(share, "Guardar copia de seguridad")) }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Respaldo JSON")
                }
                OutlinedButton(
                    onClick = {
                        val csv = repository.buildCsvSales(activeStore.id)
                        val share = Intent(Intent.ACTION_SEND).apply {
                            type = "text/csv"
                            putExtra(Intent.EXTRA_SUBJECT, "Ventas VozCaja ${activeStore.code}.csv")
                            putExtra(Intent.EXTRA_TEXT, csv)
                        }
                        runCatching { context.startActivity(Intent.createChooser(share, "Exportar ventas CSV")) }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Excel CSV")
                }
            }
            OutlinedButton(
                onClick = { restoreLauncher.launch(arrayOf("application/json", "text/plain")) },
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
            ) {
                Text("Restaurar copia de seguridad")
            }
            feedback?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
        }

        item {
            OutlinedButton(onClick = onLogout, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                Text("Cerrar sesión")
            }
        }
    }
}
