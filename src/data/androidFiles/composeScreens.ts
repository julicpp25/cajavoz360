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
                onLockCashier = {
                    authViewModel.clearSession()
                    navController.navigate(Routes.EMPLOYEE_AUTH) {
                        popUpTo(0) { inclusive = true }
                    }
                },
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
                            isSuperAdmin = superAdmin,
                            infoMessage = "Cuenta creada. Enviamos correo de bienvenida/verificación a \${store.ownerEmail}."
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

    fun sendPinResetEmail(email: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorMessage = null, infoMessage = null) }
            repository.sendOwnerPinResetEmail(email)
                .onSuccess { msg ->
                    _uiState.update { it.copy(loading = false, infoMessage = msg) }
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

    fun resetLocalAuthState() {
        storeObserverJob?.cancel()
        repository.signOut()
        _uiState.update {
            it.copy(
                loading = false,
                errorMessage = null,
                infoMessage = "Sesión local limpiada. Si tu PIN quedó desincronizado, usa 'Reiniciar claves en Nube Firebase'."
            )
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
    summary: 'Pantalla inicial moderna y colorida con solo 2 caminos: Dueño / Mi tienda y Colaborador / Turno.',
    content: `package pe.vozcaja.pos.ui.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.ui.theme.BrandEmerald
import pe.vozcaja.pos.ui.theme.BrandIndigo
import pe.vozcaja.pos.ui.theme.BrandIndigoSoft

@Composable
fun RoleSelectorScreen(
    onOwnerClick: () -> Unit,
    onEmployeeClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 22.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(26.dp))
                    .background(
                        Brush.linearGradient(
                            colors = listOf(
                                BrandEmerald,
                                Color(0xFF0F766E),
                                BrandIndigo
                            )
                        )
                    )
                    .padding(24.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color.White.copy(alpha = 0.2f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Storefront,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(28.dp)
                        )
                    }
                    Text(
                        text = "VozCaja POS",
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = Color.White
                    )
                    Text(
                        text = "Cobra hablando, controla tu stock y envía el cierre de turno por WhatsApp incluso sin señal.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color.White.copy(alpha = 0.9f)
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Dictado por voz en español · Offline",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = "S/ PEN",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        color = BrandEmerald
                    )
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = BrandEmerald,
                shadowElevation = 4.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .clickable(onClick = onOwnerClick)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(Color.White.copy(alpha = 0.18f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Storefront,
                            contentDescription = null,
                            tint = Color.White
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Soy dueño / Mi tienda",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = "Rubro, catálogo, colaboradores y reportes",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.86f)
                        )
                    }
                    Icon(
                        imageVector = Icons.Default.ChevronRight,
                        contentDescription = null,
                        tint = Color.White
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .clickable(onClick = onEmployeeClick)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 18.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(BrandIndigoSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Default.Badge,
                            contentDescription = null,
                            tint = BrandIndigo
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Soy colaborador / Entrar al turno",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = "Ingresa con código de tienda, nombre y PIN",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Icon(
                        imageVector = Icons.Default.ChevronRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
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
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OwnerAuthScreen(
    viewModel: AuthViewModel,
    onBack: () -> Unit,
    onSuccess: (Store) -> Unit
) {
    val state by viewModel.uiState.collectAsState()
    val context = LocalContext.current

    var mode by remember { mutableIntStateOf(0) } // 0 = Registrar, 1 = Ya tengo cuenta
    var email by remember { mutableStateOf(viewModel.getLastOwnerEmail()) }
    var storeName by remember { mutableStateOf("") }
    var whatsapp by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var showKeyResetHelp by remember { mutableStateOf(false) }
    var resetDialogOpen by remember { mutableStateOf(false) }
    var resetEmail by remember { mutableStateOf(viewModel.getLastOwnerEmail()) }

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
            androidx.compose.material3.Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.primaryContainer,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = info,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(12.dp)
                )
            }
        }

        state.errorMessage?.let { error ->
            androidx.compose.material3.Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.error.copy(alpha = 0.1f),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = error,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(12.dp)
                )
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Button(
            enabled = !state.loading,
            shape = RoundedCornerShape(14.dp),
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
                .height(54.dp)
        ) {
            Text(
                text = when {
                    state.loading -> "Ingresando..."
                    mode == 0 -> "Crear negocio y entrar"
                    else -> "Entrar a mi negocio"
                },
                fontWeight = FontWeight.Bold
            )
        }

        TextButton(
            onClick = {
                resetEmail = email
                resetDialogOpen = true
            },
            modifier = Modifier.align(Alignment.CenterHorizontally)
        ) {
            Text(
                text = "¿Olvidaste tu PIN? Recuperar por correo",
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold
            )
        }

        Surface(
            shape = RoundedCornerShape(10.dp),
            color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.45f),
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(
                text = "Modo sin internet: una vez ingreses con conexión, tu correo y PIN quedan cifrados en el teléfono para abrir caja offline.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
            )
        }

        TextButton(
            onClick = { showKeyResetHelp = !showKeyResetHelp },
            modifier = Modifier.align(Alignment.CenterHorizontally)
        ) {
            Text(
                text = "Opciones avanzadas de Nube Firebase",
                style = MaterialTheme.typography.bodySmall
            )
        }

        if (showKeyResetHelp || state.errorMessage != null) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.4f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = "Reiniciar claves en Firebase / Firestore",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "Si usaste tu correo antes en la web o cambiaste de PIN, usa recuperar por correo o abre Nube Firebase para reiniciar claves.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedButton(
                        onClick = {
                            val uri = Uri.parse("https://ais-dev-uuanvisfts3vpeyvwj5qs6-373507003832.us-east1.run.app")
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                                .onFailure {
                                    viewModel.onAccountPickerMessage(
                                        "Abre Nube Firebase en tu navegador: https://ais-dev-uuanvisfts3vpeyvwj5qs6-373507003832.us-east1.run.app"
                                    )
                                }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Abrir Nube Firebase (reiniciar claves)")
                    }
                    TextButton(
                        onClick = {
                            pin = ""
                            viewModel.resetLocalAuthState()
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Limpiar sesión local del teléfono")
                    }
                }
            }
        }
    }

    if (resetDialogOpen) {
        AlertDialog(
            onDismissRequest = { if (!state.loading) resetDialogOpen = false },
            title = { Text("Recuperar PIN por correo") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Te enviaremos un enlace de Firebase a tu correo. Al abrirlo, escribe un número de 6 dígitos como tu nueva clave e inicia sesión aquí con ese PIN.",
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedTextField(
                        value = resetEmail,
                        onValueChange = { resetEmail = it },
                        label = { Text("Correo del negocio") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !state.loading && resetEmail.contains("@"),
                    onClick = {
                        viewModel.sendPinResetEmail(resetEmail)
                        mode = 1
                        resetDialogOpen = false
                    }
                ) {
                    Text("Enviar enlace")
                }
            },
            dismissButton = {
                TextButton(enabled = !state.loading, onClick = { resetDialogOpen = false }) {
                    Text("Cancelar")
                }
            }
        )
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/auth/EmployeeAuthScreen.kt',
    name: 'EmployeeAuthScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Inicio de turno de colaborador mediante codigoTienda, nombre y PIN verificado en Firebase Auth.',
    content: `package pe.vozcaja.pos.ui.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.ui.theme.BrandIndigo
import pe.vozcaja.pos.ui.theme.BrandIndigoSoft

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
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(22.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        TextButton(onClick = onBack) {
            Icon(Icons.Default.ArrowBack, contentDescription = null, modifier = Modifier.size(18.dp))
            Text("  Volver")
        }

        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(BrandIndigoSoft),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.Badge, contentDescription = null, tint = BrandIndigo)
                }
                Column {
                    Text(
                        text = "Ingreso de colaborador",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "Tu entrada queda registrada automáticamente al abrir el turno.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedTextField(
                    value = storeCode,
                    onValueChange = { storeCode = it.uppercase() },
                    label = { Text("Código de tienda (ej. BDC-482K)") },
                    shape = RoundedCornerShape(12.dp),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Tu nombre (como te registró el dueño)") },
                    shape = RoundedCornerShape(12.dp),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = pin,
                    onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) pin = it },
                    label = { Text("PIN personal (4 a 6 dígitos)") },
                    shape = RoundedCornerShape(12.dp),
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                state.errorMessage?.let {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.error.copy(alpha = 0.1f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = it,
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }

                Button(
                    enabled = !state.loading && storeCode.isNotBlank() && name.trim().length >= 2 && pin.length in 4..6,
                    onClick = { viewModel.loginEmployee(storeCode, name, pin, onSuccess) },
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandIndigo),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                ) {
                    Text(if (state.loading) "Verificando..." else "Iniciar turno", fontWeight = FontWeight.Bold)
                }
            }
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
    onLockCashier: () -> Unit = {},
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
                        onLockCashier = onLockCashier,
                        onLogout = onLogout
                    )
                    1 -> CatalogCleanupScreen(
                        store = store,
                        isOwner = isOwner,
                        onBack = { selectedTab = 0 }
                    )
                    2 -> HistoryScreen(
                        store = store,
                        isOwner = isOwner
                    )
                    3 -> MyStoreScreen(
                        store = store,
                        onStoreUpdated = onStoreUpdated,
                        onLockCashier = onLockCashier,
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
    summary: 'Panel del dueño: rubro y color personalizable, CRUD completo de colaboradores (crear, editar, cambiar PIN, eliminar preservando ventas) y respaldo.',
    content: `package pe.vozcaja.pos.ui.store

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
                                        feedback = "Código copiado: \${activeStore.code}"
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
                            value = "\${rubric.category} (\${rubric.labelCatalog} · \${rubric.labelStaff})",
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
                            text = "Equipo y colaboradores (\${employees.size})",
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
                                        feedback = "\${it.name} (\${it.role}) agregado con acceso en la nube."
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
                        Text(if (staffBusy) "Creando acceso..." else "Guardar \${rubric.labelStaff.lowercase()}")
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
                                    text = "\${emp.role.ifBlank { "Cajero" }} · " +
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
                                            feedback = if (!emp.active) "\${emp.name} reactivado." else "Acceso de \${emp.name} revocado."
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
                            shape = RoundedCornerShape(12.dp),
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
                            text = if (pendingSyncCount > 0) "Pendientes offline (\${pendingSyncCount})" else "Nube sincronizada",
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
                                            feedback = if (count > 0) "Sincronizados \$count registros offline." else "Sin conexión aún; siguen a salvo en el teléfono."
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
                                    feedback = "Colaborador actualizado: \$editEmpName."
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
            title = { Text("Eliminar a \${victim.name}") },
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
                                    feedback = "\${victim.name} eliminado. Sus ventas históricas se mantienen intactas."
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
                        statusMessage = "Egreso guardado: \$itemName (-S/ \${String.format(Locale("es", "PE"), "%.2f", amount)})"
                    }.onFailure { err ->
                        errorMessage = err.message ?: "No se pudo guardar el egreso."
                    }
                } else {
                    val rawToStore = pendingRawText.ifBlank { "\$itemName, \$amount soles" }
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
                        statusMessage = "Venta guardada: \$itemName (+S/ \${String.format(Locale("es", "PE"), "%.2f", amount)})"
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
            pendingRawText = "Escaneo: \${match.name} (\$code)"
            pendingItemName = match.name
            pendingAmountText = String.format(Locale.US, "%.2f", match.referencePrice).removeSuffix(".00")
            pendingNote = match.note.orEmpty()
            pendingBarcode = match.barcode.ifBlank { code }
            hasPendingSale = true
            errorMessage = null
            statusMessage = "Escaneado: \${match.name} (S/ \${String.format(Locale("es", "PE"), "%.2f", match.referencePrice)})"
        } else {
            pendingRawText = "Código escaneado: \$code"
            pendingItemName = ""
            pendingAmountText = ""
            pendingNote = ""
            pendingBarcode = code
            hasPendingSale = true
            errorMessage = null
            statusMessage = "Código \$code leído. Completa nombre y monto para cobrar."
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
            errorMessage = "Sin conexión y sin paquete de voz offline. Descarga Español offline en Ajustes o toca \${rubric.labelCatalog}."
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
                            text = if (!online) "Sin internet · guardado local (\${pendingSyncCount} por subir)"
                            else "\${pendingSyncCount} registros pendientes de subir...",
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
                                    text = "\${rubric.labelStaff}: \${shift?.employeeName ?: "Dueño"}",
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
                                text = "Ingresos (\${savedSales.size}): +S/ \${String.format(Locale("es", "PE"), "%.2f", totalIncome)}",
                                style = MaterialTheme.typography.labelMedium,
                                color = Color.White.copy(alpha = 0.92f)
                            )
                            Text(
                                text = "Egresos (\${shiftExpenses.size}): -S/ \${String.format(Locale("es", "PE"), "%.2f", totalExpenses)}",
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
                                            if (movementMode == "expense") "Ej. egreso gaseosas, doscientos soles" else "Ej. \${rubric.voiceExamples.first()}"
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
                                text = "Toca mic o prueba: \\"\$samplePhrase\\"",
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
                                    text = "Código: \$pendingBarcode",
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
                                            label = { Text("Sale de: \${src.label}", style = MaterialTheme.typography.labelSmall) },
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                }
                            }
                            OutlinedTextField(
                                value = pendingNote,
                                onValueChange = { pendingNote = it },
                                label = { Text(if (movementMode == "expense") "Nota / Comprobante (opcional)" else "\${rubric.labelNote} (opcional)") },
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
                                    Text(if (movementMode == "expense") "Ej. pago gaseosa 200" else "O escribe ej. \${rubric.voiceExamples.first()}")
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
                            is ShiftMovementRow.SaleRow -> "s_" + row.sale.id.ifBlank { "\${row.ts}_\${row.sale.itemName}" }
                            is ShiftMovementRow.ExpenseRow -> "e_" + row.expense.id.ifBlank { "\${row.ts}_\${row.expense.description}" }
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
                                            text = sale.itemName + (if (!sale.note.isNullOrBlank()) " · \${sale.note}" else ""),
                                            fontWeight = FontWeight.Bold
                                        )
                                        Text(
                                            text = "\\"\${sale.rawVoiceText}\\" · \${sale.employeeName}" +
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
                                            text = "Egreso · \${exp.category} · \${if (exp.paymentSource == "caja") "Caja" else "Externo"} · \${exp.employeeName}" +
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
                                    movementMode = "sale"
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
                            statusMessage = "Ingreso actualizado: \$cleanName (+S/ \${String.format(Locale("es", "PE"), "%.2f", nextAmount)})"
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
                    "Se eliminará \${target.itemName} (+S/ \${String.format(Locale("es", "PE"), "%.2f", target.amount)}). Solo el dueño puede usar esta contingencia ante un error."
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
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/catalog/CatalogCleanupScreen.kt',
    name: 'CatalogCleanupScreen.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Productos/Servicios progresivos con fotos opcionales, solo lectura para colaborador y edición completa para dueño.',
    content: `package pe.vozcaja.pos.ui.catalog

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
                .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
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
            feedback = "Código escaneado: \$code"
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
                label = { Text("Buscar \${rubric.labelCatalogSingular.lowercase()} o código...") },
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
                                        feedback = "Guardado: \$itemName"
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
            Text("Guardados (\${filteredCatalog.size})", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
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
                                (if (item.barcode.isNotBlank()) " · \${item.barcode}" else "") +
                                (if (!item.note.isNullOrBlank()) " · \${item.note}" else ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = if (item.trackStock) "Stock: \${item.stock}" else "Sin stock",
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
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper
import pe.vozcaja.pos.data.model.Expense
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import pe.vozcaja.pos.ui.theme.WhatsappGreen
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private sealed class HistoryMovementRow(val sortMs: Long) {
    data class SaleItem(val sale: Sale, val ts: Long) : HistoryMovementRow(ts)
    data class ExpenseItem(val expense: Expense, val ts: Long) : HistoryMovementRow(ts)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    store: Store?,
    isOwner: Boolean = true,
    repository: FirestoreRepository = remember { FirestoreRepository() }
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var saleToEdit by remember { mutableStateOf<Sale?>(null) }
    var editSaleName by remember { mutableStateOf("") }
    var editSaleAmount by remember { mutableStateOf("") }
    var editSaleNote by remember { mutableStateOf("") }
    var editSaleError by remember { mutableStateOf<String?>(null) }
    var saleToDelete by remember { mutableStateOf<Sale?>(null) }
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }
    val staffShortLabel = remember(rubric) { rubric.labelStaff.split(" / ").firstOrNull() ?: "Cajero" }

    val sales by remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
        .collectAsState(initial = emptyList())
    val expenses by remember(activeStore.id) { repository.observeStoreExpenses(activeStore.id, isOwner = true) }
        .collectAsState(initial = emptyList())
    val shifts by remember(activeStore.id) { repository.observeStoreShifts(activeStore.id) }
        .collectAsState(initial = emptyList())

    var rangeMode by remember { mutableIntStateOf(1) } // 0=Hoy, 1=Semana, 2=Mes, 3=Fechas
    var movementFilter by remember { mutableIntStateOf(0) } // 0=Todos, 1=Ingresos, 2=Egresos
    var subTab by remember { mutableIntStateOf(0) } // 0=Movimientos, 1=Por cajero, 2=Turnos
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

    val staffOptions = remember(sales, expenses, shifts) {
        (sales.map { it.employeeName } + expenses.map { it.employeeName } + shifts.map { it.employeeName })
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
    val filteredExpenses = remember(expenses, startMs, endMs, staffFilter) {
        expenses.filter {
            val ms = it.createdAt?.toDate()?.time ?: System.currentTimeMillis()
            val matchStaff = staffFilter == "all" || it.employeeName.ifBlank { "Dueño" } == staffFilter
            ms in startMs..endMs && matchStaff
        }
    }
    val filteredShifts = remember(shifts, startMs, endMs, staffFilter) {
        shifts.filter {
            val ms = it.openedAt?.toDate()?.time ?: System.currentTimeMillis()
            val matchStaff = staffFilter == "all" || it.employeeName.ifBlank { "Dueño" } == staffFilter
            ms in startMs..endMs && matchStaff
        }
    }

    val movementRows = remember(filteredSales, filteredExpenses, movementFilter) {
        val list = mutableListOf<HistoryMovementRow>()
        if (movementFilter == 0 || movementFilter == 1) {
            filteredSales.forEach { s -> list.add(HistoryMovementRow.SaleItem(s, s.createdAt?.toDate()?.time ?: 0L)) }
        }
        if (movementFilter == 0 || movementFilter == 2) {
            filteredExpenses.forEach { e -> list.add(HistoryMovementRow.ExpenseItem(e, e.createdAt?.toDate()?.time ?: 0L)) }
        }
        list.sortedByDescending { it.sortMs }
    }

    val cashierSummary = remember(dateFilteredSales) {
        ReportExportHelper.buildCashierSummary(dateFilteredSales)
    }
    val totalIncome = filteredSales.sumOf { it.amount }
    val totalExpenses = filteredExpenses.sumOf { it.amount }
    val netBalance = totalIncome - totalExpenses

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
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 18.dp, vertical = 14.dp),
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
                    shape = RoundedCornerShape(12.dp),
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
                            summary = cashierSummary,
                            expenses = filteredExpenses
                        )
                    }
                ) { Text("Excel") }
                OutlinedButton(
                    shape = RoundedCornerShape(12.dp),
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
                            summary = cashierSummary,
                            expenses = filteredExpenses
                        )
                    }
                ) { Text("PDF") }
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsappGreen),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f),
                    onClick = {
                        val summary = "*Reporte \${activeStore.name}* (\${activeStore.code})\\n" +
                            "Periodo: \$label\\n" +
                            "Ingresos (\${filteredSales.size}): +\${String.format(Locale("es", "PE"), "S/ %.2f", totalIncome)}\\n" +
                            "Egresos (\${filteredExpenses.size}): -\${String.format(Locale("es", "PE"), "S/ %.2f", totalExpenses)}\\n" +
                            "Balance neto: *\${String.format(Locale("es", "PE"), "S/ %.2f", netBalance)}*"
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

        // KPIs separados: Ingresos | Egresos | Balance neto
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Ingresos (\${filteredSales.size})", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", totalIncome), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                }
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2)),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Egresos (\${filteredExpenses.size})", style = MaterialTheme.typography.labelSmall, color = Color(0xFF991B1B))
                    Text(String.format(Locale("es", "PE"), "-S/ %.2f", totalExpenses), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.error)
                }
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Balance neto", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", netBalance), fontWeight = FontWeight.Bold)
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            FilterChip(
                selected = movementFilter == 0,
                onClick = { movementFilter = 0 },
                label = { Text("Todos", style = MaterialTheme.typography.labelSmall) },
                modifier = Modifier.weight(1f)
            )
            FilterChip(
                selected = movementFilter == 1,
                onClick = { movementFilter = 1 },
                label = { Text("Ingresos", style = MaterialTheme.typography.labelSmall) },
                modifier = Modifier.weight(1f)
            )
            FilterChip(
                selected = movementFilter == 2,
                onClick = { movementFilter = 2 },
                label = { Text("Egresos", style = MaterialTheme.typography.labelSmall) },
                modifier = Modifier.weight(1f)
            )
        }

        TabRow(selectedTabIndex = subTab) {
            val movTitle = when (movementFilter) {
                1 -> "Ingresos (\${filteredSales.size})"
                2 -> "Egresos (\${filteredExpenses.size})"
                else -> "Mov. (\${filteredSales.size + filteredExpenses.size})"
            }
            Tab(selected = subTab == 0, onClick = { subTab = 0 }, text = { Text(movTitle) })
            Tab(selected = subTab == 1, onClick = { subTab = 1 }, text = { Text("Por \${staffShortLabel.lowercase()}") })
            Tab(selected = subTab == 2, onClick = { subTab = 2 }, text = { Text("Turnos (\${filteredShifts.size})") })
        }

        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (subTab) {
                0 -> items(
                    items = movementRows,
                    key = { row ->
                        when (row) {
                            is HistoryMovementRow.SaleItem -> "hs_" + row.sale.id.ifBlank { "\${row.ts}_\${row.sale.itemName}" }
                            is HistoryMovementRow.ExpenseItem -> "he_" + row.expense.id.ifBlank { "\${row.ts}_\${row.expense.description}" }
                        }
                    }
                ) { row ->
                    when (row) {
                        is HistoryMovementRow.SaleItem -> {
                            val sale = row.sale
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(sale.itemName, fontWeight = FontWeight.Medium)
                                    Text(
                                        "Ingreso · \${sale.employeeName} · \${sale.createdAt?.toDate()?.let { dateTimeFmt.format(it) }.orEmpty()}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = String.format(Locale("es", "PE"), "+S/ %.2f", sale.amount),
                                        fontWeight = FontWeight.SemiBold,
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
                            HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                        }
                        is HistoryMovementRow.ExpenseItem -> {
                            val exp = row.expense
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(exp.description, fontWeight = FontWeight.Medium, color = Color(0xFF7F1D1D))
                                    Text(
                                        "Egreso · \${exp.category} (\${exp.paymentSource}) · \${exp.employeeName} · \${exp.createdAt?.toDate()?.let { dateTimeFmt.format(it) }.orEmpty()}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Color(0xFF991B1B)
                                    )
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = String.format(Locale("es", "PE"), "-S/ %.2f", exp.amount),
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                    if (isOwner) {
                                        IconButton(
                                            onClick = { scope.launch { repository.deleteExpense(activeStore.id, exp) } },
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
                            HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                        }
                    }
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
                            }) { Text("Ver sus movimientos") }
                        }
                    }
                    HorizontalDivider()
                }
                else -> items(filteredShifts, key = { it.id }) { sh ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sh.employeeName, fontWeight = FontWeight.Medium)
                            Text(
                                text = "\${sh.saleCount} vts / \${sh.expenseCount} egr · " + when {
                                    sh.closedAt == null -> "Abierto"
                                    sh.sentWhatsapp -> "Enviado WhatsApp"
                                    else -> "Cerrado sin WhatsApp"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (sh.closedAt != null && !sh.sentWhatsapp) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(String.format(Locale("es", "PE"), "+S/ %.2f", sh.totalSales), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                            if (sh.totalExpenses > 0) {
                                Text(String.format(Locale("es", "PE"), "-S/ %.2f", sh.totalExpenses), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
            }
        }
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
                            exportFeedback = "Ingreso actualizado: \$cleanName"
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
                    "Se eliminará \${target.itemName} (+S/ \${String.format(Locale("es", "PE"), "%.2f", target.amount)}). Solo el dueño puede eliminar ingresos registrados por error."
                )
            },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = {
                        scope.launch {
                            repository.deleteSale(activeStore.id, target, isOwner = isOwner).onSuccess {
                                saleToDelete = null
                                exportFeedback = "Ingreso eliminado por el dueño."
                            }.onFailure { err ->
                                saleToDelete = null
                                exportFeedback = err.message ?: "No se pudo eliminar el ingreso."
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
