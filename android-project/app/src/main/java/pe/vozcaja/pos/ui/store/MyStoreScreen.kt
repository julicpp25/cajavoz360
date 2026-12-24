package pe.vozcaja.pos.ui.store

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.Employee
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import pe.vozcaja.pos.ui.theme.BrandIndigo

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MyStoreScreen(
    store: Store?,
    repository: FirestoreRepository = remember { FirestoreRepository() },
    onStoreUpdated: (Store) -> Unit,
    onLockCashier: () -> Unit = {},
    onLogout: () -> Unit
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val employees by repository.observeEmployees(activeStore.id).collectAsState(initial = emptyList())
    val pendingSyncCount by remember(activeStore.id) { repository.observePendingSyncCount(activeStore.id) }
        .collectAsState(initial = 0)
    var syncingNow by remember { mutableStateOf(false) }
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }
    val defaultRoleLabel = remember(rubric.id) {
        rubric.labelStaff.split(" / ").firstOrNull() ?: "Cajero"
    }

    var rubricMenuOpen by remember { mutableStateOf(false) }
    var newEmpName by remember { mutableStateOf("") }
    var newEmpRole by remember(rubric.id) { mutableStateOf(defaultRoleLabel) }
    var newEmpPin by remember { mutableStateOf("") }
    var staffBusy by remember { mutableStateOf(false) }
    var showStoreCode by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf<String?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    // Diálogo de edición (nombre, cargo, cambio de PIN)
    var editingEmp by remember { mutableStateOf<Employee?>(null) }
    var editEmpName by remember { mutableStateOf("") }
    var editEmpRole by remember { mutableStateOf("") }
    var editEmpPin by remember { mutableStateOf("") }
    var editEmpError by remember { mutableStateOf<String?>(null) }

    // Diálogo de confirmación para eliminar colaborador (preservando ventas y turnos)
    var deletingEmp by remember { mutableStateOf<Employee?>(null) }

    val restoreLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                    ?: error("No se pudo leer el archivo.")
            }.onSuccess { content ->
                repository.restoreBackupJson(content)
                    .onSuccess { feedback = "Copia de seguridad restaurada correctamente."; errorMsg = null }
                    .onFailure { errorMsg = it.message ?: "Archivo inválido." }
            }.onFailure { errorMsg = it.message }
        }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(
                        Brush.linearGradient(
                            colors = listOf(MaterialTheme.colorScheme.primary, BrandIndigo)
                        )
                    )
                    .padding(18.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column {
                        Text(
                            text = activeStore.name,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.ExtraBold,
                            color = Color.White
                        )
                        Text(
                            text = activeStore.subCategory.ifBlank { activeStore.category },
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.85f)
                        )
                    }

                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = Color.White.copy(alpha = 0.16f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text(
                                    text = "Código para vincular colaborador",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color.White.copy(alpha = 0.85f)
                                )
                                Text(
                                    text = if (showStoreCode) activeStore.code else "•••-••••",
                                    style = MaterialTheme.typography.titleLarge,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                )
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(onClick = { showStoreCode = !showStoreCode }) {
                                    Icon(
                                        imageVector = if (showStoreCode) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                        contentDescription = if (showStoreCode) "Ocultar código" else "Ver código",
                                        tint = Color.White
                                    )
                                }
                                OutlinedButton(
                                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.5f)),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White),
                                    onClick = {
                                        clipboardManager.setText(AnnotatedString(activeStore.code))
                                        feedback = "Código copiado: ${activeStore.code}"
                                        errorMsg = null
                                    }
                                ) {
                                    Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(15.dp))
                                    Spacer(modifier = Modifier.width(5.dp))
                                    Text("Copiar")
                                }
                            }
                        }
                    }
                }
            }
        }

        feedback?.let { okMsg ->
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = okMsg,
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        errorMsg?.let { err ->
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.error.copy(alpha = 0.1f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = err,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Rubro y color del tema", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    ExposedDropdownMenuBox(
                        expanded = rubricMenuOpen,
                        onExpandedChange = { rubricMenuOpen = !rubricMenuOpen }
                    ) {
                        OutlinedTextField(
                            value = "${rubric.category} (${rubric.labelCatalog} · ${rubric.labelStaff})",
                            onValueChange = {},
                            readOnly = true,
                            shape = RoundedCornerShape(12.dp),
                            label = { Text("Categoría") },
                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = rubricMenuOpen) },
                            modifier = Modifier
                                .menuAnchor()
                                .fillMaxWidth()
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
                        modifier = Modifier.padding(top = 4.dp)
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
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.PersonAdd, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Text(
                            text = "Equipo y colaboradores (${employees.size})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = newEmpName,
                            onValueChange = { newEmpName = it },
                            label = { Text("Nombre") },
                            shape = RoundedCornerShape(12.dp),
                            singleLine = true,
                            modifier = Modifier.weight(1.2f)
                        )
                        OutlinedTextField(
                            value = newEmpPin,
                            onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) newEmpPin = it },
                            label = { Text("PIN (4-6)") },
                            shape = RoundedCornerShape(12.dp),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                            singleLine = true,
                            modifier = Modifier.weight(0.8f)
                        )
                    }
                    OutlinedTextField(
                        value = newEmpRole,
                        onValueChange = { newEmpRole = it },
                        label = { Text("Cargo (ej. Cajero, Mozo, Vendedor)") },
                        shape = RoundedCornerShape(12.dp),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        enabled = !staffBusy && newEmpName.trim().length >= 2 && newEmpPin.length in 4..6,
                        shape = RoundedCornerShape(12.dp),
                        onClick = {
                            scope.launch {
                                staffBusy = true
                                errorMsg = null
                                repository.addEmployee(
                                    storeId = activeStore.id,
                                    storeCode = activeStore.code,
                                    name = newEmpName,
                                    role = newEmpRole,
                                    plainPin = newEmpPin
                                )
                                    .onSuccess {
                                        feedback = "${it.name} (${it.role}) agregado con acceso en la nube."
                                        newEmpName = ""
                                        newEmpRole = defaultRoleLabel
                                        newEmpPin = ""
                                    }
                                    .onFailure { errorMsg = it.message ?: "Error al guardar colaborador." }
                                staffBusy = false
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(if (staffBusy) "Creando acceso..." else "Guardar ${rubric.labelStaff.lowercase()}")
                    }
                }
            }
        }

        items(employees, key = { it.id }) { emp ->
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(38.dp)
                                    .clip(CircleShape)
                                    .background(
                                        if (emp.active) MaterialTheme.colorScheme.primaryContainer
                                        else MaterialTheme.colorScheme.error.copy(alpha = 0.12f)
                                    ),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = emp.name.trim().take(1).uppercase().ifBlank { "C" },
                                    fontWeight = FontWeight.Bold,
                                    color = if (emp.active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                                )
                            }
                            Column {
                                Text(emp.name, fontWeight = FontWeight.Bold)
                                Text(
                                    text = "${emp.role.ifBlank { "Cajero" }} · " +
                                        (if (emp.active) "Habilitado" else "Revocado") +
                                        (if (emp.staffUid.isBlank() && !repository.isUsingPlaceholderFirebase()) " · Requiere actualizar PIN" else ""),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (emp.active) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error
                                )
                            }
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(
                            shape = RoundedCornerShape(10.dp),
                            enabled = !staffBusy,
                            onClick = {
                                editingEmp = emp
                                editEmpName = emp.name
                                editEmpRole = emp.role.ifBlank { defaultRoleLabel }
                                editEmpPin = ""
                                editEmpError = null
                            },
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Editar / PIN")
                        }
                        OutlinedButton(
                            shape = RoundedCornerShape(10.dp),
                            enabled = !staffBusy,
                            onClick = {
                                scope.launch {
                                    staffBusy = true
                                    repository.setEmployeeActive(activeStore.id, activeStore.code, emp, !emp.active)
                                        .onSuccess {
                                            feedback = if (!emp.active) "${emp.name} reactivado." else "Acceso de ${emp.name} revocado."
                                        }
                                        .onFailure { errorMsg = it.message }
                                    staffBusy = false
                                }
                            },
                            modifier = Modifier.weight(0.95f)
                        ) {
                            Text(if (emp.active) "Revocar" else "Activar")
                        }
                        IconButton(
                            enabled = !staffBusy,
                            onClick = { deletingEmp = emp }
                        ) {
                            Icon(
                                imageVector = Icons.Default.Delete,
                                contentDescription = "Eliminar colaborador",
                                tint = MaterialTheme.colorScheme.error
                            )
                        }
                    }
                }
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Copia de seguridad y sin internet", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(
                        text = "Para dictar sin conexión, descarga Español (Estados Unidos) o Español (España) offline en Ajustes de voz.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedButton(
                        shape = RoundedCornerShape(12.dp),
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
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Configurar voz sin internet")
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            shape = RoundedCornerShape(12.dp),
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
                            shape = RoundedCornerShape(12.dp),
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
                        shape = RoundedCornerShape(12.dp),
                        onClick = { restoreLauncher.launch(arrayOf("application/json", "text/plain")) },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Restaurar copia de seguridad")
                    }
                }
            }
        }

        item {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(
                    containerColor = if (pendingSyncCount > 0) Color(0xFFFFFBEB) else MaterialTheme.colorScheme.surface
                ),
                border = BorderStroke(
                    1.dp,
                    if (pendingSyncCount > 0) Color(0xFFF59E0B) else MaterialTheme.colorScheme.outline
                ),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = if (pendingSyncCount > 0) "Pendientes offline (${pendingSyncCount})" else "Nube sincronizada",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = if (pendingSyncCount > 0) "Se subirán automáticamente al tener señal." else "Todas las operaciones están respaldadas.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (pendingSyncCount > 0) {
                        Button(
                            enabled = !syncingNow,
                            onClick = {
                                scope.launch {
                                    syncingNow = true
                                    repository.syncPendingOfflineWrites(activeStore.id)
                                        .onSuccess { count ->
                                            feedback = if (count > 0) "Sincronizados $count registros offline." else "Sin conexión aún; siguen a salvo en el teléfono."
                                        }
                                        .onFailure { errorMsg = it.message }
                                    syncingNow = false
                                }
                            }
                        ) {
                            Icon(Icons.Default.CloudUpload, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(if (syncingNow) "..." else "Subir")
                        }
                    }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
                OutlinedButton(
                    shape = RoundedCornerShape(14.dp),
                    onClick = onLockCashier,
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Lock, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Cambiar cajero")
                }
                OutlinedButton(
                    shape = RoundedCornerShape(14.dp),
                    onClick = onLogout,
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Cerrar sesión")
                }
            }
        }
    }

    editingEmp?.let { current ->
        AlertDialog(
            onDismissRequest = { if (!staffBusy) editingEmp = null },
            title = { Text("Editar colaborador") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = editEmpName,
                        onValueChange = { editEmpName = it },
                        label = { Text("Nombre") },
                        shape = RoundedCornerShape(12.dp),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editEmpRole,
                        onValueChange = { editEmpRole = it },
                        label = { Text("Cargo") },
                        shape = RoundedCornerShape(12.dp),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editEmpPin,
                        onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) editEmpPin = it },
                        label = {
                            Text(
                                if (current.staffUid.isBlank()) "PIN nuevo obligatorio (4-6 dígitos)"
                                else "Nuevo PIN (opcional)"
                            )
                        },
                        shape = RoundedCornerShape(12.dp),
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(
                        text = if (current.staffUid.isBlank()) "Asigna un PIN para activar el ingreso de este colaborador desde otro celular."
                        else "Deja el campo PIN vacío si solo deseas cambiar nombre o cargo.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    editEmpError?.let { err ->
                        Text(err, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !staffBusy && editEmpName.trim().length >= 2 && (editEmpPin.isEmpty() || editEmpPin.length in 4..6),
                    onClick = {
                        scope.launch {
                            staffBusy = true
                            editEmpError = null
                            repository.updateEmployee(
                                storeId = activeStore.id,
                                storeCode = activeStore.code,
                                employee = current,
                                newName = editEmpName,
                                newRole = editEmpRole,
                                newPinOrNull = editEmpPin.ifBlank { null }
                            )
                                .onSuccess {
                                    feedback = "Colaborador actualizado: $editEmpName."
                                    editingEmp = null
                                }
                                .onFailure { editEmpError = it.message ?: "No se pudo actualizar." }
                            staffBusy = false
                        }
                    }
                ) {
                    Text(if (staffBusy) "Guardando..." else "Guardar cambios")
                }
            },
            dismissButton = {
                TextButton(enabled = !staffBusy, onClick = { editingEmp = null }) { Text("Cancelar") }
            }
        )
    }

    deletingEmp?.let { victim ->
        AlertDialog(
            onDismissRequest = { if (!staffBusy) deletingEmp = null },
            title = { Text("Eliminar a ${victim.name}") },
            text = {
                Text(
                    "Se revocará y eliminará el acceso de este colaborador. Sus ventas y turnos anteriores NO se borrarán del historial.",
                    style = MaterialTheme.typography.bodyMedium
                )
            },
            confirmButton = {
                Button(
                    enabled = !staffBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = {
                        scope.launch {
                            staffBusy = true
                            repository.deleteEmployee(activeStore.id, activeStore.code, victim)
                                .onSuccess {
                                    feedback = "${victim.name} eliminado. Sus ventas históricas se mantienen intactas."
                                    deletingEmp = null
                                }
                                .onFailure {
                                    errorMsg = it.message ?: "No se pudo eliminar."
                                    deletingEmp = null
                                }
                            staffBusy = false
                        }
                    }
                ) {
                    Text(if (staffBusy) "Eliminando..." else "Sí, eliminar")
                }
            },
            dismissButton = {
                TextButton(enabled = !staffBusy, onClick = { deletingEmp = null }) { Text("Cancelar") }
            }
        )
    }
}
