package pe.vozcaja.pos.ui.auth

import android.app.Activity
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

    fun onGoogleAccountPicked(idToken: String, email: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorMessage = null, infoMessage = null) }
            repository.signInWithGoogleIdToken(idToken)
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            loading = false,
                            selectedGoogleEmail = email,
                            infoMessage = "Cuenta Google vinculada: $email"
                        )
                    }
                    refreshTrialConfig()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(loading = false, errorMessage = err.message) }
                }
        }
    }

    fun signInWithGoogleCloud(activity: Activity, onExistingStore: (Store) -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, errorMessage = null, infoMessage = null) }
            repository.signInWithGoogleBrowser(activity)
                .onSuccess { (email, existingStore) ->
                    if (existingStore != null) {
                        val superAdmin = repository.isCurrentUserSuperAdmin(existingStore.ownerEmail) ||
                            AppRoles.isSuperAdminEmail(existingStore.ownerEmail)
                        _uiState.update {
                            it.copy(
                                loading = false,
                                selectedGoogleEmail = email,
                                activeStore = existingStore,
                                activeShift = null,
                                isOwnerSession = true,
                                isSuperAdmin = superAdmin
                            )
                        }
                        watchLicense(existingStore.id)
                        onExistingStore(existingStore)
                    } else {
                        _uiState.update {
                            it.copy(
                                loading = false,
                                selectedGoogleEmail = email,
                                infoMessage = "Google conectado ($email). Completa los datos y pulsa Crear negocio."
                            )
                        }
                        refreshTrialConfig()
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(loading = false, errorMessage = err.message) }
                }
        }
    }

    fun onGooglePickerError(message: String) {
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
