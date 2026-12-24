package pe.vozcaja.pos.ui.navigation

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
