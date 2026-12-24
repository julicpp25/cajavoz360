package pe.vozcaja.pos.ui.auth

import android.accounts.AccountManager
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.Store

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OwnerAuthScreen(
    viewModel: AuthViewModel,
    onBack: () -> Unit,
    onSuccess: (Store) -> Unit
) {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val state by viewModel.uiState.collectAsState()

    var mode by remember { mutableIntStateOf(0) } // 0 = Registrar, 1 = Ya tengo cuenta
    var email by remember { mutableStateOf(viewModel.getLastOwnerEmail()) }
    var storeName by remember { mutableStateOf("") }
    var whatsapp by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }

    var selectedRubric by remember { mutableStateOf(RubricCatalog.all.first()) }
    var selectedSubCategory by remember { mutableStateOf(RubricCatalog.all.first().subCategories.first()) }
    var categoryMenuOpen by remember { mutableStateOf(false) }
    var subCategoryMenuOpen by remember { mutableStateOf(false) }

    // Selector nativo del sistema Android: lista las cuentas Google del celular sin requerir Firebase ni internet
    val accountChooserLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val chosenEmail = result.data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)
            if (!chosenEmail.isNullOrBlank()) {
                email = chosenEmail
                viewModel.onGooglePickerError("Correo seleccionado: $chosenEmail")
            }
        }
    }

    LaunchedEffect(Unit) {
        viewModel.refreshTrialConfig()
    }

    LaunchedEffect(state.selectedGoogleEmail) {
        val picked = state.selectedGoogleEmail
        if (!picked.isNullOrBlank()) email = picked
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        TextButton(onClick = onBack) { Text("Volver") }

        Text(text = "Cuenta de dueño", style = MaterialTheme.typography.headlineSmall)
        Text(
            text = "Elige tu rubro para adaptar etiquetas y colores de tu negocio.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        TabRow(selectedTabIndex = mode) {
            Tab(selected = mode == 0, onClick = { mode = 0 }, text = { Text("Registrar negocio") })
            Tab(selected = mode == 1, onClick = { mode = 1 }, text = { Text("Ya tengo cuenta") })
        }

        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Tu correo (ej. tunegocio@gmail.com)") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            if (!viewModel.isPlaceholderFirebase() && activity != null) {
                OutlinedButton(
                    enabled = !state.loading,
                    onClick = { viewModel.signInWithGoogleCloud(activity, onSuccess) },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.AccountCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.size(6.dp))
                    Text("Entrar con Google")
                }
            }
            OutlinedButton(
                enabled = !state.loading,
                onClick = {
                    val intent = AccountManager.newChooseAccountIntent(
                        null,
                        null,
                        arrayOf("com.google"),
                        null,
                        null,
                        null,
                        null
                    )
                    runCatching { accountChooserLauncher.launch(intent) }
                        .onFailure {
                            viewModel.onGooglePickerError("No se pudo abrir el selector del celular. Escribe tu correo arriba.")
                        }
                },
                modifier = Modifier.weight(1f)
            ) {
                Text("Elegir correo")
            }
        }

        if (mode == 0) {
            ExposedDropdownMenuBox(
                expanded = categoryMenuOpen,
                onExpandedChange = { categoryMenuOpen = !categoryMenuOpen }
            ) {
                OutlinedTextField(
                    value = selectedRubric.category,
                    onValueChange = {},
                    readOnly = true,
                    label = { Text("Categoría del negocio") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = categoryMenuOpen) },
                    modifier = Modifier
                        .menuAnchor()
                        .fillMaxWidth()
                )
                ExposedDropdownMenu(
                    expanded = categoryMenuOpen,
                    onDismissRequest = { categoryMenuOpen = false }
                ) {
                    RubricCatalog.all.forEach { rubric ->
                        DropdownMenuItem(
                            text = { Text(rubric.category) },
                            onClick = {
                                selectedRubric = rubric
                                selectedSubCategory = rubric.subCategories.first()
                                categoryMenuOpen = false
                            }
                        )
                    }
                }
            }

            ExposedDropdownMenuBox(
                expanded = subCategoryMenuOpen,
                onExpandedChange = { subCategoryMenuOpen = !subCategoryMenuOpen }
            ) {
                OutlinedTextField(
                    value = selectedSubCategory,
                    onValueChange = {},
                    readOnly = true,
                    label = { Text("Sub-rubro") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = subCategoryMenuOpen) },
                    modifier = Modifier
                        .menuAnchor()
                        .fillMaxWidth()
                )
                ExposedDropdownMenu(
                    expanded = subCategoryMenuOpen,
                    onDismissRequest = { subCategoryMenuOpen = false }
                ) {
                    selectedRubric.subCategories.forEach { sub ->
                        DropdownMenuItem(
                            text = { Text(sub) },
                            onClick = {
                                selectedSubCategory = sub
                                subCategoryMenuOpen = false
                            }
                        )
                    }
                }
            }

            // Vista previa del tema y etiquetas dinámicas del rubro elegido
            val softColor = remember(selectedRubric.softHex) {
                Color(android.graphics.Color.parseColor(selectedRubric.softHex))
            }
            val accentColor = remember(selectedRubric.accentHex) {
                Color(android.graphics.Color.parseColor(selectedRubric.accentHex))
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(softColor)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "${selectedRubric.labelCatalog} · ${selectedRubric.labelStaff} · ${selectedRubric.labelNote}",
                    style = MaterialTheme.typography.bodySmall,
                    fontWeight = FontWeight.Medium
                )
                Box(
                    modifier = Modifier
                        .size(16.dp)
                        .clip(CircleShape)
                        .background(accentColor)
                )
            }

            OutlinedTextField(
                value = storeName,
                onValueChange = { storeName = it },
                label = { Text("Nombre del negocio") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = whatsapp,
                onValueChange = { whatsapp = it },
                label = { Text("WhatsApp (ej. 994112233)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            Text(
                text = "Cupo gratuito de prueba: ${state.trialCount} / ${state.trialCap} negocios",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        OutlinedTextField(
            value = pin,
            onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) pin = it },
            label = { Text("PIN de negocio (4 a 6 dígitos)") },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        state.infoMessage?.let { info ->
            Text(text = info, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
        }

        state.errorMessage?.let { error ->
            Text(text = error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }

        Spacer(modifier = Modifier.height(6.dp))

        Button(
            enabled = !state.loading && email.contains("@") && pin.length in 4..6 &&
                (mode == 1 || storeName.trim().length >= 2),
            onClick = {
                if (mode == 0) {
                    viewModel.registerOwnerStore(
                        email = email,
                        storeName = storeName,
                        whatsapp = whatsapp,
                        pin = pin,
                        category = selectedRubric.category,
                        subCategory = selectedSubCategory,
                        rubricId = selectedRubric.id,
                        accentColor = selectedRubric.accentHex,
                        onReady = onSuccess
                    )
                } else {
                    viewModel.loginOwner(email, pin, onSuccess)
                }
            },
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
        ) {
            Text(
                when {
                    state.loading -> "Ingresando..."
                    mode == 0 -> "Crear negocio y entrar"
                    else -> "Entrar a mi negocio"
                }
            )
        }
    }
}
