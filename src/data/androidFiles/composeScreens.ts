import type { AndroidFile } from '../../types/pos';

export const COMPOSE_SCREEN_FILES: AndroidFile[] = [
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/navigation/AppNavHost.kt',
    name: 'AppNavHost.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Navegación Compose simplificada: 2 caminos en inicio y acceso unificado a MainHomeScreen.',
    content: `package pe.vozcaja.pos.ui.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import pe.vozcaja.pos.ui.auth.AuthViewModel
import pe.vozcaja.pos.ui.auth.EmployeeAuthScreen
import pe.vozcaja.pos.ui.auth.OwnerAuthScreen
import pe.vozcaja.pos.ui.auth.RoleSelectorScreen
import pe.vozcaja.pos.ui.home.MainHomeScreen
import pe.vozcaja.pos.ui.license.LicenseBlockedScreen

object Routes {
    const val ROLE_SELECTOR = "role_selector"
    const val OWNER_AUTH = "owner_auth"
    const val EMPLOYEE_AUTH = "employee_auth"
    const val LICENSE_BLOCKED = "license_blocked"
    const val MAIN_HOME = "main_home"
}

@Composable
fun AppNavHost(authViewModel: AuthViewModel = viewModel()) {
    val navController = rememberNavController()
    val state by authViewModel.uiState.collectAsState()

    // Si en tiempo real la licencia pasa a suspended/expired, bloqueamos la operación de ventas
    // (El Super Admin mantiene acceso a su pestaña para reactivar cualquier tienda)
    LaunchedEffect(state.activeStore?.licenseStatus, state.activeStore?.isAdminBlocked) {
        val store = state.activeStore ?: return@LaunchedEffect
        if (!store.canOperate && !state.isSuperAdmin) {
            navController.navigate(Routes.LICENSE_BLOCKED) {
                popUpTo(Routes.ROLE_SELECTOR) { inclusive = false }
            }
        }
    }

    NavHost(navController = navController, startDestination = Routes.ROLE_SELECTOR) {
        composable(Routes.ROLE_SELECTOR) {
            RoleSelectorScreen(
                onOwnerClick = { navController.navigate(Routes.OWNER_AUTH) },
                onEmployeeClick = { navController.navigate(Routes.EMPLOYEE_AUTH) }
            )
        }
        composable(Routes.OWNER_AUTH) {
            OwnerAuthScreen(
                viewModel = authViewModel,
                onBack = { navController.popBackStack() },
                onSuccess = { store ->
                    val dest = if (store.canOperate || state.isSuperAdmin) {
                        Routes.MAIN_HOME
                    } else {
                        Routes.LICENSE_BLOCKED
                    }
                    navController.navigate(dest) {
                        popUpTo(Routes.ROLE_SELECTOR) { inclusive = true }
                    }
                }
            )
        }
        composable(Routes.EMPLOYEE_AUTH) {
            EmployeeAuthScreen(
                viewModel = authViewModel,
                onBack = { navController.popBackStack() },
                onSuccess = { store ->
                    val dest = if (store.canOperate) Routes.MAIN_HOME else Routes.LICENSE_BLOCKED
                    navController.navigate(dest) {
                        popUpTo(Routes.ROLE_SELECTOR) { inclusive = true }
                    }
                }
            )
        }
        composable(Routes.LICENSE_BLOCKED) {
            val store = state.activeStore
            LicenseBlockedScreen(
                storeName = store?.name ?: "Tu tienda",
                storeCode = store?.code ?: "",
                licenseStatus = store?.licenseStatus ?: "suspended",
                supportWhatsapp = state.supportWhatsapp,
                onBackToLogin = {
                    authViewModel.clearSession()
                    navController.navigate(Routes.ROLE_SELECTOR) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }
        composable(Routes.MAIN_HOME) {
            MainHomeScreen(
                store = state.activeStore,
                shift = state.activeShift,
                isOwner = state.isOwnerSession,
                isSuperAdmin = state.isSuperAdmin,
                onStoreUpdated = { updated -> authViewModel.onStoreUpdated(updated) },
                onLogout = {
                    authViewModel.clearSession()
                    navController.navigate(Routes.ROLE_SELECTOR) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            )
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/auth/AuthViewModel.kt',
    name: 'AuthViewModel.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'ViewModel de autenticación por Correo + PIN y rol Super Admin automático.',
    content: `package pe.vozcaja.pos.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import pe.vozcaja.pos.data.model.AppRoles
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository

data class AuthUiState(
    val loading: Boolean = false,
    val selectedGoogleEmail: String? = null,
    val trialCount: Int = 0,
    val trialCap: Int = 100,
    val supportWhatsapp: String = "51987654321",
    val activeStore: Store? = null,
    val activeShift: Shift? = null,
    val isOwnerSession: Boolean = false,
    val isSuperAdmin: Boolean = false,
    val errorMessage: String? = null,
    val infoMessage: String? = null
)

class AuthViewModel(
    private val repository: FirestoreRepository = FirestoreRepository()
) : ViewModel() {

    private val _uiState = MutableStateFlow(AuthUiState())
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()

    private var storeObserverJob: Job? = null

    fun refreshTrialConfig() {
        viewModelScope.launch {
            runCatching { repository.getTrialConfig() }.onSuccess { config ->
                _uiState.update {
                    it.copy(
                        trialCount = config.registeredTrialCount,
                        trialCap = config.trialCap,
                        supportWhatsapp = config.supportWhatsapp
                    )
                }
            }
        }
    }

    fun onAccountPickerMessage(message: String) {
        _uiState.update { it.copy(errorMessage = null, infoMessage = message) }
    }

    fun isPlaceholderFirebase(): Boolean = repository.isUsingPlaceholderFirebase()

    fun getLastOwnerEmail(): String = repository.getLastOwnerEmail()

    fun onStoreUpdated(updated: Store) {
        _uiState.update { it.copy(activeStore = updated) }
    }

    fun registerOwnerStore(
        email: String,
        storeName: String,
        whatsapp: String,
        pin: String,
        category: String = "Alimentos y bebidas",
        subCategory: String = "Bodega / Minimarket",
        rubricId: String = "food_retail",
        accentColor: String = "#0E7C5B",
        onReady: (Store) -> Unit
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorMessage = null, infoMessage = null) }
            repository.registerStoreWithEmailAndPin(
                emailRaw = email,
                name = storeName,
                whatsapp = whatsapp,
                plainPin = pin,
                category = category,
                subCategory = subCategory,
                rubricId = rubricId,
                accentColor = accentColor
            )
                .onSuccess { store ->
                    val superAdmin = repository.isCurrentUserSuperAdmin(store.ownerEmail) ||
                        AppRoles.isSuperAdminEmail(store.ownerEmail)
                    _uiState.update {
                        it.copy(
                            loading = false,
                            activeStore = store,
                            activeShift = null,
                            isOwnerSession = true,
                            isSuperAdmin = superAdmin
                        )
                    }
                    watchLicense(store.id)
                    onReady(store)
                }
                .onFailure { err ->
                    _uiState.update { it.copy(loading = false, errorMessage = err.message) }
                }
        }
    }

    fun loginOwner(email: String, pin: String, onReady: (Store) -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorMessage = null, infoMessage = null) }
            repository.loginOwnerWithEmailAndPin(email, pin)
                .onSuccess { store ->
                    val superAdmin = repository.isCurrentUserSuperAdmin(store.ownerEmail) ||
                        AppRoles.isSuperAdminEmail(store.ownerEmail)
                    _uiState.update {
                        it.copy(
                            loading = false,
                            activeStore = store,
                            activeShift = null,
                            isOwnerSession = true,
                            isSuperAdmin = superAdmin
                        )
                    }
                    watchLicense(store.id)
                    onReady(store)
                }
                .onFailure { err ->
                    _uiState.update { it.copy(loading = false, errorMessage = err.message) }
                }
        }
    }

    fun loginEmployee(
        storeCode: String,
        employeeName: String,
        pin: String,
        onReady: (Store) -> Unit
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorMessage = null, infoMessage = null) }
            repository.loginEmployeeAndOpenShift(storeCode, employeeName, pin)
                .onSuccess { (store, shift) ->
                    _uiState.update {
                        it.copy(
                            loading = false,
                            activeStore = store,
                            activeShift = if (store.canOperate) shift else null,
                            isOwnerSession = false,
                            isSuperAdmin = false
                        )
                    }
                    watchLicense(store.id)
                    onReady(store)
                }
                .onFailure { err ->
                    _uiState.update { it.copy(loading = false, errorMessage = err.message) }
                }
        }
    }

    private fun watchLicense(storeId: String) {
        storeObserverJob?.cancel()
        storeObserverJob = viewModelScope.launch {
            repository.observeStore(storeId).collect { updated ->
                if (updated != null) {
                    _uiState.update { it.copy(activeStore = updated) }
                }
            }
        }
    }

    fun clearSession() {
        storeObserverJob?.cancel()
        repository.signOut()
        _uiState.update {
            it.copy(
                activeStore = null,
                activeShift = null,
                isOwnerSession = false,
                isSuperAdmin = false,
                errorMessage = null,
                infoMessage = null
            )
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/auth/RoleSelectorScreen.kt',
    name: 'RoleSelectorScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Pantalla inicial limpia con solo 2 caminos: Dueño / Mi tienda y Colaborador / Turno.',
    content: `package pe.vozcaja.pos.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
fun RoleSelectorScreen(
    onOwnerClick: () -> Unit,
    onEmployeeClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp, vertical = 48.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Column {
            Text(
                text = "VozCaja POS",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Registra tus ventas por voz, controla turnos y envía el cierre por WhatsApp.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(
                onClick = onOwnerClick,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
            ) {
                Text("Soy dueño / Mi tienda")
            }

            OutlinedButton(
                onClick = onEmployeeClick,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
            ) {
                Text("Soy colaborador / Entrar al turno")
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/auth/OwnerAuthScreen.kt',
    name: 'OwnerAuthScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Registro y acceso por Correo + PIN con Categoría, Sub-rubro, etiquetas dinámicas y selector nativo de correo.',
    content: `package pe.vozcaja.pos.ui.auth

import android.accounts.AccountManager
import android.app.Activity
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
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.Store

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OwnerAuthScreen(
    viewModel: AuthViewModel,
    onBack: () -> Unit,
    onSuccess: (Store) -> Unit
) {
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
                viewModel.onAccountPickerMessage("Correo seleccionado: \$chosenEmail")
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
            text = "Ingresa con tu correo y un PIN numérico de 4 a 6 dígitos.",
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
                        viewModel.onAccountPickerMessage("No se pudo abrir el selector del celular. Escribe tu correo arriba.")
                    }
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Elegir correo del celular")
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
                    text = "\${selectedRubric.labelCatalog} · \${selectedRubric.labelStaff} · \${selectedRubric.labelNote}",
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
                text = "Cupo gratuito de prueba: \${state.trialCount} / \${state.trialCap} negocios",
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
            enabled = !state.loading,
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
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/auth/EmployeeAuthScreen.kt',
    name: 'EmployeeAuthScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Inicio de turno de colaborador mediante codigoTienda, nombre y PIN hasheado.',
    content: `package pe.vozcaja.pos.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.data.model.Store

@Composable
fun EmployeeAuthScreen(
    viewModel: AuthViewModel,
    onBack: () -> Unit,
    onSuccess: (Store) -> Unit
) {
    val state by viewModel.uiState.collectAsState()
    var storeCode by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        TextButton(onClick = onBack) { Text("Volver") }

        Text(
            text = "Ingreso de colaborador",
            style = MaterialTheme.typography.headlineSmall
        )
        Text(
            text = "Al ingresar se registrará automáticamente tu hora de entrada.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        OutlinedTextField(
            value = storeCode,
            onValueChange = { storeCode = it.uppercase() },
            label = { Text("Código de tienda (ej. BDC-482K)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text("Nombre del colaborador") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        OutlinedTextField(
            value = pin,
            onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) pin = it },
            label = { Text("PIN personal (4 a 6 dígitos)") },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        state.errorMessage?.let {
            Text(text = it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }

        Button(
            enabled = !state.loading && storeCode.isNotBlank() && name.isNotBlank() && pin.length in 4..6,
            onClick = { viewModel.loginEmployee(storeCode, name, pin, onSuccess) },
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
        ) {
            Text("Iniciar turno")
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/home/MainHomeScreen.kt',
    name: 'MainHomeScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Contenedor principal con tema dinámico por rubro y pestañas: Caja, Productos/Servicios, Historial (dueño), Mi tienda y Super Admin.',
    content: `package pe.vozcaja.pos.ui.home

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.ui.admin.AdminDashboardScreen
import pe.vozcaja.pos.ui.catalog.CatalogCleanupScreen
import pe.vozcaja.pos.ui.history.HistoryScreen
import pe.vozcaja.pos.ui.pos.ShiftPosScreen
import pe.vozcaja.pos.ui.store.MyStoreScreen
import pe.vozcaja.pos.ui.theme.VozCajaTheme

@Composable
fun MainHomeScreen(
    store: Store?,
    shift: Shift?,
    isOwner: Boolean,
    isSuperAdmin: Boolean,
    onStoreUpdated: (Store) -> Unit,
    onLogout: () -> Unit
) {
    var selectedTab by remember { mutableIntStateOf(0) }
    val rubric = remember(store?.rubricId, store?.category) {
        RubricCatalog.resolveForStore(store?.rubricId, store?.category)
    }
    val accentHex = if (selectedTab == 4) "#0F172A" else (store?.accentColor ?: rubric.accentHex)

    VozCajaTheme(accentHex = accentHex) {
        Scaffold(
            bottomBar = {
                NavigationBar {
                    NavigationBarItem(
                        selected = selectedTab == 0,
                        onClick = { selectedTab = 0 },
                        icon = { Icon(Icons.Default.Mic, contentDescription = "Caja") },
                        label = { Text("Caja") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 1,
                        onClick = { selectedTab = 1 },
                        icon = { Icon(Icons.Default.QrCode2, contentDescription = rubric.labelCatalog) },
                        label = { Text(rubric.labelCatalog) }
                    )
                    if (isOwner) {
                        NavigationBarItem(
                            selected = selectedTab == 2,
                            onClick = { selectedTab = 2 },
                            icon = { Icon(Icons.Default.CalendarMonth, contentDescription = "Historial") },
                            label = { Text("Historial") }
                        )
                        NavigationBarItem(
                            selected = selectedTab == 3,
                            onClick = { selectedTab = 3 },
                            icon = { Icon(Icons.Default.Storefront, contentDescription = "Mi tienda") },
                            label = { Text("Mi tienda") }
                        )
                    }
                    if (isSuperAdmin) {
                        NavigationBarItem(
                            selected = selectedTab == 4,
                            onClick = { selectedTab = 4 },
                            icon = { Icon(Icons.Default.AdminPanelSettings, contentDescription = "Admin") },
                            label = { Text("Admin") }
                        )
                    }
                }
            }
        ) { innerPadding ->
            Box(modifier = Modifier.padding(innerPadding)) {
                when (selectedTab) {
                    0 -> ShiftPosScreen(
                        store = store,
                        shift = shift,
                        isOwner = isOwner,
                        onOpenCatalog = { selectedTab = 1 },
                        onLogout = onLogout
                    )
                    1 -> CatalogCleanupScreen(
                        store = store,
                        isOwner = isOwner,
                        onBack = { selectedTab = 0 }
                    )
                    2 -> HistoryScreen(
                        store = store
                    )
                    3 -> MyStoreScreen(
                        store = store,
                        onStoreUpdated = onStoreUpdated,
                        onLogout = onLogout
                    )
                    4 -> AdminDashboardScreen(
                        onBack = { selectedTab = 0 }
                    )
                }
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/store/MyStoreScreen.kt',
    name: 'MyStoreScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Panel del dueño: rubro y color personalizable, equipo dinámico, respaldo JSON/CSV y guía de voz offline.',
    content: `package pe.vozcaja.pos.ui.store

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
                                    feedback = "Código copiado: \${activeStore.code}"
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
                    value = "\${rubric.category} (\${rubric.labelCatalog} · \${rubric.labelStaff})",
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
                            text = { Text("\${option.category} (\${option.labelCatalog} · \${option.labelStaff})") },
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
                                        feedback = "Rubro actualizado a \${option.category}."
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
            Text("Agregar \${rubric.labelStaff.lowercase()}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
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
                                feedback = "\${it.name} agregado con PIN protegido."
                                newEmpName = ""
                                newEmpPin = ""
                            }
                            .onFailure { feedback = it.message }
                    }
                },
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
            ) {
                Text("Guardar \${rubric.labelStaff.lowercase()}")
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
                            putExtra(Intent.EXTRA_SUBJECT, "Respaldo VozCaja \${activeStore.code}")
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
                            putExtra(Intent.EXTRA_SUBJECT, "Ventas VozCaja \${activeStore.code}.csv")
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
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/license/LicenseBlockedScreen.kt',
    name: 'LicenseBlockedScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Pantalla de bloqueo cuando la tienda está suspended o expired con contacto directo por WhatsApp.',
    content: `package pe.vozcaja.pos.ui.license

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper

@Composable
fun LicenseBlockedScreen(
    storeName: String,
    storeCode: String,
    licenseStatus: String,
    supportWhatsapp: String,
    onBackToLogin: () -> Unit
) {
    val context = LocalContext.current
    val label = if (licenseStatus == "expired") "expirada" else "suspendida"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = "Operación bloqueada",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.error
        )
        Text(
            text = "La licencia de \$storeName (\$storeCode) se encuentra \$label. El registro de ventas está pausado hasta reactivarla.",
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.padding(top = 12.dp, bottom = 24.dp)
        )

        Button(
            onClick = {
                val msg = "Hola, necesito reactivar la licencia de mi tienda \$storeName (\$storeCode)."
                WhatsappShareHelper.openWhatsappChat(context, supportWhatsapp, msg)
            },
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
        ) {
            Text("Contactar soporte por WhatsApp")
        }

        TextButton(
            onClick = onBackToLogin,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp)
        ) {
            Text("Volver al inicio")
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/pos/ShiftPosScreen.kt',
    name: 'ShiftPosScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Fase 1: Botón circular grande de voz, selector rápido de guardados, aviso offline, verificación editable y cierre obligatorio WhatsApp para colaborador.',
    content: `package pe.vozcaja.pos.ui.pos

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
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
        val rawToStore = pendingRawText.ifBlank { "\$itemName, \$amount soles" }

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
                statusMessage = "Guardado: \$itemName — S/ \${String.format(Locale("es", "PE"), "%.2f", amount)}"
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
            errorMessage = "Sin conexión y sin paquete de voz offline. Descarga Español offline en Ajustes o toca \${rubric.labelCatalog}."
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (!online) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color(0xFFFFFBEB))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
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

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(activeStore.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(
                    text = "\${rubric.labelStaff}: \${shift?.employeeName ?: "Dueño"} · \${savedSales.size} ventas",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            TextButton(onClick = { if (savedCatalog.isNotEmpty()) quickPickOpen = true else onOpenCatalog() }) {
                Text(rubric.labelCatalog)
            }
        }

        Text(
            text = String.format(Locale("es", "PE"), "S/ %.2f", total),
            style = MaterialTheme.typography.displaySmall,
            fontWeight = FontWeight.Bold
        )

        Column(
            modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Button(
                onClick = {
                    val currentlyOnline = isDeviceOnline(context)
                    online = currentlyOnline
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        // es-PE suele no tener paquete offline; sin internet pedimos modo offline con es-US
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, if (currentlyOnline) "es-PE" else "es-US")
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, if (currentlyOnline) "es-PE" else "es-US")
                        if (!currentlyOnline) {
                            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                        }
                        putExtra(RecognizerIntent.EXTRA_PROMPT, "Ej. \${rubric.voiceExamples.first()}")
                    }
                    runCatching { voiceLauncher.launch(intent) }.onFailure {
                        errorMessage = if (!currentlyOnline) {
                            "Sin red y sin paquete de voz offline. Descárgalo en Ajustes o elige de \${rubric.labelCatalog.lowercase()}."
                        } else {
                            "Voz no disponible ahora. Escribe abajo o elige de \${rubric.labelCatalog.lowercase()}."
                        }
                    }
                },
                shape = CircleShape,
                contentPadding = PaddingValues(0.dp),
                modifier = Modifier.size(84.dp)
            ) {
                Icon(Icons.Default.Mic, contentDescription = "Dictar venta", modifier = Modifier.size(38.dp))
            }
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = "Toca para dictar (ej. \\"\${rubric.voiceExamples.first()}\\")",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (hasPendingSale) {
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Verifica antes de guardar", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = pendingItemName,
                            onValueChange = { pendingItemName = it },
                            label = { Text(rubric.labelCatalogSingular) },
                            singleLine = true,
                            modifier = Modifier.weight(1.4f)
                        )
                        OutlinedTextField(
                            value = pendingAmountText,
                            onValueChange = { pendingAmountText = it },
                            label = { Text("S/") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.weight(0.8f)
                        )
                    }
                    OutlinedTextField(
                        value = pendingNote,
                        onValueChange = { pendingNote = it },
                        label = { Text("\${rubric.labelNote} (opcional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(onClick = { confirmAndSaveSale() }, modifier = Modifier.weight(1f)) {
                            Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                            Text("  Guardar venta")
                        }
                        OutlinedButton(onClick = {
                            hasPendingSale = false
                            errorMessage = null
                        }) { Text("Descartar") }
                    }
                }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                OutlinedTextField(
                    value = voiceDraft,
                    onValueChange = { voiceDraft = it },
                    label = { Text("O escribe ej. \${rubric.voiceExamples.first()}") },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                OutlinedButton(
                    onClick = { loadForConfirmation(voiceDraft) },
                    enabled = voiceDraft.isNotBlank(),
                    modifier = Modifier.height(52.dp)
                ) { Text("Revisar") }
            }
        }

        errorMessage?.let { Text(text = it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        statusMessage?.let { Text(text = it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall) }

        HorizontalDivider()

        if (savedSales.isEmpty()) {
            Column(modifier = Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Aún no hay ventas guardadas en este turno.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(savedSales, key = { it.id.ifBlank { it.createdAt.toString() + it.itemName } }) { sale ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = sale.itemName + (if (!sale.note.isNullOrBlank()) " · \${sale.note}" else ""),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = "\\"\${sale.rawVoiceText}\\" · \${sale.employeeName}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(String.format(Locale("es", "PE"), "S/ %.2f", sale.amount), fontWeight = FontWeight.SemiBold)
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
            }
        }

        // Control de cierre: el colaborador solo cierra enviando resumen por WhatsApp (o PIN del dueño si falla WhatsApp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Button(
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
                Text(if (isOwner) "Cerrar y WhatsApp" else "Cerrar turno y enviar por WhatsApp")
            }
            if (isOwner) {
                OutlinedButton(onClick = onLogout) { Text("Salir") }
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
            title = { Text("Elegir de \${rubric.labelCatalog}") },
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
                                    pendingRawText = "\${rubric.labelCatalogSingular}: \${item.name}"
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
                                    if (item.trackStock) "Stock: \${item.stock}" else "Sin control de stock",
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
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/catalog/CatalogCleanupScreen.kt',
    name: 'CatalogCleanupScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Productos/Servicios progresivos con fotos opcionales, solo lectura para colaborador y edición completa para dueño.',
    content: `package pe.vozcaja.pos.ui.catalog

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
                .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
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
        modifier = Modifier.fillMaxSize().padding(20.dp),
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
                label = { Text("Buscar \${rubric.labelCatalogSingular.lowercase()}...") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
            )
            feedback?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 4.dp))
            }
        }

        if (isOwner) {
            item {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Guardar \${rubric.labelCatalogSingular.lowercase()}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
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
                            label = { Text("\${rubric.labelNote} (opcional)") },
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
                                        feedback = "Guardado: \$itemName"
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
            Text("Guardados (\${filteredCatalog.size})", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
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
                                (if (!item.note.isNullOrBlank()) " · \${item.note}" else ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Text(
                        text = if (item.trackStock) "Stock: \${item.stock}" else "Sin stock",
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
                                                    feedback = "Stock de \${item.name}: \$nextStock"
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
                title = { Text("Editar \${rubric.labelCatalogSingular.lowercase()}") },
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
                            label = { Text("\${rubric.labelNote} (opcional)") },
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
                            Text("Eliminar \${rubric.labelCatalogSingular.lowercase()}")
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
                                    feedback = "Actualizado: \$editName"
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
                title = { Text("Eliminar \${victim.name}") },
                text = { Text("Se quitará de la lista guardada. Tus ventas pasadas no se borrarán.") },
                confirmButton = {
                    Button(
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                        onClick = {
                            scope.launch {
                                repository.deleteCatalogProduct(activeStore.id, victim.id)
                                feedback = "Eliminado: \${victim.name}"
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
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/history/HistoryScreen.kt',
    name: 'HistoryScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Historial y reportes solo para dueño: filtros por fecha y cajero, cuentas por cajero y exportación Excel (CSV) y PDF.',
    content: `package pe.vozcaja.pos.ui.history

import android.app.DatePickerDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    store: Store?,
    repository: FirestoreRepository = remember { FirestoreRepository() }
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }
    val staffShortLabel = remember(rubric) { rubric.labelStaff.split(" / ").firstOrNull() ?: "Cajero" }

    val sales by remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
        .collectAsState(initial = emptyList())
    val shifts by remember(activeStore.id) { repository.observeStoreShifts(activeStore.id) }
        .collectAsState(initial = emptyList())

    var rangeMode by remember { mutableIntStateOf(1) } // 0=Hoy, 1=Semana, 2=Mes, 3=Fechas
    var subTab by remember { mutableIntStateOf(0) } // 0=Ventas, 1=Por cajero, 2=Turnos
    var staffFilter by remember { mutableStateOf("all") }
    var staffMenuOpen by remember { mutableStateOf(false) }
    var exportFeedback by remember { mutableStateOf<String?>(null) }

    val nowCal = remember { Calendar.getInstance() }
    var customFromMs by remember {
        mutableLongStateOf(Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, -7) }.timeInMillis)
    }
    var customToMs by remember { mutableLongStateOf(nowCal.timeInMillis) }

    val dateFmt = remember { SimpleDateFormat("dd/MM/yyyy", Locale("es", "PE")) }
    val dateTimeFmt = remember { SimpleDateFormat("dd MMM HH:mm", Locale("es", "PE")) }

    val (startMs, endMs, label) = remember(rangeMode, customFromMs, customToMs) {
        val end = Calendar.getInstance().apply {
            if (rangeMode == 3) timeInMillis = customToMs
            set(Calendar.HOUR_OF_DAY, 23); set(Calendar.MINUTE, 59); set(Calendar.SECOND, 59); set(Calendar.MILLISECOND, 999)
        }.timeInMillis
        val start = Calendar.getInstance().apply {
            when (rangeMode) {
                0 -> {}
                1 -> add(Calendar.DAY_OF_YEAR, -6)
                2 -> set(Calendar.DAY_OF_MONTH, 1)
                else -> timeInMillis = customFromMs
            }
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val title = when (rangeMode) {
            0 -> "Hoy"
            1 -> "Últimos 7 días"
            2 -> "Este mes"
            else -> "\${dateFmt.format(Date(start))} al \${dateFmt.format(Date(end))}"
        }
        Triple(start, end, title)
    }

    val staffOptions = remember(sales, shifts) {
        (sales.map { it.employeeName } + shifts.map { it.employeeName })
            .map { it.ifBlank { "Dueño" } }
            .distinct()
            .sorted()
    }

    val dateFilteredSales = remember(sales, startMs, endMs) {
        sales.filter {
            val ms = it.createdAt?.toDate()?.time ?: System.currentTimeMillis()
            ms in startMs..endMs
        }
    }
    val filteredSales = remember(dateFilteredSales, staffFilter) {
        if (staffFilter == "all") dateFilteredSales
        else dateFilteredSales.filter { it.employeeName.ifBlank { "Dueño" } == staffFilter }
    }
    val filteredShifts = remember(shifts, startMs, endMs, staffFilter) {
        shifts.filter {
            val ms = it.openedAt?.toDate()?.time ?: System.currentTimeMillis()
            val matchStaff = staffFilter == "all" || it.employeeName.ifBlank { "Dueño" } == staffFilter
            ms in startMs..endMs && matchStaff
        }
    }
    val cashierSummary = remember(dateFilteredSales) {
        ReportExportHelper.buildCashierSummary(dateFilteredSales)
    }
    val total = filteredSales.sumOf { it.amount }
    val avg = if (filteredSales.isNotEmpty()) total / filteredSales.size else 0.0

    fun pickDate(initialMs: Long, onPicked: (Long) -> Unit) {
        val cal = Calendar.getInstance().apply { timeInMillis = initialMs }
        DatePickerDialog(
            context,
            { _, year, month, day ->
                val out = Calendar.getInstance().apply { set(year, month, day) }
                onPicked(out.timeInMillis)
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show()
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Historial", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = {
                        exportFeedback = ReportExportHelper.exportSalesCsv(
                            context = context,
                            storeName = activeStore.name,
                            storeCode = activeStore.code,
                            periodLabel = label,
                            staffLabel = staffShortLabel,
                            staffFilterLabel = if (staffFilter == "all") "Todos" else staffFilter,
                            sales = filteredSales,
                            summary = cashierSummary
                        )
                    }
                ) { Text("Excel") }
                OutlinedButton(
                    modifier = Modifier.weight(1f),
                    onClick = {
                        exportFeedback = ReportExportHelper.exportSalesPdf(
                            context = context,
                            storeName = activeStore.name,
                            storeCode = activeStore.code,
                            periodLabel = label,
                            staffLabel = staffShortLabel,
                            staffFilterLabel = if (staffFilter == "all") "Todos" else staffFilter,
                            sales = filteredSales,
                            summary = cashierSummary
                        )
                    }
                ) { Text("PDF") }
                Button(
                    modifier = Modifier.weight(1f),
                    onClick = {
                        val summary = "*Reporte \${activeStore.name}* (\${activeStore.code})\\n" +
                            "Periodo: \$label\\n" +
                            "Total: \${String.format(Locale("es", "PE"), "S/ %.2f", total)}\\n" +
                            "Ventas: \${filteredSales.size} · Prom: \${String.format(Locale("es", "PE"), "S/ %.2f", avg)}"
                        WhatsappShareHelper.openWhatsappChat(context, activeStore.whatsapp, summary)
                    }
                ) { Text("WhatsApp") }
            }
        }

        exportFeedback?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            listOf("Hoy", "Semana", "Mes", "Fechas").forEachIndexed { idx, txt ->
                if (rangeMode == idx) {
                    Button(onClick = { rangeMode = idx }, modifier = Modifier.weight(1f)) { Text(txt) }
                } else {
                    OutlinedButton(onClick = { rangeMode = idx }, modifier = Modifier.weight(1f)) { Text(txt) }
                }
            }
        }

        if (rangeMode == 3) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = { pickDate(customFromMs) { customFromMs = it } }, modifier = Modifier.weight(1f)) {
                    Text("Desde: \${dateFmt.format(Date(customFromMs))}")
                }
                OutlinedButton(onClick = { pickDate(customToMs) { customToMs = it } }, modifier = Modifier.weight(1f)) {
                    Text("Hasta: \${dateFmt.format(Date(customToMs))}")
                }
            }
        }

        if (staffOptions.size > 1) {
            ExposedDropdownMenuBox(
                expanded = staffMenuOpen,
                onExpandedChange = { staffMenuOpen = !staffMenuOpen }
            ) {
                OutlinedTextField(
                    value = if (staffFilter == "all") "Todos (\${rubric.labelStaff})" else staffFilter,
                    onValueChange = {},
                    readOnly = true,
                    singleLine = true,
                    label = { Text("Filtrar por \${staffShortLabel.lowercase()}") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = staffMenuOpen) },
                    modifier = Modifier.menuAnchor().fillMaxWidth()
                )
                ExposedDropdownMenu(
                    expanded = staffMenuOpen,
                    onDismissRequest = { staffMenuOpen = false }
                ) {
                    DropdownMenuItem(
                        text = { Text("Todos (\${rubric.labelStaff})") },
                        onClick = { staffFilter = "all"; staffMenuOpen = false }
                    )
                    staffOptions.forEach { name ->
                        DropdownMenuItem(
                            text = { Text(name) },
                            onClick = { staffFilter = name; staffMenuOpen = false }
                        )
                    }
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Card(modifier = Modifier.weight(1.2f)) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Total", style = MaterialTheme.typography.bodySmall)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", total), fontWeight = FontWeight.Bold)
                }
            }
            Card(modifier = Modifier.weight(0.8f)) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Ventas", style = MaterialTheme.typography.bodySmall)
                    Text("\${filteredSales.size}", fontWeight = FontWeight.Bold)
                }
            }
            Card(modifier = Modifier.weight(1f)) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Promedio", style = MaterialTheme.typography.bodySmall)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", avg), fontWeight = FontWeight.Bold)
                }
            }
        }

        TabRow(selectedTabIndex = subTab) {
            Tab(selected = subTab == 0, onClick = { subTab = 0 }, text = { Text("Ventas (\${filteredSales.size})") })
            Tab(selected = subTab == 1, onClick = { subTab = 1 }, text = { Text("Por \${staffShortLabel.lowercase()}") })
            Tab(selected = subTab == 2, onClick = { subTab = 2 }, text = { Text("Turnos (\${filteredShifts.size})") })
        }

        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (subTab) {
                0 -> items(filteredSales, key = { it.id }) { sale ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sale.itemName, fontWeight = FontWeight.Medium)
                            Text(
                                "\${sale.employeeName} · \${sale.createdAt?.toDate()?.let { dateTimeFmt.format(it) }.orEmpty()}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(String.format(Locale("es", "PE"), "S/ %.2f", sale.amount), fontWeight = FontWeight.SemiBold)
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
                1 -> items(cashierSummary, key = { it.employeeName }) { row ->
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(row.employeeName, fontWeight = FontWeight.Medium)
                                Text(
                                    "\${row.saleCount} ventas · \${String.format(Locale.US, "%.0f%%", row.sharePct)} del total",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Text(String.format(Locale("es", "PE"), "S/ %.2f", row.totalAmount), fontWeight = FontWeight.Bold)
                        }
                        LinearProgressIndicator(
                            progress = { (row.sharePct / 100.0).toFloat().coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton(onClick = {
                                staffFilter = row.employeeName
                                subTab = 0
                            }) { Text("Ver sus ventas") }
                        }
                    }
                    HorizontalDivider()
                }
                else -> items(filteredShifts, key = { it.id }) { sh ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sh.employeeName, fontWeight = FontWeight.Medium)
                            Text(
                                text = "\${sh.saleCount} ventas · " + when {
                                    sh.closedAt == null -> "Abierto"
                                    sh.sentWhatsapp -> "Enviado WhatsApp"
                                    else -> "Cerrado sin WhatsApp"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (sh.closedAt != null && !sh.sentWhatsapp) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(String.format(Locale("es", "PE"), "S/ %.2f", sh.totalSales), fontWeight = FontWeight.SemiBold)
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/admin/AdminDashboardScreen.kt',
    name: 'AdminDashboardScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Pestaña Super Admin integrada dentro de la cuenta principal: lista tiendas, filtra free_trial, activa/suspende y elimina.',
    content: `package pe.vozcaja.pos.ui.admin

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
                Text("\${stores.size} tiendas visibles", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                    Text("\${store.name} · \${store.code}", fontWeight = FontWeight.SemiBold)
                    Text(
                        text = "\${store.ownerEmail} · \${store.licensePlan} · \${store.licenseStatus}",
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
                                .onSuccess { count -> adminFeedback = "Se borraron \$count negocios." }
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
`,
  },
];
