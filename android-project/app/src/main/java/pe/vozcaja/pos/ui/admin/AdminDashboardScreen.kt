package pe.vozcaja.pos.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pe.vozcaja.pos.data.model.LicensePlan
import pe.vozcaja.pos.data.model.LicenseStatus
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository

@Composable
fun AdminDashboardScreen(
    repository: FirestoreRepository = remember { FirestoreRepository() },
    onBack: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var filterPlan by remember { mutableStateOf<String?>(null) }
    var confirmWipeAll by remember { mutableStateOf(false) }
    var adminFeedback by remember { mutableStateOf<String?>(null) }
    val stores by repository.observeAllStores(filterPlan).collectAsState(initial = emptyList())

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Column {
                Text("Super Admin", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text("${stores.size} tiendas visibles", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = onBack) { Text("Ir a Caja") }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { filterPlan = null }) { Text("Todas") }
            OutlinedButton(onClick = { filterPlan = LicensePlan.FREE_TRIAL }) { Text("free_trial") }
            OutlinedButton(onClick = { filterPlan = LicensePlan.FREE }) { Text("free") }
            if (stores.isNotEmpty()) {
                OutlinedButton(
                    onClick = { confirmWipeAll = true },
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error)
                ) { Text("Vaciar") }
            }
        }

        if (!repository.isUsingPlaceholderFirebase() && !repository.isCurrentEmailVerified()) {
            OutlinedButton(
                onClick = {
                    scope.launch {
                        repository.sendOwnerVerificationEmail()
                            .onSuccess { adminFeedback = it }
                            .onFailure { adminFeedback = it.message ?: "No se pudo enviar verificación." }
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Verificar mi correo Gmail para ver todas las tiendas")
            }
        }

        adminFeedback?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
        }

        if (stores.isEmpty()) {
            Text(
                text = "Aún no hay tiendas registradas con este filtro.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 16.dp)
            )
        }

        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(stores, key = { it.id }) { store: Store ->
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text("${store.name} · ${store.code}", fontWeight = FontWeight.SemiBold)
                    Text(
                        text = "${store.ownerEmail} · ${store.licensePlan} · ${store.licenseStatus}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                        Button(onClick = {
                            val nextStatus = if (store.licenseStatus == LicenseStatus.ACTIVE) LicenseStatus.SUSPENDED else LicenseStatus.ACTIVE
                            scope.launch {
                                repository.updateStoreLicense(
                                    storeId = store.id,
                                    licenseStatus = nextStatus,
                                    licensePlan = store.licensePlan,
                                    isAdminBlocked = nextStatus != LicenseStatus.ACTIVE
                                )
                            }
                        }) {
                            Text(if (store.licenseStatus == LicenseStatus.ACTIVE) "Suspender" else "Activar")
                        }
                        OutlinedButton(onClick = {
                            scope.launch { repository.deleteStoreAndRevokeAccess(store) }
                        }) {
                            Text("Eliminar")
                        }
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 10.dp))
                }
            }
        }
    }

    if (confirmWipeAll) {
        AlertDialog(
            onDismissRequest = { confirmWipeAll = false },
            title = { Text("Borrar todos los negocios") },
            text = { Text("Se eliminarán todas las tiendas, códigos y datos registrados en Firebase.") },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = {
                        confirmWipeAll = false
                        scope.launch {
                            repository.deleteAllStoresAndCodes()
                                .onSuccess { count -> adminFeedback = "Se borraron $count negocios." }
                                .onFailure { err -> adminFeedback = err.message ?: "Error al borrar." }
                        }
                    }
                ) { Text("Sí, vaciar todo") }
            },
            dismissButton = {
                TextButton(onClick = { confirmWipeAll = false }) { Text("Cancelar") }
            }
        )
    }
}
