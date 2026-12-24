package pe.vozcaja.pos.data.model

import com.google.firebase.Timestamp

object LicenseStatus {
    const val ACTIVE = "active"
    const val SUSPENDED = "suspended"
    const val EXPIRED = "expired"
}

object LicensePlan {
    const val FREE_TRIAL = "free_trial"
    const val FREE = "free"
}

object AppRoles {
    const val SUPER_ADMIN_EMAIL = "juliocporrasp1985@gmail.com"

    fun isSuperAdminEmail(email: String?): Boolean =
        email?.trim()?.equals(SUPER_ADMIN_EMAIL, ignoreCase = true) == true
}

enum class ExpenseCategory(val label: String) {
    MERCADERIA("Mercadería"),
    PERSONAL("Personal"),
    SERVICIOS("Servicios"),
    OTROS("Otros");

    companion object {
        fun fromLabel(raw: String?): ExpenseCategory =
            entries.firstOrNull { it.label.equals(raw?.trim(), ignoreCase = true) } ?: OTROS
    }
}

enum class ExpensePaymentSource(val value: String, val label: String) {
    CAJA("caja", "Caja"),
    EXTERNO("externo", "Externo");

    companion object {
        fun fromValue(raw: String?): ExpensePaymentSource =
            entries.firstOrNull { it.value.equals(raw?.trim(), ignoreCase = true) } ?: CAJA
    }
}

data class Store(
    val id: String = "",
    val code: String = "",
    val name: String = "",
    val category: String = "Alimentos y bebidas",
    val subCategory: String = "Bodega / Minimarket",
    val rubricId: String = "food_retail",
    val accentColor: String = "#0E7C5B",
    val ownerUid: String = "",
    val ownerEmail: String = "",
    val whatsapp: String = "",
    val pinHash: String = "",
    val licenseStatus: String = LicenseStatus.ACTIVE,
    val licensePlan: String = LicensePlan.FREE_TRIAL,
    val isAdminBlocked: Boolean = false,
    val createdAt: Timestamp? = null,
    val updatedAt: Timestamp? = null
) {
    val canOperate: Boolean
        get() = licenseStatus == LicenseStatus.ACTIVE && !isAdminBlocked
}

data class Employee(
    val id: String = "",
    val name: String = "",
    val role: String = "Cajero",
    val pinHash: String = "",
    val active: Boolean = true,
    val staffUid: String = "",
    val staffEmail: String = "",
    val createdAt: Timestamp? = null,
    val updatedAt: Timestamp? = null
)

data class Shift(
    val id: String = "",
    val employeeId: String = "",
    val employeeName: String = "",
    val openedAt: Timestamp? = null,
    val closedAt: Timestamp? = null,
    val totalSales: Double = 0.0,
    val saleCount: Int = 0,
    val totalExpenses: Double = 0.0,
    val expenseCount: Int = 0,
    val sentWhatsapp: Boolean = false,
    val closedWithoutWhatsapp: Boolean = false,
    val pendingSync: Boolean = false
)

data class Sale(
    val id: String = "",
    val rawVoiceText: String = "",
    val itemName: String = "",
    val amount: Double = 0.0,
    val employeeId: String = "",
    val employeeName: String = "",
    val shiftId: String = "",
    val barcode: String? = null,
    val note: String? = null,
    val createdAt: Timestamp? = null,
    val pendingSync: Boolean = false
)

data class Expense(
    val id: String = "",
    val description: String = "",
    val amount: Double = 0.0,
    val category: String = ExpenseCategory.MERCADERIA.label,
    val paymentSource: String = ExpensePaymentSource.CAJA.value,
    val employeeId: String = "",
    val employeeName: String = "",
    val shiftId: String = "",
    val note: String? = null,
    val rawVoiceText: String? = null,
    val createdAt: Timestamp? = null,
    val pendingSync: Boolean = false
)

data class CatalogItem(
    val id: String = "",
    val name: String = "",
    val normalizedKey: String = "",
    val barcode: String = "",
    val referencePrice: Double = 0.0,
    val note: String? = null,
    val trackStock: Boolean = false,
    val stock: Int = 0,
    val lowStockThreshold: Int = 3,
    val photoBase64: String? = null,
    val salesCount: Int = 0,
    val totalRevenue: Double = 0.0,
    val updatedAt: Timestamp? = null,
    val pendingSync: Boolean = false
)

data class TrialConfig(
    val trialCap: Int = 100,
    val registeredTrialCount: Int = 0,
    val supportWhatsapp: String = "51987654321"
)
