import type { AndroidFile } from '../../types/pos';

export const CORE_AND_DATA_FILES: AndroidFile[] = [
  {
    path: 'app/src/main/java/pe/vozcaja/pos/VozCajaApp.kt',
    name: 'VozCajaApp.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Application que habilita persistencia offline persistente de Firestore.',
    content: `package pe.vozcaja.pos

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.PersistentCacheSettings
import com.google.firebase.firestore.firestoreSettings
import pe.vozcaja.pos.data.repository.LocalDemoMemory

class VozCajaApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Carga inmediata de respaldo offline local (SharedPreferences) para no perder ventas ni productos
        LocalDemoMemory.init(this)

        FirebaseApp.initializeApp(this)

        // Persistencia offline para bodegas con señal intermitente (100 MB de caché local)
        val settings = firestoreSettings {
            setLocalCacheSettings(
                PersistentCacheSettings.newBuilder()
                    .setSizeBytes(100L * 1024L * 1024L)
                    .build()
            )
        }
        val db = if (BuildConfig.FIRESTORE_DATABASE_ID.isNotBlank()) {
            runCatching { FirebaseFirestore.getInstance(BuildConfig.FIRESTORE_DATABASE_ID) }
                .getOrElse { FirebaseFirestore.getInstance() }
        } else {
            FirebaseFirestore.getInstance()
        }
        runCatching { db.firestoreSettings = settings }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/MainActivity.kt',
    name: 'MainActivity.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Activity principal que monta Compose, temas Material 3 y AppNavHost.',
    content: `package pe.vozcaja.pos

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.Surface
import pe.vozcaja.pos.ui.navigation.AppNavHost
import pe.vozcaja.pos.ui.theme.VozCajaTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            VozCajaTheme {
                Surface {
                    AppNavHost()
                }
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/security/PinHasher.kt',
    name: 'PinHasher.kt',
    language: 'kotlin',
    category: 'security',
    summary: 'Hashing PBKDF2-SHA256 con sal aleatoria, lookup SHA-256 para colaboradores y verificación en tiempo constante. Nunca almacena PIN en texto plano.',
    content: `package pe.vozcaja.pos.core.security

import java.security.MessageDigest
import java.security.SecureRandom
import java.text.Normalizer
import java.util.Locale
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * Genera y verifica hashes PBKDF2WithHmacSHA256 con sal aleatoria de 16 bytes.
 * Formato persistido en Firestore:
 *   pbkdf2$<iteraciones>$<saltHex32chars>$<hashHex64chars>
 *
 * Nunca guardes ni loguees el PIN en texto plano.
 */
object PinHasher {
    private const val ALGORITHM = "PBKDF2WithHmacSHA256"
    private const val ITERATIONS = 100_000
    private const val KEY_LENGTH_BITS = 256
    private const val SALT_BYTES = 16
    private val PIN_REGEX = Regex("^\\\\d{4,6}$")

    fun isValidPinFormat(pin: String): Boolean = PIN_REGEX.matches(pin.trim())

    fun hashPin(pin: String): String {
        val clean = pin.trim()
        require(isValidPinFormat(clean)) { "El PIN debe contener entre 4 y 6 dígitos." }

        val salt = ByteArray(SALT_BYTES)
        SecureRandom().nextBytes(salt)
        val hash = derive(clean.toCharArray(), salt, ITERATIONS)
        return "pbkdf2\\$$ITERATIONS\\$\${salt.toHex()}\\$\${hash.toHex()}"
    }

    fun verifyPin(pin: String, storedHash: String): Boolean {
        val parts = storedHash.split("$")
        if (parts.size != 4 || parts[0] != "pbkdf2") return false
        val iterations = parts[1].toIntOrNull() ?: return false
        val salt = parts[2].hexToBytesOrNull() ?: return false
        val expected = parts[3].hexToBytesOrNull() ?: return false

        val computed = derive(pin.trim().toCharArray(), salt, iterations)
        // Comparación en tiempo constante contra timing attacks
        return MessageDigest.isEqual(computed, expected)
    }

    /**
     * Deriva una clave fuerte (>= 32 chars) para Firebase Auth (Correo + Contraseña)
     * a partir de un PIN de 4-6 dígitos sin guardar jamás el PIN en texto plano.
     */
    fun deriveAuthPassword(email: String, pin: String): String {
        val input = "vozcaja-auth-v1:\${email.trim().lowercase(Locale.US)}:\${pin.trim()}"
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.toHex()
    }

    /**
     * Normaliza el nombre del colaborador para búsquedas sin distinguir tildes ni mayúsculas.
     */
    fun normalizeStaffName(name: String): String {
        val nfd = Normalizer.normalize(name.trim(), Normalizer.Form.NFD)
        return nfd
            .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
            .replace(Regex("\\\\s+"), " ")
            .trim()
            .lowercase(Locale.US)
    }

    /**
     * Genera el ID SHA-256 (64 caracteres hex) del índice staffLookup/{lookupId}
     * sin exponer nombres ni códigos de tienda en la ruta pública.
     */
    fun staffLookupId(storeCode: String, employeeName: String): String {
        val key = "\${storeCode.trim().uppercase(Locale.US)}:\${normalizeStaffName(employeeName)}"
        val digest = MessageDigest.getInstance("SHA-256").digest(key.toByteArray(Charsets.UTF_8))
        return digest.toHex()
    }

    private fun derive(chars: CharArray, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(chars, salt, iterations, KEY_LENGTH_BITS)
        return try {
            SecretKeyFactory.getInstance(ALGORITHM).generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

    private fun String.hexToBytesOrNull(): ByteArray? {
        if (length % 2 != 0) return null
        return runCatching {
            ByteArray(length / 2) { i -> substring(i * 2, i * 2 + 2).toInt(16).toByte() }
        }.getOrNull()
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/voice/VoiceSaleParser.kt',
    name: 'VoiceSaleParser.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Parser en español que transforma "buzo, ochenta soles" en nombre de producto y monto en soles.',
    content: `package pe.vozcaja.pos.core.voice

import java.text.Normalizer
import java.util.Locale

data class ParsedSale(
    val rawText: String,
    val itemName: String,
    val amount: Double
)

object VoiceSaleParser {
    private val units = mapOf(
        "cero" to 0, "un" to 1, "uno" to 1, "una" to 1, "dos" to 2, "tres" to 3,
        "cuatro" to 4, "cinco" to 5, "seis" to 6, "siete" to 7, "ocho" to 8,
        "nueve" to 9, "diez" to 10, "once" to 11, "doce" to 12, "trece" to 13,
        "catorce" to 14, "quince" to 15, "dieciseis" to 16, "diecisiete" to 17,
        "dieciocho" to 18, "diecinueve" to 19, "veinte" to 20, "veintiuno" to 21,
        "veintidos" to 22, "veintitres" to 23, "veinticuatro" to 24, "veinticinco" to 25
    )

    private val tens = mapOf(
        "treinta" to 30, "cuarenta" to 40, "cincuenta" to 50,
        "sesenta" to 60, "setenta" to 70, "ochenta" to 80, "noventa" to 90
    )

    private val hundreds = mapOf(
        "cien" to 100, "ciento" to 100, "doscientos" to 200,
        "trescientos" to 300, "cuatrocientos" to 400, "quinientos" to 500
    )

    private val numericTailRegex = Regex("(?:s/\\\\.?\\\\s*)?(\\\\d+(?:[.,]\\\\d{1,2})?)\\\\s*(?:soles?|sol)?\\\\s*$", RegexOption.IGNORE_CASE)

    fun parse(rawInput: String): ParsedSale? {
        val cleaned = rawInput.trim().replace(Regex("\\\\s+"), " ")
        if (cleaned.isBlank()) return null

        // 1. Caso directo con número ("buzo 80", "gaseosa 12.50 soles")
        val numMatch = numericTailRegex.find(cleaned)
        if (numMatch != null) {
            val amount = numMatch.groupValues[1].replace(',', '.').toDoubleOrNull()
            if (amount != null && amount > 0) {
                val itemRaw = cleaned.substring(0, numMatch.range.first)
                    .trimEnd(',', ';', '-', ' ')
                    .ifBlank { "Venta rápida" }
                return ParsedSale(cleaned, itemRaw.capitalizeEs(), amount)
            }
        }

        // 2. Caso dictado por voz con coma ("buzo, ochenta soles")
        val parts = cleaned.split(",")
        if (parts.size >= 2) {
            val itemPart = parts.dropLast(1).joinToString(",").trim()
            val amountTokens = parts.last()
                .replace(Regex("soles?|sol", RegexOption.IGNORE_CASE), " ")
                .trim()
                .split(Regex("\\\\s+"))
            val amount = parseWordsWithCents(amountTokens)
            if (amount != null && amount > 0) {
                return ParsedSale(cleaned, itemPart.ifBlank { "Venta rápida" }.capitalizeEs(), amount)
            }
        }

        // 3. Caso sin coma ("dos polos sesenta soles")
        val stripped = cleaned.replace(Regex("\\\\b(soles?|sol)\\\\b", RegexOption.IGNORE_CASE), "").trim()
        val words = stripped.split(Regex("\\\\s+"))
        var startIdx = words.size
        for (i in words.indices.reversed()) {
            val token = words[i].normalizeToken()
            if (token in units || token in tens || token in hundreds || token == "y" || token == "con" || token == "mil") {
                startIdx = i
            } else {
                break
            }
        }
        if (startIdx < words.size) {
            val amount = parseWordsWithCents(words.subList(startIdx, words.size))
            if (amount != null && amount > 0) {
                val itemPart = words.subList(0, startIdx).joinToString(" ").trimEnd(',', ' ').ifBlank { "Venta rápida" }
                return ParsedSale(cleaned, itemPart.capitalizeEs(), amount)
            }
        }
        return null
    }

    private fun parseWordsWithCents(tokens: List<String>): Double? {
        val norm = tokens.map { it.normalizeToken() }
        val conIdx = norm.indexOf("con")
        if (conIdx != -1) {
            val major = parseIntegerTokens(norm.subList(0, conIdx)) ?: return null
            val minor = parseIntegerTokens(norm.subList(conIdx + 1, norm.size)) ?: 0
            return major + minor / 100.0
        }
        if (norm.size == 2 && norm[0] in units && norm[1] in tens) {
            return units[norm[0]]!! + tens[norm[1]]!! / 100.0
        }
        return parseIntegerTokens(norm)?.toDouble()
    }

    private fun parseIntegerTokens(tokens: List<String>): Int? {
        var total = 0
        var current = 0
        var matched = false
        for (t in tokens) {
            when {
                t == "y" -> continue
                t in hundreds -> { current += hundreds[t]!!; matched = true }
                t in tens -> { current += tens[t]!!; matched = true }
                t in units -> { current += units[t]!!; matched = true }
                t == "mil" -> { total += (if (current == 0) 1 else current) * 1000; current = 0; matched = true }
                else -> break
            }
        }
        return if (matched) total + current else null
    }

    private fun String.normalizeToken(): String {
        val nfd = Normalizer.normalize(this, Normalizer.Form.NFD)
        return nfd.replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "").lowercase(Locale("es", "PE"))
    }

    private fun String.capitalizeEs(): String =
        replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale("es", "PE")) else it.toString() }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/whatsapp/WhatsappShareHelper.kt',
    name: 'WhatsappShareHelper.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Envía el cierre de turno por WhatsApp usando wa.me o Intent.ACTION_SEND como respaldo.',
    content: `package pe.vozcaja.pos.core.whatsapp

import android.content.Context
import android.content.Intent
import android.net.Uri
import java.net.URLEncoder
import java.util.Locale

object WhatsappShareHelper {

    fun buildShiftSummaryText(
        storeName: String,
        storeCode: String,
        employeeName: String,
        openedTime: String,
        closedTime: String,
        saleCount: Int,
        totalSales: Double
    ): String {
        val formattedTotal = String.format(Locale("es", "PE"), "S/ %.2f", totalSales)
        return buildString {
            appendLine("*Cierre de turno — \$storeName* (\$storeCode)")
            appendLine()
            appendLine("Colaborador: \$employeeName")
            appendLine("Horario: \$openedTime - \$closedTime")
            appendLine("Ventas registradas: \$saleCount")
            appendLine("Total acumulado: *\$formattedTotal*")
            appendLine()
            append("Enviado desde VozCaja POS")
        }
    }

    fun openWhatsappChat(context: Context, phone: String, message: String) {
        val cleanPhone = sanitizePhone(phone)
        val encoded = URLEncoder.encode(message, Charsets.UTF_8.name())
        val waUri = Uri.parse("https://wa.me/\$cleanPhone?text=\$encoded")
        val viewIntent = Intent(Intent.ACTION_VIEW, waUri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching {
            context.startActivity(viewIntent)
        }.onFailure {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, message)
            }
            context.startActivity(Intent.createChooser(sendIntent, "Enviar resumen por WhatsApp"))
        }
    }

    private fun sanitizePhone(phone: String): String {
        val digits = phone.filter { it.isDigit() }
        return if (digits.length == 9 && digits.startsWith("9")) "51\$digits" else digits
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/rubric/BusinessRubric.kt',
    name: 'BusinessRubric.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Perfiles dinámicos de rubro (8 categorías, sub-rubros, etiquetas adaptativas, ejemplos de voz y paleta de colores).',
    content: `package pe.vozcaja.pos.core.rubric

data class RubricColorOption(
    val id: String,
    val label: String,
    val accentHex: String,
    val softHex: String
)

data class BusinessRubric(
    val id: String,
    val category: String,
    val subCategories: List<String>,
    val accentHex: String,
    val softHex: String,
    val labelCatalog: String,
    val labelCatalogSingular: String,
    val labelStaff: String,
    val labelNote: String,
    val voiceExamples: List<String>,
    val defaultTrackStock: Boolean
)

object RubricCatalog {
    val colorPalette = listOf(
        RubricColorOption("emerald", "Esmeralda", "#0E7C5B", "#ECF7F3"),
        RubricColorOption("indigo", "Azul boutique", "#1D4E89", "#EEF4FB"),
        RubricColorOption("terracotta", "Terracota", "#C2410C", "#FFF1EB"),
        RubricColorOption("teal", "Turquesa", "#0F766E", "#ECFDFB"),
        RubricColorOption("plum", "Borgoña", "#7E2257", "#FBF0F6"),
        RubricColorOption("amber", "Ámbar", "#B45309", "#FEF6EB"),
        RubricColorOption("blue", "Azul digital", "#2563EB", "#EFF5FF"),
        RubricColorOption("slate", "Pizarra", "#475569", "#F1F5F9")
    )

    val all = listOf(
        BusinessRubric(
            id = "food_retail",
            category = "Alimentos y bebidas",
            subCategories = listOf("Bodega / Minimarket", "Frutería / Verdulería", "Panadería", "Carnicería / Avícola", "Licorería"),
            accentHex = "#0E7C5B",
            softHex = "#ECF7F3",
            labelCatalog = "Productos",
            labelCatalogSingular = "Producto",
            labelStaff = "Cajero",
            labelNote = "Presentación / Marca",
            voiceExamples = listOf("gaseosa tres litros, doce cincuenta", "arroz cinco kilos, veintidós soles", "pan y leche, nueve soles"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "fashion",
            category = "Moda y calzado",
            subCategories = listOf("Tienda de ropa", "Ropa deportiva", "Calzado / Zapatillas", "Accesorios / Bisutería", "Ropa interior"),
            accentHex = "#1D4E89",
            softHex = "#EEF4FB",
            labelCatalog = "Prendas",
            labelCatalogSingular = "Prenda",
            labelStaff = "Vendedor",
            labelNote = "Talla / Color",
            voiceExamples = listOf("buzo negro, ochenta soles", "dos polos, sesenta soles", "zapatilla urbana, ciento cuarenta"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "restaurant",
            category = "Comida y bebidas listas",
            subCategories = listOf("Restaurante / Menú", "Juguería / Sanguchería", "Pollería / Chifa", "Postres / Cafetería"),
            accentHex = "#C2410C",
            softHex = "#FFF1EB",
            labelCatalog = "Carta",
            labelCatalogSingular = "Plato",
            labelStaff = "Mozo",
            labelNote = "Mesa / Para llevar",
            voiceExamples = listOf("dos menús, veinticuatro soles", "jugo especial, doce soles", "pollo entero, sesenta y cinco"),
            defaultTrackStock = false
        ),
        BusinessRubric(
            id = "health_vet",
            category = "Salud y veterinaria",
            subCategories = listOf("Veterinaria", "Botica / Farmacia", "Consultorio / Tópico", "Óptica"),
            accentHex = "#0F766E",
            softHex = "#ECFDFB",
            labelCatalog = "Servicios",
            labelCatalogSingular = "Atención",
            labelStaff = "Veterinario / Dr.",
            labelNote = "Mascota / Paciente",
            voiceExamples = listOf("vacuna, cincuenta soles", "baño y corte, cuarenta soles", "paracetamol caja, ocho soles"),
            defaultTrackStock = false
        ),
        BusinessRubric(
            id = "beauty",
            category = "Peluquería y belleza",
            subCategories = listOf("Peluquería / Salón", "Barbería", "Uñas / Spa", "Cosméticos / Perfumería"),
            accentHex = "#7E2257",
            softHex = "#FBF0F6",
            labelCatalog = "Servicios",
            labelCatalogSingular = "Servicio",
            labelStaff = "Barbero / Estilista",
            labelNote = "Cliente / Detalle",
            voiceExamples = listOf("corte clásico, veinticinco soles", "tinte y cepillado, noventa soles", "manicure gel, treinta y cinco"),
            defaultTrackStock = false
        ),
        BusinessRubric(
            id = "home_hardware",
            category = "Hogar, librería y bazar",
            subCategories = listOf("Ferretería", "Librería / Bazar", "Artículos de limpieza", "Tienda de mascotas"),
            accentHex = "#B45309",
            softHex = "#FEF6EB",
            labelCatalog = "Artículos",
            labelCatalogSingular = "Artículo",
            labelStaff = "Despachador",
            labelNote = "Medida / Referencia",
            voiceExamples = listOf("kilo de clavos, nueve soles", "cuaderno triple raya, seis soles", "galón de pintura, cincuenta y cinco"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "tech",
            category = "Tecnología y reparación",
            subCategories = listOf("Celulares y accesorios", "Servicio técnico", "Cómputo / Electrónica"),
            accentHex = "#2563EB",
            softHex = "#EFF5FF",
            labelCatalog = "Equipos",
            labelCatalogSingular = "Equipo",
            labelStaff = "Técnico",
            labelNote = "Modelo / Serie",
            voiceExamples = listOf("cambio de pantalla, ciento veinte", "mica de vidrio, quince soles", "cargador rápido, cuarenta soles"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "services",
            category = "Servicios y otros",
            subCategories = listOf("Lavandería", "Imprenta / Fotocopias", "Otro negocio"),
            accentHex = "#475569",
            softHex = "#F1F5F9",
            labelCatalog = "Servicios",
            labelCatalogSingular = "Servicio",
            labelStaff = "Encargado",
            labelNote = "Ticket / Cliente",
            voiceExamples = listOf("lavado por kilo, diez soles", "cincuenta copias, cinco soles", "planchado docena, dieciocho soles"),
            defaultTrackStock = false
        )
    )

    fun byId(id: String?): BusinessRubric =
        all.firstOrNull { it.id == id } ?: all.first()

    fun resolveForStore(rubricId: String?, category: String?): BusinessRubric {
        if (!rubricId.isNullOrBlank()) return byId(rubricId)
        val c = category?.lowercase().orEmpty()
        return when {
            c.contains("ropa") || c.contains("moda") || c.contains("calzado") -> byId("fashion")
            c.contains("comida") || c.contains("restauran") -> byId("restaurant")
            c.contains("vet") || c.contains("botica") || c.contains("salud") -> byId("health_vet")
            c.contains("peluquer") || c.contains("barber") || c.contains("bellez") -> byId("beauty")
            c.contains("ferreter") || c.contains("librer") || c.contains("hogar") -> byId("home_hardware")
            c.contains("tecnolog") || c.contains("celular") -> byId("tech")
            c.contains("lavander") || c.contains("servicio") -> byId("services")
            else -> all.first()
        }
    }

    fun softHexForAccent(accentHex: String?, fallback: String): String =
        colorPalette.firstOrNull { it.accentHex.equals(accentHex, ignoreCase = true) }?.softHex ?: fallback
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/data/model/PosModels.kt',
    name: 'PosModels.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Modelos actualizados con rubro, sub-rubro, color, stock progresivo y estado de cierre WhatsApp.',
    content: `package pe.vozcaja.pos.data.model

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
    val sentWhatsapp: Boolean = false,
    val closedWithoutWhatsapp: Boolean = false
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
    val createdAt: Timestamp? = null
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
    val updatedAt: Timestamp? = null
)

data class TrialConfig(
    val trialCap: Int = 100,
    val registeredTrialCount: Int = 0,
    val supportWhatsapp: String = "51987654321"
)
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/export/ReportExportHelper.kt',
    name: 'ReportExportHelper.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Compresor de fotos offline (Base64 <=256px) y exportador real de reportes filtrados en Excel (CSV UTF-8 BOM) y PDF multipágina (PdfDocument).',
    content: `package pe.vozcaja.pos.core.export

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import pe.vozcaja.pos.data.model.Sale
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class CashierSummary(
    val employeeName: String,
    val saleCount: Int,
    val totalAmount: Double,
    val sharePct: Double
)

object ReportExportHelper {

    fun uriToCompressedBase64(
        context: Context,
        uri: Uri,
        maxSize: Int = 256,
        quality: Int = 65
    ): String? = runCatching {
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
        val maxSide = maxOf(decoded.width, decoded.height).coerceAtLeast(1)
        val scale = (maxSize.toFloat() / maxSide.toFloat()).coerceAtMost(1f)
        val targetW = (decoded.width * scale).toInt().coerceAtLeast(1)
        val targetH = (decoded.height * scale).toInt().coerceAtLeast(1)
        val scaled = Bitmap.createScaledBitmap(decoded, targetW, targetH, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }.getOrNull()

    fun decodeBase64Bitmap(base64: String?): Bitmap? {
        if (base64.isNullOrBlank()) return null
        return runCatching {
            val data = Base64.decode(base64, Base64.DEFAULT)
            BitmapFactory.decodeByteArray(data, 0, data.size)
        }.getOrNull()
    }

    fun buildCashierSummary(sales: List<Sale>): List<CashierSummary> {
        val total = sales.sumOf { it.amount }
        return sales.groupBy { it.employeeName.ifBlank { "Dueño" } }
            .map { (name, list) ->
                val sum = list.sumOf { it.amount }
                CashierSummary(
                    employeeName = name,
                    saleCount = list.size,
                    totalAmount = sum,
                    sharePct = if (total > 0.0) (sum / total) * 100.0 else 0.0
                )
            }
            .sortedByDescending { it.totalAmount }
    }

    private fun safeName(raw: String): String =
        raw.lowercase(Locale.US).replace(Regex("[^a-z0-9]+"), "-").trim('-').ifBlank { "reporte" }

    private fun saveToDownloadsAndShare(
        context: Context,
        fileName: String,
        mimeType: String,
        bytes: ByteArray,
        title: String
    ): String {
        var savedMsg = "Listo para compartir: \$fileName"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runCatching {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                }
                val uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    savedMsg = "Guardado en Descargas: \$fileName"
                }
            }
        }
        runCatching {
            val dir = File(context.cacheDir, "reports").apply { mkdirs() }
            val file = File(dir, fileName)
            file.writeBytes(bytes)
            val contentUri = FileProvider.getUriForFile(context, "\${context.packageName}.fileprovider", file)
            val share = Intent(Intent.ACTION_SEND).apply {
                type = mimeType
                putExtra(Intent.EXTRA_STREAM, contentUri)
                putExtra(Intent.EXTRA_SUBJECT, title)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(Intent.createChooser(share, title))
        }
        return savedMsg
    }

    fun exportSalesCsv(
        context: Context,
        storeName: String,
        storeCode: String,
        periodLabel: String,
        staffLabel: String,
        staffFilterLabel: String,
        sales: List<Sale>,
        summary: List<CashierSummary>
    ): String {
        val clean = { v: String -> "\\"\${v.replace("\\"", "\\"\\"")}\\"" }
        val fmtDate = SimpleDateFormat("dd/MM/yyyy", Locale("es", "PE"))
        val fmtTime = SimpleDateFormat("HH:mm", Locale("es", "PE"))
        val total = sales.sumOf { it.amount }
        val sb = StringBuilder()
        sb.append(clean("Reporte VozCaja POS")).append(",").append(clean(storeName)).append(",").append(clean(storeCode)).append("\\r\\n")
        sb.append(clean("Periodo")).append(",").append(clean(periodLabel)).append(",").append(clean("\$staffLabel: \$staffFilterLabel")).append("\\r\\n")
        sb.append(clean("Total (S/)")).append(",").append(String.format(Locale.US, "%.2f", total)).append(",").append(clean("Ventas: \${sales.size}")).append("\\r\\n\\r\\n")
        sb.append(clean("Resumen por \$staffLabel")).append(",").append(clean("Ventas")).append(",").append(clean("Total (S/)")).append(",").append(clean("Participacion (%)")).append("\\r\\n")
        summary.forEach { row ->
            sb.append(clean(row.employeeName)).append(",")
                .append(row.saleCount).append(",")
                .append(String.format(Locale.US, "%.2f", row.totalAmount)).append(",")
                .append(String.format(Locale.US, "%.1f", row.sharePct)).append("\\r\\n")
        }
        sb.append("\\r\\n")
        sb.append(clean("Fecha")).append(",").append(clean("Hora")).append(",")
            .append(clean("Producto / Servicio")).append(",").append(clean("Monto (S/)")).append(",")
            .append(clean(staffLabel)).append(",").append(clean("Nota")).append(",")
            .append(clean("Dictado")).append(",").append(clean("Codigo")).append("\\r\\n")
        sales.forEach { s ->
            val d = s.createdAt?.toDate() ?: Date()
            sb.append(clean(fmtDate.format(d))).append(",")
                .append(clean(fmtTime.format(d))).append(",")
                .append(clean(s.itemName)).append(",")
                .append(String.format(Locale.US, "%.2f", s.amount)).append(",")
                .append(clean(s.employeeName)).append(",")
                .append(clean(s.note.orEmpty())).append(",")
                .append(clean(s.rawVoiceText)).append(",")
                .append(clean(s.barcode.orEmpty())).append("\\r\\n")
        }
        // UTF-8 BOM para compatibilidad con Microsoft Excel
        val bomBytes = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
        val contentBytes = sb.toString().toByteArray(Charsets.UTF_8)
        val fileName = "ventas-\${safeName(storeCode)}-\${safeName(periodLabel)}.csv"
        return saveToDownloadsAndShare(context, fileName, "text/csv", bomBytes + contentBytes, "Exportar Excel (CSV)")
    }

    fun exportSalesPdf(
        context: Context,
        storeName: String,
        storeCode: String,
        periodLabel: String,
        staffLabel: String,
        staffFilterLabel: String,
        sales: List<Sale>,
        summary: List<CashierSummary>
    ): String {
        val doc = PdfDocument()
        val pageW = 595
        val pageH = 842
        val left = 36f
        val right = pageW - 36f
        val fmt = SimpleDateFormat("dd/MM/yy HH:mm", Locale("es", "PE"))
        val total = sales.sumOf { it.amount }
        val avg = if (sales.isNotEmpty()) total / sales.size else 0.0

        val titlePaint = Paint().apply { color = Color.BLACK; textSize = 15f; isFakeBoldText = true }
        val boldPaint = Paint().apply { color = Color.DKGRAY; textSize = 9.5f; isFakeBoldText = true }
        val bodyPaint = Paint().apply { color = Color.BLACK; textSize = 9f }
        val mutedPaint = Paint().apply { color = Color.GRAY; textSize = 8.5f }
        val linePaint = Paint().apply { color = Color.LTGRAY; strokeWidth = 0.8f }
        val boxPaint = Paint().apply { color = Color.rgb(243, 244, 246) }

        var pageNum = 1
        var page = doc.startPage(PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create())
        var canvas = page.canvas
        var y = 44f

        fun drawHeader(cont: Boolean) {
            canvas.drawText("Reporte de Ventas - \$storeName (\$storeCode)", left, y, titlePaint)
            y += 16f
            canvas.drawText("Periodo: \$periodLabel  |  \$staffLabel: \$staffFilterLabel" + if (cont) " (cont.)" else "", left, y, mutedPaint)
            y += 10f
            canvas.drawLine(left, y, right, y, linePaint)
            y += 18f
        }

        fun newPage() {
            canvas.drawText("VozCaja POS - Página \$pageNum", left, pageH - 20f, mutedPaint)
            doc.finishPage(page)
            pageNum++
            page = doc.startPage(PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create())
            canvas = page.canvas
            y = 44f
            drawHeader(true)
        }

        drawHeader(false)

        canvas.drawRect(left, y - 6f, right, y + 36f, boxPaint)
        canvas.drawText("TOTAL", left + 10f, y + 8f, mutedPaint)
        canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", total), left + 10f, y + 26f, titlePaint)
        canvas.drawText("VENTAS", left + 190f, y + 8f, mutedPaint)
        canvas.drawText("\${sales.size}", left + 190f, y + 26f, titlePaint)
        canvas.drawText("PROMEDIO", left + 340f, y + 8f, mutedPaint)
        canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", avg), left + 340f, y + 26f, titlePaint)
        y += 56f

        canvas.drawText("Resumen por \$staffLabel", left, y, boldPaint)
        y += 14f
        canvas.drawRect(left, y - 10f, right, y + 6f, boxPaint)
        canvas.drawText(staffLabel, left + 6f, y, boldPaint)
        canvas.drawText("Ventas", left + 250f, y, boldPaint)
        canvas.drawText("%", left + 340f, y, boldPaint)
        canvas.drawText("Total", right - 68f, y, boldPaint)
        y += 16f

        summary.forEach { row ->
            if (y > pageH - 60f) newPage()
            canvas.drawText(row.employeeName.take(32), left + 6f, y, bodyPaint)
            canvas.drawText("\${row.saleCount}", left + 255f, y, bodyPaint)
            canvas.drawText(String.format(Locale.US, "%.0f%%", row.sharePct), left + 340f, y, bodyPaint)
            canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", row.totalAmount), right - 68f, y, boldPaint)
            y += 6f
            canvas.drawLine(left, y, right, y, linePaint)
            y += 12f
        }

        y += 12f
        if (y > pageH - 90f) newPage()
        canvas.drawText("Detalle de ventas", left, y, boldPaint)
        y += 14f
        canvas.drawRect(left, y - 10f, right, y + 6f, boxPaint)
        canvas.drawText("Fecha", left + 6f, y, boldPaint)
        canvas.drawText("Producto / Servicio", left + 96f, y, boldPaint)
        canvas.drawText(staffLabel.take(14), left + 325f, y, boldPaint)
        canvas.drawText("Monto", right - 64f, y, boldPaint)
        y += 16f

        sales.forEach { s ->
            if (y > pageH - 50f) {
                newPage()
                canvas.drawRect(left, y - 10f, right, y + 6f, boxPaint)
                canvas.drawText("Fecha", left + 6f, y, boldPaint)
                canvas.drawText("Producto / Servicio", left + 96f, y, boldPaint)
                canvas.drawText(staffLabel.take(14), left + 325f, y, boldPaint)
                canvas.drawText("Monto", right - 64f, y, boldPaint)
                y += 16f
            }
            val stamp = s.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            canvas.drawText(stamp, left + 6f, y, mutedPaint)
            canvas.drawText((s.itemName + if (!s.note.isNullOrBlank()) " (\${s.note})" else "").take(38), left + 96f, y, bodyPaint)
            canvas.drawText(s.employeeName.take(18), left + 325f, y, mutedPaint)
            canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", s.amount), right - 64f, y, boldPaint)
            y += 5f
            canvas.drawLine(left, y, right, y, linePaint)
            y += 11f
        }

        canvas.drawText("VozCaja POS - Página \$pageNum", left, pageH - 20f, mutedPaint)
        doc.finishPage(page)

        val out = ByteArrayOutputStream()
        doc.writeTo(out)
        doc.close()
        val fileName = "reporte-\${safeName(storeCode)}-\${safeName(periodLabel)}.pdf"
        return saveToDownloadsAndShare(context, fileName, "application/pdf", out.toByteArray(), "Exportar PDF")
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/data/repository/GoogleAccountPicker.kt',
    name: 'GoogleAccountPicker.kt',
    language: 'kotlin',
    category: 'security',
    summary: 'Selector nativo de cuenta Google del dispositivo usando Android Credential Manager.',
    content: `package pe.vozcaja.pos.data.repository

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import pe.vozcaja.pos.BuildConfig

data class GoogleAccountResult(
    val idToken: String,
    val email: String,
    val displayName: String?
)

class GoogleAccountPicker(private val context: Context) {
    private val credentialManager = CredentialManager.create(context)

    suspend fun pickAccount(): Result<GoogleAccountResult> {
        return try {
            val googleIdOption = GetGoogleIdOption.Builder()
                .setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                .setFilterByAuthorizedAccounts(false)
                .setAutoSelectEnabled(false)
                .build()

            val request = GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build()

            val response = credentialManager.getCredential(
                request = request,
                context = context
            )

            val credential = response.credential
            if (credential is CustomCredential &&
                credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
            ) {
                val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                Result.success(
                    GoogleAccountResult(
                        idToken = googleCred.idToken,
                        email = googleCred.id,
                        displayName = googleCred.displayName
                    )
                )
            } else {
                Result.failure(IllegalStateException("Credencial de Google no reconocida."))
            }
        } catch (cancel: GetCredentialCancellationException) {
            Result.failure(IllegalStateException("Selección de cuenta cancelada."))
        } catch (e: Exception) {
            Result.failure(
                IllegalStateException(
                    "Google Sign-In requiere SHA-1 y google-services.json real en Firebase. Usa Correo + PIN debajo para entrar al instante."
                )
            )
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/data/repository/FirestoreRepository.kt',
    name: 'FirestoreRepository.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Repositorio principal: transacción atómica trialCap=100, acceso Auth real para colaboradores vía staffLookup, CRUD de equipo y Panel Admin.',
    content: `package pe.vozcaja.pos.data.repository

import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.Timestamp
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import pe.vozcaja.pos.BuildConfig
import pe.vozcaja.pos.core.security.PinHasher
import pe.vozcaja.pos.data.model.AppRoles
import pe.vozcaja.pos.data.model.CatalogItem
import pe.vozcaja.pos.data.model.Employee
import pe.vozcaja.pos.data.model.LicensePlan
import pe.vozcaja.pos.data.model.LicenseStatus
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.model.TrialConfig
import java.text.Normalizer
import java.util.Locale
import kotlin.random.Random

class FirestoreRepository(
    private val db: FirebaseFirestore = if (BuildConfig.FIRESTORE_DATABASE_ID.isNotBlank()) {
        runCatching { FirebaseFirestore.getInstance(BuildConfig.FIRESTORE_DATABASE_ID) }
            .getOrElse { FirebaseFirestore.getInstance() }
    } else {
        FirebaseFirestore.getInstance()
    },
    private val auth: FirebaseAuth = FirebaseAuth.getInstance()
) {
    private val storesRef = db.collection("stores")
    private val storeCodesRef = db.collection("storeCodes")
    private val staffLookupRef = db.collection("staffLookup")
    private val trialConfigRef = db.collection("config").document("trial")
    private val adminsRef = db.collection("admins")

    private fun getOrCreateStaffProvisionAuth(): FirebaseAuth {
        val appName = "vozcaja_staff_provisioner"
        val baseApp = db.app
        val provisionApp = runCatching { FirebaseApp.getInstance(appName) }.getOrElse {
            FirebaseApp.initializeApp(baseApp.applicationContext, baseApp.options, appName)
        }
        return FirebaseAuth.getInstance(provisionApp)
    }

    private suspend fun provisionStaffCredential(
        storeCode: String,
        employeeName: String,
        plainPin: String
    ): Pair<String, String> {
        val cleanStore = storeCode.replace(Regex("[^A-Za-z0-9]"), "").lowercase(Locale.US).ifBlank { "tienda" }
        val cleanEmp = PinHasher.normalizeStaffName(employeeName)
            .replace(Regex("[^a-z0-9]+"), "_")
            .trim('_')
            .take(16)
            .ifBlank { "staff" }
        val staffEmail = "c_\${cleanStore}_\${cleanEmp}_\${System.currentTimeMillis()}_\${Random.nextInt(100, 999)}@staff.vozcaja.app"
        val staffPassword = PinHasher.deriveAuthPassword(staffEmail, plainPin)
        val provisionAuth = getOrCreateStaffProvisionAuth()
        return try {
            val res = provisionAuth.createUserWithEmailAndPassword(staffEmail, staffPassword).await()
            val uid = res.user?.uid ?: error("No se pudo crear credencial de colaborador en Firebase Auth.")
            Pair(uid, staffEmail)
        } finally {
            runCatching { provisionAuth.signOut() }
        }
    }

    fun isUsingPlaceholderFirebase(): Boolean {
        val projectId = runCatching { db.app.options.projectId }.getOrNull().orEmpty()
        return projectId.isBlank() || projectId == "vozcaja-pos-demo"
    }

    fun getLastOwnerEmail(): String = LocalDemoMemory.getLastOwnerEmail()

    fun signOut() {
        runCatching { auth.signOut() }
    }

    suspend fun isCurrentUserSuperAdmin(emailHint: String? = null): Boolean {
        val currentEmail = emailHint ?: auth.currentUser?.email
        if (AppRoles.isSuperAdminEmail(currentEmail)) return true
        val uid = auth.currentUser?.uid ?: return false
        if (isUsingPlaceholderFirebase()) return false
        return runCatching {
            val snap = adminsRef.document(uid).get().await()
            snap.exists() && snap.getString("role") == "superadmin"
        }.getOrDefault(false)
    }

    private suspend fun createOrSignInEmailAccount(email: String, authPass: String): FirebaseUser {
        return try {
            val created = auth.createUserWithEmailAndPassword(email, authPass).await()
            created.user ?: error("No se pudo crear la cuenta.")
        } catch (_: FirebaseAuthUserCollisionException) {
            val signedIn = try {
                auth.signInWithEmailAndPassword(email, authPass).await()
            } catch (_: Exception) {
                throw IllegalStateException(
                    "Este correo ya existe en Firebase con otro PIN o sin contraseña. Entra en 'Ya tengo cuenta' con tu PIN original o libera el correo en Nube Firebase."
                )
            }
            signedIn.user ?: error("No se pudo acceder con ese correo.")
        }
    }

    /**
     * Registro práctico por Correo + Rubro + PIN.
     * En modo demo usa persistencia local SharedPreferences (LocalDemoMemory) para sobrevivir reinicios.
     */
    suspend fun registerStoreWithEmailAndPin(
        emailRaw: String,
        name: String,
        whatsapp: String,
        plainPin: String,
        category: String = "Alimentos y bebidas",
        subCategory: String = "Bodega / Minimarket",
        rubricId: String = "food_retail",
        accentColor: String = "#0E7C5B"
    ): Result<Store> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        val cleanName = name.trim().take(80)
        val cleanWhatsapp = whatsapp.trim()
            .filter { it.isDigit() || it == '+' }
            .take(24)
            .ifBlank { "51900000000" }
        val cleanCategory = category.trim().take(80).ifBlank { "Alimentos y bebidas" }
        val cleanSubCategory = subCategory.trim().take(80).ifBlank { "Bodega / Minimarket" }
        val cleanRubricId = rubricId.trim().take(64).ifBlank { "food_retail" }
        val cleanAccentColor = accentColor.trim().take(16).ifBlank { "#0E7C5B" }

        require(email.contains("@") && email.contains(".")) { "Ingresa un correo válido." }
        require(cleanName.length >= 2) { "Ingresa el nombre de tu negocio (mínimo 2 letras)." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        LocalDemoMemory.saveLastOwnerEmail(email)

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.registerStore(
                email = email,
                name = cleanName,
                whatsapp = cleanWhatsapp,
                pin = plainPin,
                category = cleanCategory,
                subCategory = cleanSubCategory,
                rubricId = cleanRubricId,
                accentColor = cleanAccentColor
            )
        }

        val authPass = PinHasher.deriveAuthPassword(email, plainPin)
        val currentUser = auth.currentUser
        val authedUser = if (currentUser != null && currentUser.email.equals(email, ignoreCase = true)) {
            val validSession = runCatching { currentUser.reload().await() }.isSuccess
            if (validSession) {
                currentUser
            } else {
                auth.signOut()
                createOrSignInEmailAccount(email, authPass)
            }
        } else {
            if (currentUser != null) auth.signOut()
            createOrSignInEmailAccount(email, authPass)
        }
        val uid = authedUser.uid
        val verifiedEmail = (authedUser.email ?: email).trim().lowercase(Locale.US)

        // Si ya tenía una tienda creada bajo este UID, la devolvemos en lugar de duplicarla
        val existingSnap = storesRef.whereEqualTo("ownerUid", uid).limit(1).get().await()
        existingSnap.documents.firstOrNull()?.let { doc ->
            val existingStore = doc.toObject(Store::class.java)?.copy(id = doc.id)
            if (existingStore != null) return@runCatching existingStore
        }

        val pinHash = PinHasher.hashPin(plainPin)
        val storeCode = generateUniqueStoreCode(cleanName)
        val storeDocRef = storesRef.document()
        val codeDocRef = storeCodesRef.document(storeCode)
        val now = Timestamp.now()

        db.runTransaction { tx ->
            val trialSnap = tx.get(trialConfigRef)
            val trialCap = (trialSnap.getLong("trialCap") ?: 100L).toInt()
            val currentCount = (trialSnap.getLong("registeredTrialCount") ?: 0L).toInt()
            if (currentCount >= trialCap) {
                throw IllegalStateException("Se alcanzó el límite de \$trialCap tiendas de prueba.")
            }

            if (tx.get(codeDocRef).exists()) {
                throw IllegalStateException("Código de tienda en uso, reintenta.")
            }

            val payload = hashMapOf(
                "code" to storeCode,
                "name" to cleanName,
                "category" to cleanCategory,
                "subCategory" to cleanSubCategory,
                "rubricId" to cleanRubricId,
                "accentColor" to cleanAccentColor,
                "ownerUid" to uid,
                "ownerEmail" to verifiedEmail,
                "whatsapp" to cleanWhatsapp,
                "pinHash" to pinHash,
                "licenseStatus" to LicenseStatus.ACTIVE,
                "licensePlan" to LicensePlan.FREE_TRIAL,
                "isAdminBlocked" to false,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )

            tx.set(storeDocRef, payload)
            tx.set(codeDocRef, mapOf("storeId" to storeDocRef.id, "active" to true))
            if (trialSnap.exists()) {
                tx.update(
                    trialConfigRef,
                    mapOf("registeredTrialCount" to currentCount + 1, "updatedAt" to FieldValue.serverTimestamp())
                )
            }
        }.await()

        Store(
            id = storeDocRef.id,
            code = storeCode,
            name = cleanName,
            category = cleanCategory,
            subCategory = cleanSubCategory,
            rubricId = cleanRubricId,
            accentColor = cleanAccentColor,
            ownerUid = uid,
            ownerEmail = verifiedEmail,
            whatsapp = cleanWhatsapp,
            pinHash = pinHash,
            licenseStatus = LicenseStatus.ACTIVE,
            licensePlan = LicensePlan.FREE_TRIAL,
            isAdminBlocked = false,
            createdAt = now,
            updatedAt = now
        )
    }

    suspend fun loginOwnerWithEmailAndPin(emailRaw: String, plainPin: String): Result<Store> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        require(email.contains("@") && email.contains(".")) { "Ingresa un correo válido." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        LocalDemoMemory.saveLastOwnerEmail(email)

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.loginOwner(email, plainPin)
        }

        val authPass = PinHasher.deriveAuthPassword(email, plainPin)
        val currentUser = auth.currentUser
        if (currentUser != null && !currentUser.email.equals(email, ignoreCase = true)) {
            auth.signOut()
        }

        val authedUser = try {
            val signIn = auth.signInWithEmailAndPassword(email, authPass).await()
            signIn.user ?: error("No se pudo iniciar sesión.")
        } catch (err: FirebaseNetworkException) {
            val offlineSameUser = auth.currentUser
            if (offlineSameUser != null && offlineSameUser.email.equals(email, ignoreCase = true)) {
                offlineSameUser
            } else {
                throw IllegalStateException("Sin conexión a internet para validar tu correo por primera vez.", err)
            }
        } catch (_: FirebaseAuthInvalidUserException) {
            throw IllegalStateException(
                "No existe cuenta registrada con ese correo. Cambia a 'Registrar negocio' para crearla."
            )
        } catch (_: FirebaseAuthInvalidCredentialsException) {
            throw IllegalStateException(
                "Correo o PIN incorrecto. Si el correo existía de un ingreso anterior sin PIN, libéralo desde Nube Firebase."
            )
        } catch (err: Exception) {
            throw IllegalStateException(
                err.message ?: "No se pudo verificar correo y PIN."
            )
        }

        val query = storesRef.whereEqualTo("ownerUid", authedUser.uid).limit(1).get().await()
        val doc = query.documents.firstOrNull()
            ?: error("Tu correo está conectado pero aún no tiene negocio en la nube. Cambia a 'Registrar negocio' para crearlo.")
        val store = doc.toObject(Store::class.java)?.copy(id = doc.id)
            ?: error("Error al leer los datos de la tienda.")

        if (!PinHasher.verifyPin(plainPin, store.pinHash)) {
            throw SecurityException("PIN de negocio incorrecto.")
        }

        runCatching {
            authedUser.linkWithCredential(
                EmailAuthProvider.getCredential(authedUser.email ?: email, authPass)
            ).await()
        }
        store
    }

    /**
     * Valida al colaborador por codigoTienda + nombre + PIN (Firebase Auth + staffLookup + staff + PBKDF2) y abre su turno.
     */
    suspend fun loginEmployeeAndOpenShift(
        storeCodeRaw: String,
        employeeName: String,
        plainPin: String
    ): Result<Pair<Store, Shift>> = runCatching {
        val storeCode = storeCodeRaw.trim().uppercase(Locale.US)
        val cleanName = employeeName.trim()
        require(storeCode.isNotBlank()) { "Ingresa el código de tienda." }
        require(cleanName.length >= 2) { "Ingresa tu nombre de colaborador." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin)
        }

        val codeSnap = storeCodesRef.document(storeCode).get().await()
        if (!codeSnap.exists()) {
            error("Código de tienda no encontrado.")
        }

        val lookupId = PinHasher.staffLookupId(storeCode, cleanName)
        val lookupSnap = staffLookupRef.document(lookupId).get().await()
        if (!lookupSnap.exists()) {
            error("No se encontró acceso para '$cleanName' en la tienda $storeCode. Pide al dueño revisar tu nombre o actualizar tu PIN en Mi tienda.")
        }
        val lookupActive = lookupSnap.getBoolean("active") ?: true
        if (!lookupActive) {
            error("Tu acceso de colaborador fue deshabilitado por el dueño.")
        }

        val storeId = lookupSnap.getString("storeId") ?: error("Registro de tienda incompleto.")
        val employeeId = lookupSnap.getString("employeeId") ?: error("Registro de colaborador incompleto.")
        val staffEmail = lookupSnap.getString("staffEmail")?.trim().orEmpty()
        if (staffEmail.isBlank()) {
            error("Este colaborador necesita que el dueño actualice su PIN una vez en Mi tienda.")
        }

        val authPass = PinHasher.deriveAuthPassword(staffEmail, plainPin)
        val currentUser = auth.currentUser
        if (currentUser != null && !currentUser.email.equals(staffEmail, ignoreCase = true)) {
            auth.signOut()
        }

        try {
            auth.signInWithEmailAndPassword(staffEmail, authPass).await()
        } catch (err: FirebaseNetworkException) {
            val offlineSameUser = auth.currentUser
            if (offlineSameUser == null || !offlineSameUser.email.equals(staffEmail, ignoreCase = true)) {
                throw IllegalStateException("Sin conexión a internet para validar tu acceso por primera vez.", err)
            }
        } catch (_: FirebaseAuthInvalidCredentialsException) {
            throw SecurityException("PIN de colaborador incorrecto.")
        } catch (_: FirebaseAuthInvalidUserException) {
            error("Tu acceso fue revocado o eliminado. Solicita un nuevo alta al dueño.")
        }

        val storeSnap = storesRef.document(storeId).get().await()
        val store = storeSnap.toObject(Store::class.java)?.copy(id = storeSnap.id)
            ?: error("No se pudo cargar la tienda.")

        if (!store.canOperate) {
            return@runCatching Pair(store, Shift())
        }

        val empDoc = storesRef.document(storeId)
            .collection("employees")
            .document(employeeId)
            .get()
            .await()

        if (!empDoc.exists()) {
            error("Colaborador no encontrado o eliminado.")
        }

        val employee = empDoc.toObject(Employee::class.java)?.copy(id = empDoc.id)
            ?: error("Error al leer el colaborador.")

        if (!employee.active) {
            error("Tu acceso de colaborador fue deshabilitado por el dueño.")
        }

        if (!PinHasher.verifyPin(plainPin, employee.pinHash)) {
            throw SecurityException("PIN de colaborador incorrecto.")
        }

        val shiftRef = storesRef.document(storeId).collection("shifts").document()
        val now = Timestamp.now()
        val shift = Shift(
            id = shiftRef.id,
            employeeId = employee.id,
            employeeName = employee.name,
            openedAt = now,
            closedAt = null,
            totalSales = 0.0,
            saleCount = 0,
            sentWhatsapp = false
        )
        shiftRef.set(
            mapOf(
                "employeeId" to employee.id,
                "employeeName" to employee.name,
                "openedAt" to FieldValue.serverTimestamp(),
                "totalSales" to 0.0,
                "saleCount" to 0,
                "sentWhatsapp" to false
            )
        ).await()
        Pair(store, shift)
    }

    fun observeStore(storeId: String): Flow<Store?> = callbackFlow {
        val reg = storesRef.document(storeId).addSnapshotListener { snap, _ ->
            val store = snap?.toObject(Store::class.java)?.copy(id = snap.id)
            trySend(store)
        }
        awaitClose { reg.remove() }
    }

    suspend fun recordVoiceSale(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        rawVoiceText: String,
        itemName: String,
        amount: Double,
        barcode: String? = null,
        note: String? = null
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.recordSale(
                storeId = storeId,
                shiftId = shiftId,
                employeeId = employeeId,
                employeeName = employeeName,
                rawVoiceText = rawVoiceText,
                itemName = itemName,
                amount = amount,
                barcode = barcode,
                note = note
            )
            return@runCatching
        }
        val saleRef = storesRef.document(storeId).collection("sales").document()
        val shiftRef = storesRef.document(storeId).collection("shifts").document(shiftId)
        val now = Timestamp.now()

        db.runBatch { batch ->
            batch.set(
                saleRef,
                mapOf(
                    "rawVoiceText" to rawVoiceText.take(240),
                    "itemName" to itemName.take(120),
                    "amount" to amount,
                    "employeeId" to employeeId.take(128),
                    "employeeName" to employeeName.take(80),
                    "shiftId" to shiftId.take(128),
                    "barcode" to barcode?.take(64),
                    "note" to note?.take(160),
                    "createdAt" to FieldValue.serverTimestamp()
                )
            )
            if (shiftId != "owner_shift") {
                batch.set(
                    shiftRef,
                    mapOf(
                        "totalSales" to FieldValue.increment(amount),
                        "saleCount" to FieldValue.increment(1)
                    ),
                    com.google.firebase.firestore.SetOptions.merge()
                )
            }
        }.await()
    }

    suspend fun closeShift(
        storeId: String,
        shiftId: String,
        sentWhatsapp: Boolean,
        closedWithoutWhatsapp: Boolean = false
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.closeShift(storeId, shiftId, sentWhatsapp, closedWithoutWhatsapp)
            return@runCatching
        }
        if (shiftId == "owner_shift") return@runCatching
        storesRef.document(storeId).collection("shifts").document(shiftId)
            .set(
                mapOf(
                    "closedAt" to FieldValue.serverTimestamp(),
                    "sentWhatsapp" to sentWhatsapp,
                    "closedWithoutWhatsapp" to closedWithoutWhatsapp
                ),
                com.google.firebase.firestore.SetOptions.merge()
            ).await()
    }

    suspend fun verifyOwnerPin(storeId: String, plainPin: String): Boolean {
        if (isUsingPlaceholderFirebase()) {
            val store = LocalDemoMemory.findStore(storeId) ?: return false
            return PinHasher.verifyPin(plainPin, store.pinHash)
        }
        return runCatching {
            val snap = storesRef.document(storeId).get().await()
            val hash = snap.getString("pinHash") ?: return false
            PinHasher.verifyPin(plainPin, hash)
        }.getOrDefault(false)
    }

    suspend fun updateStoreRubricAndColor(
        storeId: String,
        rubricId: String,
        category: String,
        subCategory: String,
        accentColor: String
    ): Result<Store?> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.updateStoreRubricAndColor(
                storeId, rubricId, category, subCategory, accentColor
            )
        }
        storesRef.document(storeId).update(
            mapOf(
                "rubricId" to rubricId,
                "category" to category,
                "subCategory" to subCategory,
                "accentColor" to accentColor,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
        storesRef.document(storeId).get().await().toObject(Store::class.java)?.copy(id = storeId)
    }

    fun observeStoreCatalog(storeId: String): Flow<List<CatalogItem>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.catalogFlow(storeId)
        }
        return callbackFlow {
            val reg = storesRef.document(storeId).collection("catalog")
                .addSnapshotListener { snap, _ ->
                    val list = snap?.documents?.mapNotNull { it.toObject(CatalogItem::class.java)?.copy(id = it.id) }.orEmpty()
                    trySend(list)
                }
            awaitClose { reg.remove() }
        }
    }

    fun observeStoreShifts(storeId: String): Flow<List<Shift>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.shiftsFlow(storeId)
        }
        return callbackFlow {
            val reg = storesRef.document(storeId).collection("shifts")
                .orderBy("openedAt", Query.Direction.DESCENDING)
                .limit(100)
                .addSnapshotListener { snap, _ ->
                    val list = snap?.documents?.mapNotNull { it.toObject(Shift::class.java)?.copy(id = it.id) }.orEmpty()
                    trySend(list)
                }
            awaitClose { reg.remove() }
        }
    }

    suspend fun saveCatalogProduct(
        storeId: String,
        name: String,
        barcode: String,
        referencePrice: Double,
        note: String?,
        trackStock: Boolean,
        stock: Int,
        itemId: String? = null,
        photoBase64: String? = null
    ): Result<Unit> = runCatching {
        val normalizedKey = Normalizer.normalize(name.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
            .trim()
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.saveProduct(
                storeId = storeId,
                name = name.trim(),
                normalizedKey = normalizedKey,
                barcode = barcode.trim(),
                referencePrice = referencePrice,
                note = note?.trim()?.ifBlank { null },
                trackStock = trackStock,
                stock = stock.coerceAtLeast(0),
                itemId = itemId,
                photoBase64 = photoBase64
            )
            return@runCatching
        }
        val safeId = normalizedKey.replace(Regex("[^a-z0-9]+"), "_").trim('_').ifBlank { "prod_\${System.currentTimeMillis()}" }
        val docId = itemId?.takeIf { it.isNotBlank() && it.matches(Regex("^[a-zA-Z0-9_\\\\-]+$")) } ?: safeId
        val payload = mutableMapOf<String, Any?>(
            "name" to name.trim(),
            "normalizedKey" to normalizedKey,
            "barcode" to barcode.trim(),
            "referencePrice" to referencePrice,
            "note" to note?.trim()?.ifBlank { null },
            "trackStock" to trackStock,
            "stock" to if (trackStock) stock.coerceAtLeast(0) else 0,
            "lowStockThreshold" to 3,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (photoBase64 != null) {
            payload["photoBase64"] = photoBase64.ifBlank { null }
        }
        storesRef.document(storeId).collection("catalog").document(docId)
            .set(payload, com.google.firebase.firestore.SetOptions.merge()).await()
    }

    suspend fun deleteCatalogProduct(storeId: String, itemId: String): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.deleteProduct(storeId, itemId)
            return@runCatching
        }
        storesRef.document(storeId).collection("catalog").document(itemId).delete().await()
    }

    suspend fun setProductStock(storeId: String, itemId: String, newStock: Int): Result<Unit> = runCatching {
        val safeStock = newStock.coerceIn(0, 999999)
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.setStock(storeId, itemId, safeStock)
            return@runCatching
        }
        storesRef.document(storeId).collection("catalog").document(itemId)
            .update(
                mapOf(
                    "trackStock" to true,
                    "stock" to safeStock,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
    }

    suspend fun adjustProductStock(storeId: String, itemId: String, delta: Int): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.adjustStock(storeId, itemId, delta)
            return@runCatching
        }
        val docRef = storesRef.document(storeId).collection("catalog").document(itemId)
        db.runTransaction { tx ->
            val current = (tx.get(docRef).getLong("stock") ?: 0L).toInt()
            val next = (current + delta).coerceIn(0, 999999)
            tx.update(
                docRef,
                mapOf(
                    "trackStock" to true,
                    "stock" to next,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
        }.await()
    }

    fun buildBackupJson(storeId: String): String = LocalDemoMemory.exportBackupJson(storeId)
    fun restoreBackupJson(rawJson: String): Result<Unit> = runCatching { LocalDemoMemory.restoreBackupJson(rawJson) }
    fun buildCsvSales(storeId: String): String = LocalDemoMemory.exportCsvSales(storeId)

    fun observeShiftSales(storeId: String, shiftId: String): Flow<List<Sale>> =
        if (isUsingPlaceholderFirebase()) {
            callbackFlow {
                LocalDemoMemory.salesFlow(storeId).collect { list ->
                    trySend(list.filter { it.shiftId == shiftId })
                }
                awaitClose { }
            }
        } else {
            callbackFlow {
                val reg = storesRef.document(storeId).collection("sales")
                    .whereEqualTo("shiftId", shiftId)
                    .orderBy("createdAt", Query.Direction.DESCENDING)
                    .limit(100)
                    .addSnapshotListener { snap, _ ->
                        val list = snap?.documents?.mapNotNull { it.toObject(Sale::class.java)?.copy(id = it.id) }.orEmpty()
                        trySend(list)
                    }
                awaitClose { reg.remove() }
            }
        }

    fun observeStoreSales(storeId: String): Flow<List<Sale>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.salesFlow(storeId)
        }
        return callbackFlow {
            val reg = storesRef.document(storeId).collection("sales")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(200)
                .addSnapshotListener { snap, _ ->
                    val list = snap?.documents?.mapNotNull { it.toObject(Sale::class.java)?.copy(id = it.id) }.orEmpty()
                    trySend(list)
                }
            awaitClose { reg.remove() }
        }
    }

    // ------------------------------------------------------------------
    // Fase 2: Asignar código de barras/QR a ítems frecuentes
    // ------------------------------------------------------------------
    suspend fun assignBarcodeToItem(
        storeId: String,
        itemName: String,
        barcode: String,
        referencePrice: Double,
        saleIds: List<String>
    ): Result<Unit> = runCatching {
        val normalizedKey = Normalizer.normalize(itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
        val catalogRef = storesRef.document(storeId).collection("catalog").document(normalizedKey.replace(" ", "_"))
        val now = Timestamp.now()

        db.runBatch { batch ->
            batch.set(
                catalogRef,
                mapOf(
                    "name" to itemName.trim(),
                    "normalizedKey" to normalizedKey,
                    "barcode" to barcode.trim(),
                    "referencePrice" to referencePrice,
                    "updatedAt" to now
                )
            )
            saleIds.forEach { saleId ->
                val saleRef = storesRef.document(storeId).collection("sales").document(saleId)
                batch.update(saleRef, mapOf("barcode" to barcode.trim(), "itemName" to itemName.trim()))
            }
        }.await()
    }

    // ------------------------------------------------------------------
    // Colaboradores (pestaña Mi tienda: crear, editar, cambiar PIN, revocar, eliminar SIN borrar ventas)
    // ------------------------------------------------------------------
    fun observeEmployees(storeId: String): Flow<List<Employee>> = callbackFlow {
        if (isUsingPlaceholderFirebase()) {
            trySend(LocalDemoMemory.getEmployees(storeId))
            awaitClose {}
            return@callbackFlow
        }
        val reg = storesRef.document(storeId).collection("employees")
            .addSnapshotListener { snap, _ ->
                val list = snap?.documents
                    ?.mapNotNull { it.toObject(Employee::class.java)?.copy(id = it.id) }
                    ?.sortedByDescending { it.createdAt?.seconds ?: Long.MAX_VALUE }
                    .orEmpty()
                trySend(list)
            }
        awaitClose { reg.remove() }
    }

    suspend fun addEmployee(
        storeId: String,
        storeCode: String,
        name: String,
        role: String,
        plainPin: String
    ): Result<Employee> = runCatching {
        val cleanName = name.trim().take(80)
        val cleanRole = role.trim().take(40).ifBlank { "Cajero" }
        require(cleanName.length >= 2) { "Ingresa el nombre del colaborador." }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }
        val pinHash = PinHasher.hashPin(plainPin)
        val now = Timestamp.now()

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.addEmployee(storeId, cleanName, cleanRole, pinHash)
        }

        val existingDocs = storesRef.document(storeId).collection("employees").get().await()
        val normNew = PinHasher.normalizeStaffName(cleanName)
        if (existingDocs.documents.any {
                PinHasher.normalizeStaffName(it.getString("name").orEmpty()) == normNew
            }
        ) {
            error("Ya existe un colaborador llamado '$cleanName'. Edítalo si deseas cambiar su PIN o cargo.")
        }

        val (staffUid, staffEmail) = provisionStaffCredential(storeCode, cleanName, plainPin)
        val empRef = storesRef.document(storeId).collection("employees").document()
        val staffRef = storesRef.document(storeId).collection("staff").document(staffUid)
        val lookupId = PinHasher.staffLookupId(storeCode, cleanName)
        val lookupRef = staffLookupRef.document(lookupId)

        val emp = Employee(
            id = empRef.id,
            name = cleanName,
            role = cleanRole,
            pinHash = pinHash,
            active = true,
            staffUid = staffUid,
            staffEmail = staffEmail,
            createdAt = now,
            updatedAt = now
        )

        db.runBatch { batch ->
            batch.set(
                empRef,
                mapOf(
                    "name" to cleanName,
                    "role" to cleanRole,
                    "pinHash" to pinHash,
                    "active" to true,
                    "staffUid" to staffUid,
                    "staffEmail" to staffEmail,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                staffRef,
                mapOf(
                    "employeeId" to empRef.id,
                    "active" to true,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                lookupRef,
                mapOf(
                    "storeId" to storeId,
                    "employeeId" to empRef.id,
                    "staffEmail" to staffEmail,
                    "active" to true
                )
            )
        }.await()
        emp
    }

    suspend fun updateEmployee(
        storeId: String,
        storeCode: String,
        employee: Employee,
        newName: String,
        newRole: String,
        newPinOrNull: String?
    ): Result<Unit> = runCatching {
        val cleanName = newName.trim().take(80)
        val cleanRole = newRole.trim().take(40).ifBlank { "Cajero" }
        val cleanPin = newPinOrNull?.trim().orEmpty()
        require(cleanName.length >= 2) { "Ingresa el nombre del colaborador." }
        if (cleanPin.isNotEmpty()) {
            require(PinHasher.isValidPinFormat(cleanPin)) { "El nuevo PIN debe tener entre 4 y 6 dígitos." }
        }

        if (isUsingPlaceholderFirebase()) {
            val updatedPinHash = if (cleanPin.isNotEmpty()) PinHasher.hashPin(cleanPin) else null
            LocalDemoMemory.updateEmployee(storeId, employee.id, cleanName, cleanRole, updatedPinHash)
            return@runCatching
        }

        val normOld = PinHasher.normalizeStaffName(employee.name)
        val normNew = PinHasher.normalizeStaffName(cleanName)
        if (normOld != normNew) {
            val siblings = storesRef.document(storeId).collection("employees").get().await()
            if (siblings.documents.any {
                    it.id != employee.id &&
                        PinHasher.normalizeStaffName(it.getString("name").orEmpty()) == normNew
                }
            ) {
                error("Ya existe otro colaborador llamado '$cleanName'.")
            }
        }

        val needsProvision = cleanPin.isNotEmpty() || employee.staffUid.isBlank() || employee.staffEmail.isBlank()
        if (cleanPin.isEmpty() && (employee.staffUid.isBlank() || employee.staffEmail.isBlank())) {
            error("Ingresa un PIN (4 a 6 dígitos) para habilitar el acceso de este colaborador.")
        }

        val (targetUid, targetEmail) = if (needsProvision) {
            provisionStaffCredential(storeCode, cleanName, cleanPin)
        } else {
            Pair(employee.staffUid, employee.staffEmail)
        }

        val oldLookupId = PinHasher.staffLookupId(storeCode, employee.name)
        val newLookupId = PinHasher.staffLookupId(storeCode, cleanName)
        val oldLookupExists = if (oldLookupId != newLookupId) {
            staffLookupRef.document(oldLookupId).get().await().exists()
        } else false
        val newLookupSnap = staffLookupRef.document(newLookupId).get().await()
        val oldStaffExists = if (needsProvision && employee.staffUid.isNotBlank() && employee.staffUid != targetUid) {
            storesRef.document(storeId).collection("staff").document(employee.staffUid).get().await().exists()
        } else false

        val empUpdate = mutableMapOf<String, Any>(
            "name" to cleanName,
            "role" to cleanRole,
            "staffUid" to targetUid,
            "staffEmail" to targetEmail,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (cleanPin.isNotEmpty()) {
            empUpdate["pinHash"] = PinHasher.hashPin(cleanPin)
        }

        db.runBatch { batch ->
            batch.update(storesRef.document(storeId).collection("employees").document(employee.id), empUpdate)

            if (oldStaffExists) {
                batch.delete(storesRef.document(storeId).collection("staff").document(employee.staffUid))
            }
            if (needsProvision) {
                batch.set(
                    storesRef.document(storeId).collection("staff").document(targetUid),
                    mapOf(
                        "employeeId" to employee.id,
                        "active" to employee.active,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }

            if (oldLookupExists) {
                batch.delete(staffLookupRef.document(oldLookupId))
            }
            if (newLookupSnap.exists() && newLookupSnap.getString("employeeId") != employee.id) {
                batch.delete(staffLookupRef.document(newLookupId))
            }
            batch.set(
                staffLookupRef.document(newLookupId),
                mapOf(
                    "storeId" to storeId,
                    "employeeId" to employee.id,
                    "staffEmail" to targetEmail,
                    "active" to employee.active
                )
            )
        }.await()
    }

    suspend fun setEmployeeActive(
        storeId: String,
        storeCode: String,
        employee: Employee,
        active: Boolean
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.setEmployeeActive(storeId, employee.id, active)
            return@runCatching
        }

        val staffExists = if (employee.staffUid.isNotBlank()) {
            storesRef.document(storeId).collection("staff").document(employee.staffUid).get().await().exists()
        } else false
        val lookupId = PinHasher.staffLookupId(storeCode, employee.name)
        val lookupExists = staffLookupRef.document(lookupId).get().await().exists()

        db.runBatch { batch ->
            batch.update(
                storesRef.document(storeId).collection("employees").document(employee.id),
                mapOf(
                    "active" to active,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            if (staffExists) {
                batch.update(
                    storesRef.document(storeId).collection("staff").document(employee.staffUid),
                    mapOf(
                        "active" to active,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }
            if (lookupExists) {
                batch.update(staffLookupRef.document(lookupId), mapOf("active" to active))
            }
        }.await()
    }

    /**
     * Elimina el acceso y ficha del colaborador SIN borrar sus ventas ni turnos pasados.
     */
    suspend fun deleteEmployee(
        storeId: String,
        storeCode: String,
        employee: Employee
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.deleteEmployee(storeId, employee.id)
            return@runCatching
        }

        val staffExists = if (employee.staffUid.isNotBlank()) {
            storesRef.document(storeId).collection("staff").document(employee.staffUid).get().await().exists()
        } else false
        val lookupId = PinHasher.staffLookupId(storeCode, employee.name)
        val lookupExists = staffLookupRef.document(lookupId).get().await().exists()

        db.runBatch { batch ->
            batch.delete(storesRef.document(storeId).collection("employees").document(employee.id))
            if (staffExists) {
                batch.delete(storesRef.document(storeId).collection("staff").document(employee.staffUid))
            }
            if (lookupExists) {
                batch.delete(staffLookupRef.document(lookupId))
            }
        }.await()
    }

    // ------------------------------------------------------------------
    // Panel Super Admin (visible dentro de la app para SUPER_ADMIN_EMAIL / admins/{uid})
    // ------------------------------------------------------------------
    fun observeAllStores(filterPlan: String? = null): Flow<List<Store>> = callbackFlow {
        if (isUsingPlaceholderFirebase()) {
            trySend(LocalDemoMemory.listStores(filterPlan))
            awaitClose {}
            return@callbackFlow
        }
        var query: Query = storesRef.orderBy("createdAt", Query.Direction.DESCENDING).limit(200)
        if (!filterPlan.isNullOrBlank()) {
            query = storesRef.whereEqualTo("licensePlan", filterPlan)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(200)
        }
        var fallbackReg: com.google.firebase.firestore.ListenerRegistration? = null
        val reg = query.addSnapshotListener { snap, err ->
            if (err != null) {
                val uid = auth.currentUser?.uid
                if (uid != null && fallbackReg == null) {
                    fallbackReg = storesRef.whereEqualTo("ownerUid", uid)
                        .addSnapshotListener { ownSnap, _ ->
                            val ownStores = ownSnap?.documents
                                ?.mapNotNull { it.toObject(Store::class.java)?.copy(id = it.id) }
                                ?.filter { filterPlan.isNullOrBlank() || it.licensePlan == filterPlan }
                                .orEmpty()
                            trySend(ownStores)
                        }
                } else {
                    trySend(emptyList())
                }
                return@addSnapshotListener
            }
            val stores = snap?.documents?.mapNotNull { it.toObject(Store::class.java)?.copy(id = it.id) }.orEmpty()
            trySend(stores)
        }
        awaitClose {
            reg.remove()
            fallbackReg?.remove()
        }
    }

    suspend fun getTrialConfig(): TrialConfig {
        if (isUsingPlaceholderFirebase()) {
            return TrialConfig(trialCap = 100, registeredTrialCount = LocalDemoMemory.listStores("free_trial").size)
        }
        val snap = trialConfigRef.get().await()
        return TrialConfig(
            trialCap = (snap.getLong("trialCap") ?: 100L).toInt(),
            registeredTrialCount = (snap.getLong("registeredTrialCount") ?: 0L).toInt(),
            supportWhatsapp = snap.getString("supportWhatsapp") ?: "51987654321"
        )
    }

    suspend fun updateStoreLicense(
        storeId: String,
        licenseStatus: String,
        licensePlan: String,
        isAdminBlocked: Boolean
    ): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.updateStoreLicense(storeId, licenseStatus, licensePlan, isAdminBlocked)
            return@runCatching
        }
        storesRef.document(storeId).update(
            mapOf(
                "licenseStatus" to licenseStatus,
                "licensePlan" to licensePlan,
                "isAdminBlocked" to isAdminBlocked,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
    }

    suspend fun deleteStoreAndRevokeAccess(store: Store): Result<Unit> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            LocalDemoMemory.deleteStore(store.id)
            return@runCatching
        }
        val empSnap = storesRef.document(store.id).collection("employees").limit(200).get().await()
        val lookupDeletes = empSnap.documents.mapNotNull { doc ->
            val empName = doc.getString("name").orEmpty()
            if (empName.isNotBlank() && store.code.isNotBlank()) {
                val lid = PinHasher.staffLookupId(store.code, empName)
                if (staffLookupRef.document(lid).get().await().exists()) staffLookupRef.document(lid) else null
            } else null
        }
        for (sub in listOf("employees", "staff", "shifts", "sales", "catalog")) {
            val subSnap = storesRef.document(store.id).collection(sub).limit(200).get().await()
            if (!subSnap.isEmpty) {
                db.runBatch { b -> subSnap.documents.forEach { b.delete(it.reference) } }.await()
            }
        }
        val codeExists = store.code.isNotBlank() && storeCodesRef.document(store.code).get().await().exists()
        db.runBatch { batch ->
            lookupDeletes.forEach { batch.delete(it) }
            if (codeExists) batch.delete(storeCodesRef.document(store.code))
            batch.delete(storesRef.document(store.id))
        }.await()
    }

    suspend fun deleteAllStoresAndCodes(): Result<Int> = runCatching {
        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.clearAllStores()
        }
        val snap = storesRef.limit(200).get().await()
        var deleted = 0
        for (storeDoc in snap.documents) {
            val store = storeDoc.toObject(Store::class.java)
            val empSnap = storeDoc.reference.collection("employees").limit(200).get().await()
            val lookupDeletes = empSnap.documents.mapNotNull { doc ->
                val empName = doc.getString("name").orEmpty()
                val code = store?.code.orEmpty()
                if (empName.isNotBlank() && code.isNotBlank()) {
                    val lid = PinHasher.staffLookupId(code, empName)
                    if (staffLookupRef.document(lid).get().await().exists()) staffLookupRef.document(lid) else null
                } else null
            }
            for (sub in listOf("employees", "staff", "shifts", "sales", "catalog")) {
                val subSnap = storeDoc.reference.collection(sub).limit(200).get().await()
                if (!subSnap.isEmpty) {
                    db.runBatch { b ->
                        subSnap.documents.forEach { b.delete(it.reference) }
                    }.await()
                }
            }
            val codeExists = !store?.code.isNullOrBlank() && storeCodesRef.document(store!!.code).get().await().exists()
            db.runBatch { b ->
                lookupDeletes.forEach { b.delete(it) }
                if (codeExists) b.delete(storeCodesRef.document(store!!.code))
                b.delete(storeDoc.reference)
            }.await()
            deleted++
        }
        runCatching {
            trialConfigRef.set(
                mapOf(
                    "trialCap" to 100,
                    "registeredTrialCount" to 0,
                    "supportWhatsapp" to "51987654321",
                    "updatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            ).await()
        }
        deleted
    }

    private suspend fun generateUniqueStoreCode(storeName: String): String {
        val prefix = Normalizer.normalize(storeName, Normalizer.Form.NFD)
            .replace(Regex("[^A-Za-z]"), "")
            .uppercase(Locale.US)
            .take(3)
            .padEnd(3, 'X')
        val digits = "23456789"
        val letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"

        repeat(20) {
            val code = "\$prefix-" +
                (1..3).map { digits[Random.nextInt(digits.length)] }.joinToString("") +
                letters[Random.nextInt(letters.length)]
            if (!storeCodesRef.document(code).get().await().exists()) {
                return code
            }
        }
        return "\$prefix-\${(System.currentTimeMillis() % 9999).toString().padStart(4, '0')}"
    }
}

/**
 * Persistencia offline local en SharedPreferences (org.json, cero librerías extra)
 * para que ventas, turnos, productos, rubros y colaboradores sobrevivan aunque se cierre
 * la app o se reinicie el teléfono sin internet o con google-services.json placeholder.
 */
object LocalDemoMemory {
    private const val PREFS_NAME = "vozcaja_offline_db_v1"
    private const val KEY_JSON = "db_snapshot"
    private const val KEY_LAST_EMAIL = "last_owner_email"

    private var prefs: android.content.SharedPreferences? = null
    private val stores = mutableListOf<Store>()
    private val employees = mutableMapOf<String, MutableList<Employee>>()
    private val salesByStore = mutableMapOf<String, kotlinx.coroutines.flow.MutableStateFlow<List<Sale>>>()
    private val catalogByStore = mutableMapOf<String, kotlinx.coroutines.flow.MutableStateFlow<List<CatalogItem>>>()
    private val shiftsByStore = mutableMapOf<String, kotlinx.coroutines.flow.MutableStateFlow<List<Shift>>>()

    fun init(context: android.content.Context) {
        if (prefs != null) return
        prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, android.content.Context.MODE_PRIVATE)
        loadFromPrefs()
    }

    fun getLastOwnerEmail(): String = prefs?.getString(KEY_LAST_EMAIL, "").orEmpty()

    fun saveLastOwnerEmail(email: String) {
        prefs?.edit()?.putString(KEY_LAST_EMAIL, email.trim().lowercase(Locale.US))?.apply()
    }

    fun findStore(storeId: String): Store? = stores.firstOrNull { it.id == storeId }

    fun salesFlow(storeId: String): kotlinx.coroutines.flow.StateFlow<List<Sale>> =
        salesByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }

    fun catalogFlow(storeId: String): kotlinx.coroutines.flow.StateFlow<List<CatalogItem>> =
        catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }

    fun shiftsFlow(storeId: String): kotlinx.coroutines.flow.StateFlow<List<Shift>> =
        shiftsByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }

    fun recordSale(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        rawVoiceText: String,
        itemName: String,
        amount: Double,
        barcode: String? = null,
        note: String? = null
    ): Sale {
        val now = Timestamp.now()
        val sFlow = salesByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val sale = Sale(
            id = "sale_\${System.currentTimeMillis()}_\${Random.nextInt(100, 999)}",
            rawVoiceText = rawVoiceText,
            itemName = itemName,
            amount = amount,
            employeeId = employeeId,
            employeeName = employeeName,
            shiftId = shiftId,
            barcode = barcode,
            note = note,
            createdAt = now
        )
        sFlow.value = listOf(sale) + sFlow.value

        // Actualizar acumulado del turno
        val shFlow = shiftsByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val existingShift = shFlow.value.firstOrNull { it.id == shiftId }
        if (existingShift != null) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) it.copy(totalSales = it.totalSales + amount, saleCount = it.saleCount + 1) else it
            }
        } else {
            shFlow.value = listOf(
                Shift(
                    id = shiftId,
                    employeeId = employeeId,
                    employeeName = employeeName,
                    openedAt = now,
                    totalSales = amount,
                    saleCount = 1
                )
            ) + shFlow.value
        }

        // Descuento automático progresivo de stock si existe producto con control activo
        val norm = Normalizer.normalize(itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
            .trim()
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        cFlow.value = cFlow.value.map { item ->
            if (item.normalizedKey == norm) {
                item.copy(
                    stock = if (item.trackStock) (item.stock - 1).coerceAtLeast(0) else item.stock,
                    salesCount = item.salesCount + 1,
                    totalRevenue = item.totalRevenue + amount,
                    updatedAt = now
                )
            } else {
                item
            }
        }

        persistToPrefs()
        return sale
    }

    fun closeShift(storeId: String, shiftId: String, sentWhatsapp: Boolean, closedWithoutWhatsapp: Boolean) {
        val shFlow = shiftsByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val found = shFlow.value.any { it.id == shiftId }
        if (found) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) {
                    it.copy(closedAt = now, sentWhatsapp = sentWhatsapp, closedWithoutWhatsapp = closedWithoutWhatsapp)
                } else {
                    it
                }
            }
        }
        persistToPrefs()
    }

    fun saveProduct(
        storeId: String,
        name: String,
        normalizedKey: String,
        barcode: String,
        referencePrice: Double,
        note: String?,
        trackStock: Boolean,
        stock: Int,
        itemId: String? = null,
        photoBase64: String? = null
    ) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val existing = if (!itemId.isNullOrBlank()) {
            cFlow.value.firstOrNull { it.id == itemId }
        } else {
            cFlow.value.firstOrNull { it.normalizedKey == normalizedKey }
        }
        cFlow.value = if (existing != null) {
            cFlow.value.map {
                if (it.id == existing.id) {
                    it.copy(
                        name = name,
                        normalizedKey = normalizedKey,
                        barcode = barcode,
                        referencePrice = referencePrice,
                        note = note,
                        trackStock = trackStock,
                        stock = if (trackStock) stock else 0,
                        photoBase64 = when {
                            photoBase64 == null -> it.photoBase64
                            photoBase64.isBlank() -> null
                            else -> photoBase64
                        },
                        updatedAt = now
                    )
                } else {
                    it
                }
            }
        } else {
            listOf(
                CatalogItem(
                    id = "cat_\${System.currentTimeMillis()}",
                    name = name,
                    normalizedKey = normalizedKey,
                    barcode = barcode,
                    referencePrice = referencePrice,
                    note = note,
                    trackStock = trackStock,
                    stock = if (trackStock) stock else 0,
                    lowStockThreshold = 3,
                    photoBase64 = photoBase64?.ifBlank { null },
                    salesCount = 1,
                    totalRevenue = referencePrice,
                    updatedAt = now
                )
            ) + cFlow.value
        }
        persistToPrefs()
    }

    fun deleteProduct(storeId: String, itemId: String) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        cFlow.value = cFlow.value.filterNot { it.id == itemId }
        persistToPrefs()
    }

    fun setStock(storeId: String, itemId: String, newStock: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val safe = newStock.coerceIn(0, 999999)
        cFlow.value = cFlow.value.map {
            if (it.id == itemId) it.copy(trackStock = true, stock = safe, updatedAt = now) else it
        }
        persistToPrefs()
    }

    fun adjustStock(storeId: String, itemId: String, delta: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        cFlow.value = cFlow.value.map {
            if (it.id == itemId) it.copy(trackStock = true, stock = (it.stock + delta).coerceIn(0, 999999), updatedAt = now) else it
        }
        persistToPrefs()
    }

    fun registerStore(
        email: String,
        name: String,
        whatsapp: String,
        pin: String,
        category: String = "Alimentos y bebidas",
        subCategory: String = "Bodega / Minimarket",
        rubricId: String = "food_retail",
        accentColor: String = "#0E7C5B"
    ): Store {
        val existing = stores.firstOrNull { it.ownerEmail.equals(email, ignoreCase = true) }
        if (existing != null) {
            error("Ya existe un negocio con \$email (\${existing.code}). Usa \\"Ya tengo cuenta\\".")
        }
        val prefix = name.filter { it.isLetter() }.uppercase(Locale.US).take(3).padEnd(3, 'X')
        val code = "\$prefix-\${(200..999).random()}A"
        val now = Timestamp.now()
        val store = Store(
            id = "local_\${System.currentTimeMillis()}",
            code = code,
            name = name,
            category = category,
            subCategory = subCategory,
            rubricId = rubricId,
            accentColor = accentColor,
            ownerUid = "local_uid_\${email.hashCode()}",
            ownerEmail = email,
            whatsapp = whatsapp.ifBlank { "51999999999" },
            pinHash = PinHasher.hashPin(pin),
            licenseStatus = LicenseStatus.ACTIVE,
            licensePlan = LicensePlan.FREE_TRIAL,
            isAdminBlocked = false,
            createdAt = now,
            updatedAt = now
        )
        stores.add(0, store)
        persistToPrefs()
        return store
    }

    fun updateStoreRubricAndColor(
        storeId: String,
        rubricId: String,
        category: String,
        subCategory: String,
        accentColor: String
    ): Store? {
        val idx = stores.indexOfFirst { it.id == storeId }
        if (idx < 0) return null
        val updated = stores[idx].copy(
            rubricId = rubricId,
            category = category,
            subCategory = subCategory,
            accentColor = accentColor,
            updatedAt = Timestamp.now()
        )
        stores[idx] = updated
        persistToPrefs()
        return updated
    }

    fun loginOwner(email: String, pin: String): Store {
        val store = stores.firstOrNull { it.ownerEmail.equals(email, ignoreCase = true) }
            ?: error("Aún no creaste tu negocio en este dispositivo. Usa \\"Registrar negocio\\".")
        if (!PinHasher.verifyPin(pin, store.pinHash)) {
            throw SecurityException("PIN de negocio incorrecto.")
        }
        return store
    }

    fun listStores(filterPlan: String?): List<Store> =
        if (filterPlan.isNullOrBlank()) stores.toList() else stores.filter { it.licensePlan == filterPlan }

    fun updateStoreLicense(storeId: String, status: String, plan: String, blocked: Boolean) {
        val idx = stores.indexOfFirst { it.id == storeId }
        if (idx >= 0) {
            stores[idx] = stores[idx].copy(licenseStatus = status, licensePlan = plan, isAdminBlocked = blocked, updatedAt = Timestamp.now())
            persistToPrefs()
        }
    }

    fun deleteStore(storeId: String) {
        stores.removeAll { it.id == storeId }
        employees.remove(storeId)
        salesByStore.remove(storeId)
        catalogByStore.remove(storeId)
        shiftsByStore.remove(storeId)
        persistToPrefs()
    }

    fun clearAllStores(): Int {
        val count = stores.size
        stores.clear()
        employees.clear()
        salesByStore.clear()
        catalogByStore.clear()
        shiftsByStore.clear()
        persistToPrefs()
        return count
    }

    fun getEmployees(storeId: String): List<Employee> = employees[storeId]?.toList().orEmpty()

    fun addEmployee(storeId: String, name: String, role: String, pinHash: String): Employee {
        val list = employees.getOrPut(storeId) { mutableListOf() }
        val now = Timestamp.now()
        val emp = Employee(
            id = "emp_\${System.currentTimeMillis()}",
            name = name,
            role = role.ifBlank { "Cajero" },
            pinHash = pinHash,
            active = true,
            createdAt = now,
            updatedAt = now
        )
        list.add(0, emp)
        persistToPrefs()
        return emp
    }

    fun updateEmployee(storeId: String, empId: String, name: String, role: String, pinHashOrNull: String?) {
        val list = employees[storeId] ?: return
        val idx = list.indexOfFirst { it.id == empId }
        if (idx >= 0) {
            val current = list[idx]
            list[idx] = current.copy(
                name = name,
                role = role.ifBlank { "Cajero" },
                pinHash = pinHashOrNull ?: current.pinHash,
                updatedAt = Timestamp.now()
            )
            persistToPrefs()
        }
    }

    fun deleteEmployee(storeId: String, empId: String) {
        // Solo quita la ficha de colaborador; ventas y turnos históricos quedan intactos.
        employees[storeId]?.removeAll { it.id == empId }
        persistToPrefs()
    }

    fun loginEmployee(storeCodeRaw: String, employeeName: String, plainPin: String): Pair<Store, Shift> {
        val store = stores.firstOrNull { it.code.equals(storeCodeRaw.trim(), ignoreCase = true) }
            ?: error("Código de tienda no encontrado en este dispositivo.")
        if (!store.canOperate) return Pair(store, Shift())
        val normTarget = PinHasher.normalizeStaffName(employeeName)
        val emp = employees[store.id]?.firstOrNull {
            it.active && PinHasher.normalizeStaffName(it.name) == normTarget
        } ?: error("Colaborador no encontrado o deshabilitado.")
        if (!PinHasher.verifyPin(plainPin, emp.pinHash)) {
            throw SecurityException("PIN de colaborador incorrecto.")
        }
        val shift = Shift(
            id = "shift_\${System.currentTimeMillis()}",
            employeeId = emp.id,
            employeeName = emp.name,
            openedAt = Timestamp.now()
        )
        val shFlow = shiftsByStore.getOrPut(store.id) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }
        shFlow.value = listOf(shift) + shFlow.value
        persistToPrefs()
        return Pair(store, shift)
    }

    fun setEmployeeActive(storeId: String, empId: String, active: Boolean) {
        val list = employees[storeId] ?: return
        val idx = list.indexOfFirst { it.id == empId }
        if (idx >= 0) {
            list[idx] = list[idx].copy(active = active, updatedAt = Timestamp.now())
            persistToPrefs()
        }
    }

    fun exportBackupJson(storeId: String): String {
        val root = org.json.JSONObject()
        root.put("version", 1)
        root.put("exportedAt", System.currentTimeMillis())

        val storesArr = org.json.JSONArray()
        stores.filter { storeId.isBlank() || it.id == storeId }.forEach { s ->
            storesArr.put(
                org.json.JSONObject().apply {
                    put("id", s.id); put("code", s.code); put("name", s.name)
                    put("category", s.category); put("subCategory", s.subCategory)
                    put("rubricId", s.rubricId); put("accentColor", s.accentColor)
                    put("ownerUid", s.ownerUid); put("ownerEmail", s.ownerEmail)
                    put("whatsapp", s.whatsapp); put("pinHash", s.pinHash)
                    put("licenseStatus", s.licenseStatus); put("licensePlan", s.licensePlan)
                    put("isAdminBlocked", s.isAdminBlocked)
                    put("createdAtMs", s.createdAt?.toDate()?.time ?: System.currentTimeMillis())
                }
            )
        }
        root.put("stores", storesArr)

        val empObj = org.json.JSONObject()
        employees.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, list) ->
            val arr = org.json.JSONArray()
            list.forEach { e ->
                arr.put(org.json.JSONObject().apply {
                    put("id", e.id); put("name", e.name); put("role", e.role)
                    put("pinHash", e.pinHash); put("active", e.active)
                })
            }
            empObj.put(sid, arr)
        }
        root.put("employees", empObj)

        val salesObj = org.json.JSONObject()
        salesByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { sl ->
                arr.put(org.json.JSONObject().apply {
                    put("id", sl.id); put("rawVoiceText", sl.rawVoiceText); put("itemName", sl.itemName)
                    put("amount", sl.amount); put("employeeId", sl.employeeId); put("employeeName", sl.employeeName)
                    put("shiftId", sl.shiftId); put("barcode", sl.barcode ?: ""); put("note", sl.note ?: "")
                    put("createdAtMs", sl.createdAt?.toDate()?.time ?: System.currentTimeMillis())
                })
            }
            salesObj.put(sid, arr)
        }
        root.put("sales", salesObj)

        val shiftsObj = org.json.JSONObject()
        shiftsByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { sh ->
                arr.put(org.json.JSONObject().apply {
                    put("id", sh.id); put("employeeId", sh.employeeId); put("employeeName", sh.employeeName)
                    put("openedAtMs", sh.openedAt?.toDate()?.time ?: 0L)
                    put("closedAtMs", sh.closedAt?.toDate()?.time ?: 0L)
                    put("totalSales", sh.totalSales); put("saleCount", sh.saleCount)
                    put("sentWhatsapp", sh.sentWhatsapp); put("closedWithoutWhatsapp", sh.closedWithoutWhatsapp)
                })
            }
            shiftsObj.put(sid, arr)
        }
        root.put("shifts", shiftsObj)

        val catObj = org.json.JSONObject()
        catalogByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { c ->
                arr.put(org.json.JSONObject().apply {
                    put("id", c.id); put("name", c.name); put("normalizedKey", c.normalizedKey)
                    put("barcode", c.barcode); put("referencePrice", c.referencePrice)
                    put("note", c.note ?: ""); put("trackStock", c.trackStock); put("stock", c.stock)
                    put("lowStockThreshold", c.lowStockThreshold)
                    put("photoBase64", c.photoBase64 ?: "")
                    put("salesCount", c.salesCount); put("totalRevenue", c.totalRevenue)
                })
            }
            catObj.put(sid, arr)
        }
        root.put("catalog", catObj)
        return root.toString()
    }

    fun restoreBackupJson(rawJson: String) {
        val root = org.json.JSONObject(rawJson)
        val storesArr = root.optJSONArray("stores") ?: return
        stores.clear()
        for (i in 0 until storesArr.length()) {
            val o = storesArr.getJSONObject(i)
            stores.add(
                Store(
                    id = o.getString("id"),
                    code = o.getString("code"),
                    name = o.getString("name"),
                    category = o.optString("category", "Alimentos y bebidas"),
                    subCategory = o.optString("subCategory", "Bodega / Minimarket"),
                    rubricId = o.optString("rubricId", "food_retail"),
                    accentColor = o.optString("accentColor", "#0E7C5B"),
                    ownerUid = o.optString("ownerUid"),
                    ownerEmail = o.optString("ownerEmail"),
                    whatsapp = o.optString("whatsapp"),
                    pinHash = o.optString("pinHash"),
                    licenseStatus = o.optString("licenseStatus", LicenseStatus.ACTIVE),
                    licensePlan = o.optString("licensePlan", LicensePlan.FREE_TRIAL),
                    isAdminBlocked = o.optBoolean("isAdminBlocked", false),
                    createdAt = Timestamp(java.util.Date(o.optLong("createdAtMs", System.currentTimeMillis())))
                )
            )
        }
        root.optJSONObject("employees")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Employee>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Employee(
                            id = o.getString("id"),
                            name = o.getString("name"),
                            role = o.optString("role", "Cajero"),
                            pinHash = o.getString("pinHash"),
                            active = o.optBoolean("active", true)
                        )
                    )
                }
                employees[sid] = list
            }
        }
        root.optJSONObject("sales")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Sale>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Sale(
                            id = o.getString("id"),
                            rawVoiceText = o.optString("rawVoiceText"),
                            itemName = o.optString("itemName"),
                            amount = o.optDouble("amount", 0.0),
                            employeeId = o.optString("employeeId"),
                            employeeName = o.optString("employeeName"),
                            shiftId = o.optString("shiftId"),
                            barcode = o.optString("barcode").ifBlank { null },
                            note = o.optString("note").ifBlank { null },
                            createdAt = Timestamp(java.util.Date(o.optLong("createdAtMs", System.currentTimeMillis())))
                        )
                    )
                }
                salesByStore.getOrPut(sid) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }.value = list
            }
        }
        root.optJSONObject("shifts")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Shift>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val openMs = o.optLong("openedAtMs", 0L)
                    val closeMs = o.optLong("closedAtMs", 0L)
                    list.add(
                        Shift(
                            id = o.getString("id"),
                            employeeId = o.optString("employeeId"),
                            employeeName = o.optString("employeeName"),
                            openedAt = if (openMs > 0L) Timestamp(java.util.Date(openMs)) else null,
                            closedAt = if (closeMs > 0L) Timestamp(java.util.Date(closeMs)) else null,
                            totalSales = o.optDouble("totalSales", 0.0),
                            saleCount = o.optInt("saleCount", 0),
                            sentWhatsapp = o.optBoolean("sentWhatsapp", false),
                            closedWithoutWhatsapp = o.optBoolean("closedWithoutWhatsapp", false)
                        )
                    )
                }
                shiftsByStore.getOrPut(sid) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }.value = list
            }
        }
        root.optJSONObject("catalog")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<CatalogItem>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        CatalogItem(
                            id = o.getString("id"),
                            name = o.optString("name"),
                            normalizedKey = o.optString("normalizedKey"),
                            barcode = o.optString("barcode"),
                            referencePrice = o.optDouble("referencePrice", 0.0),
                            note = o.optString("note").ifBlank { null },
                            trackStock = o.optBoolean("trackStock", false),
                            stock = o.optInt("stock", 0),
                            lowStockThreshold = o.optInt("lowStockThreshold", 3),
                            photoBase64 = o.optString("photoBase64").ifBlank { null },
                            salesCount = o.optInt("salesCount", 0),
                            totalRevenue = o.optDouble("totalRevenue", 0.0)
                        )
                    )
                }
                catalogByStore.getOrPut(sid) { kotlinx.coroutines.flow.MutableStateFlow(emptyList()) }.value = list
            }
        }
        persistToPrefs()
    }

    fun exportCsvSales(storeId: String): String {
        val sb = StringBuilder("Fecha,Producto,Monto_Soles,Responsable,Texto_Voz,Codigo\\n")
        val fmt = java.text.SimpleDateFormat("dd/MM/yyyy HH:mm", Locale("es", "PE"))
        salesByStore[storeId]?.value.orEmpty().forEach { sl ->
            val date = sl.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            val clean = { v: String -> "\\"\${v.replace("\\"", "\\"\\"")}\\"" }
            sb.append(clean(date)).append(",")
                .append(clean(sl.itemName)).append(",")
                .append(String.format(Locale.US, "%.2f", sl.amount)).append(",")
                .append(clean(sl.employeeName)).append(",")
                .append(clean(sl.rawVoiceText)).append(",")
                .append(clean(sl.barcode.orEmpty())).append("\\n")
        }
        return sb.toString()
    }

    private fun persistToPrefs() {
        runCatching {
            prefs?.edit()?.putString(KEY_JSON, exportBackupJson(""))?.apply()
        }
    }

    private fun loadFromPrefs() {
        val raw = prefs?.getString(KEY_JSON, null) ?: return
        runCatching { restoreBackupJson(raw) }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/ui/theme/Theme.kt',
    name: 'Theme.kt',
    language: 'kotlin',
    category: 'ui',
    summary: 'Tema Material 3 moderno y colorido por categoría de negocio.',
    content: `package pe.vozcaja.pos.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import pe.vozcaja.pos.core.rubric.RubricCatalog

val BrandEmerald = Color(0xFF0E7C5B)
val BrandEmeraldSoft = Color(0xFFECF7F3)
val BrandIndigo = Color(0xFF2563EB)
val BrandIndigoSoft = Color(0xFFEFF5FF)
val SlateInk = Color(0xFF0F172A)
val SlateMuted = Color(0xFF526071)
val NeutralCanvas = Color(0xFFF3F6FB)
val Hairline = Color(0xFFDCE3EE)
val StatusDanger = Color(0xFFDC2626)
val StatusWarning = Color(0xFFD97706)
val WhatsappGreen = Color(0xFF16A34A)

private fun parseHexColor(hex: String?, fallback: Color): Color {
    if (hex.isNullOrBlank()) return fallback
    return runCatching {
        Color(android.graphics.Color.parseColor(hex))
    }.getOrDefault(fallback)
}

@Composable
fun VozCajaTheme(
    accentHex: String? = null,
    content: @Composable () -> Unit
) {
    val primaryColor = parseHexColor(accentHex, BrandEmerald)
    val softHex = RubricCatalog.softHexForAccent(accentHex, "#ECF7F3")
    val softColor = parseHexColor(softHex, BrandEmeraldSoft)

    val colors = lightColorScheme(
        primary = primaryColor,
        onPrimary = Color.White,
        primaryContainer = softColor,
        onPrimaryContainer = primaryColor,
        secondary = BrandIndigo,
        onSecondary = Color.White,
        secondaryContainer = BrandIndigoSoft,
        onSecondaryContainer = BrandIndigo,
        background = NeutralCanvas,
        onBackground = SlateInk,
        surface = Color.White,
        onSurface = SlateInk,
        surfaceVariant = Color(0xFFEAF0F7),
        onSurfaceVariant = SlateMuted,
        outline = Hairline,
        error = StatusDanger
    )

    MaterialTheme(
        colorScheme = colors,
        content = content
    )
}
`,
  },
];
