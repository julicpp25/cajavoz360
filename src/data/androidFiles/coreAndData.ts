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
    summary: 'Parser en español para ventas y egresos por voz (ej. "buzo, ochenta soles" o "egreso gaseosa 200").',
    content: `package pe.vozcaja.pos.core.voice

import pe.vozcaja.pos.data.model.ExpenseCategory
import java.text.Normalizer
import java.util.Locale

data class ParsedSale(
    val rawText: String,
    val itemName: String,
    val amount: Double
)

enum class MovementType {
    SALE,
    EXPENSE
}

data class ParsedMovement(
    val type: MovementType,
    val rawText: String,
    val itemName: String,
    val amount: Double,
    val category: ExpenseCategory
)

object VoiceSaleParser {
    private val units = mapOf(
        "cero" to 0, "un" to 1, "uno" to 1, "una" to 1, "dos" to 2, "tres" to 3,
        "cuatro" to 4, "cinco" to 5, "seis" to 6, "siete" to 7, "ocho" to 8,
        "nueve" to 9, "diez" to 10, "once" to 11, "doce" to 12, "trece" to 13,
        "catorce" to 14, "quince" to 15, "dieciseis" to 16, "diecisiete" to 17,
        "dieciocho" to 18, "diecinueve" to 19, "veinte" to 20, "veintiuno" to 21,
        "veintidos" to 22, "veintitres" to 23, "veinticuatro" to 24, "veinticinco" to 25,
        "veintiseis" to 26, "veintisiete" to 27, "veintiocho" to 28, "veintinueve" to 29
    )

    private val tens = mapOf(
        "treinta" to 30, "cuarenta" to 40, "cincuenta" to 50,
        "sesenta" to 60, "setenta" to 70, "ochenta" to 80, "noventa" to 90
    )

    private val hundreds = mapOf(
        "cien" to 100, "ciento" to 100, "doscientos" to 200,
        "trescientos" to 300, "cuatrocientos" to 400, "quinientos" to 500,
        "seiscientos" to 600, "setecientos" to 700, "ochocientos" to 800, "novecientos" to 900
    )

    private val numericTailRegex = Regex("(?:s/\\\\.?\\\\s*)?(\\\\d{1,3}(?:,\\\\d{3})*(?:\\\\.\\\\d{1,2})?|\\\\d+(?:[.,]\\\\d{1,2})?)\\\\s*(?:soles?|sol)?\\\\s*$", RegexOption.IGNORE_CASE)
    private val numericLeadRegex = Regex("^(?:s/\\\\.?\\\\s*)?(\\\\d{1,3}(?:,\\\\d{3})*(?:\\\\.\\\\d{1,2})?|\\\\d+(?:[.,]\\\\d{1,2})?)\\\\s*(?:soles?|sol)?(?:\\\\s+(?:en|de|por))?\\\\s+(.+)$", RegexOption.IGNORE_CASE)
    private val expensePrefixRegex = Regex("^(?:egresos?|gastos?|gast[eé]|pagar|pag[oóu][eé]?|pague|pagu[eé]|compr[aoeé]|salidas?|retiros?)(?:\\\\s+(?:de|en|por|a))?\\\\s+", RegexOption.IGNORE_CASE)
    private val expenseKeywordHintRegex = Regex("\\\\b(?:egreso|gasto|gast[eé]|pagar|pago|pagu[eé]|compra|compr[eé]|sueldo|salario|planilla|personal|alquiler|renta|flete|proveedor|mercader[ií]a|recibo|luz|agua|internet)\\\\b", RegexOption.IGNORE_CASE)

    private fun parseNumericToken(raw: String): Double? {
        val clean = raw.trim()
        if (Regex("^\\\\d{1,3}(?:,\\\\d{3})+(?:\\\\.\\\\d{1,2})?$").matches(clean)) {
            return clean.replace(",", "").toDoubleOrNull()
        }
        if (clean.contains(',') && !clean.contains('.')) {
            return clean.replace(',', '.').toDoubleOrNull()
        }
        return clean.replace(",", "").toDoubleOrNull()
    }

    fun inferExpenseCategory(text: String): ExpenseCategory {
        val norm = text.normalizeToken()
        return when {
            listOf("personal", "sueldo", "salario", "planilla", "jornal", "quincena", "empleado", "trabajador", "cajero", "mozo", "bono")
                .any { it in norm } -> ExpenseCategory.PERSONAL
            listOf("luz", "agua", "internet", "alquiler", "renta", "telefono", "gas", "recibo", "energia", "servicio", "mantenimiento")
                .any { it in norm } -> ExpenseCategory.SERVICIOS
            listOf("mercaderia", "compra", "proveedor", "flete", "gaseosa", "arroz", "pollo", "insumo", "stock", "bodega", "caja", "paquete", "abasto", "ropa", "tela", "pan")
                .any { it in norm } -> ExpenseCategory.MERCADERIA
            else -> ExpenseCategory.OTROS
        }
    }

    fun parseMovement(rawInput: String): ParsedMovement? {
        val cleaned = rawInput.trim().replace(Regex("\\\\s+"), " ")
        if (cleaned.isBlank()) return null

        val prefixMatch = expensePrefixRegex.find(cleaned)
        if (prefixMatch != null) {
            val withoutPrefix = cleaned.removeRange(prefixMatch.range).trim()
            val parsed = parse(withoutPrefix) ?: return null
            val category = inferExpenseCategory(cleaned)
            return ParsedMovement(
                type = MovementType.EXPENSE,
                rawText = cleaned,
                itemName = parsed.itemName,
                amount = parsed.amount,
                category = category
            )
        }

        val parsed = parse(cleaned) ?: return null
        if (expenseKeywordHintRegex.containsMatchIn(cleaned)) {
            return ParsedMovement(
                type = MovementType.EXPENSE,
                rawText = cleaned,
                itemName = parsed.itemName,
                amount = parsed.amount,
                category = inferExpenseCategory(cleaned)
            )
        }
        return ParsedMovement(
            type = MovementType.SALE,
            rawText = cleaned,
            itemName = parsed.itemName,
            amount = parsed.amount,
            category = ExpenseCategory.OTROS
        )
    }

    fun parse(rawInput: String): ParsedSale? {
        val cleaned = rawInput.trim().replace(Regex("\\\\s+"), " ")
        if (cleaned.isBlank()) return null

        // 1. Caso directo con número al final ("buzo 80", "gaseosa 12.50 soles")
        val numMatch = numericTailRegex.find(cleaned)
        if (numMatch != null) {
            val amount = parseNumericToken(numMatch.groupValues[1])
            if (amount != null && amount > 0) {
                val itemRaw = cleaned.substring(0, numMatch.range.first)
                    .trimEnd(',', ';', '-', ' ')
                    .ifBlank { "Movimiento" }
                return ParsedSale(cleaned, itemRaw.capitalizeEs(), amount)
            }
        }

        // 1b. Caso con número al inicio ("200 soles gaseosas", "S/ 1,000 mercaderia")
        val leadMatch = numericLeadRegex.find(cleaned)
        if (leadMatch != null) {
            val amount = parseNumericToken(leadMatch.groupValues[1])
            val itemRaw = leadMatch.groupValues[2].trim().trimStart(',', ';', '-', ' ')
            if (amount != null && amount > 0 && itemRaw.isNotBlank()) {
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
    path: 'app/src/main/java/pe/vozcaja/pos/core/barcode/QrBarcodeHelper.kt',
    name: 'QrBarcodeHelper.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Generador de códigos internos VC-XXXXXX, renderizador QR Bitmap offline (ZXing QRCodeWriter) y búsqueda por código escaneado.',
    content: `package pe.vozcaja.pos.core.barcode

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import pe.vozcaja.pos.data.model.CatalogItem
import java.text.Normalizer
import java.util.Locale
import kotlin.random.Random

object QrBarcodeHelper {

    fun isInternalQrCode(code: String?): Boolean =
        code?.trim()?.uppercase(Locale.US)?.startsWith("VC-") == true

    fun generateInternalCode(
        itemName: String,
        existingCodes: Collection<String> = emptyList()
    ): String {
        val nfd = Normalizer.normalize(itemName, Normalizer.Form.NFD)
            .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
        val prefix = nfd.replace(Regex("[^A-Za-z0-9]"), "")
            .uppercase(Locale.US)
            .take(3)
            .padEnd(3, 'X')
        val used = existingCodes.map { it.trim().uppercase(Locale.US) }.toSet()
        val letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
        repeat(30) {
            val digits = (100..999).random()
            val tail = letters[Random.nextInt(letters.length)]
            val candidate = "VC-\$prefix\$digits\$tail"
            if (candidate !in used) return candidate
        }
        return "VC-\$prefix\${(System.currentTimeMillis() % 9999).toString().padStart(4, '0')}"
    }

    fun encodeQrBitmap(content: String, sizePx: Int = 320): Bitmap? {
        val clean = content.trim()
        if (clean.isBlank()) return null
        return runCatching {
            val hints = mapOf(EncodeHintType.MARGIN to 1)
            val matrix = QRCodeWriter().encode(clean, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
            val w = matrix.width
            val h = matrix.height
            val pixels = IntArray(w * h)
            for (y in 0 until h) {
                val offset = y * w
                for (x in 0 until w) {
                    pixels[offset + x] = if (matrix.get(x, y)) Color.BLACK else Color.WHITE
                }
            }
            Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
                setPixels(pixels, 0, w, 0, 0, w, h)
            }
        }.getOrNull()
    }

    fun findCatalogMatch(scannedCode: String, catalog: List<CatalogItem>): CatalogItem? {
        val clean = scannedCode.trim()
        if (clean.isBlank()) return null
        return catalog.firstOrNull { it.barcode.trim().equals(clean, ignoreCase = true) }
    }
}
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/whatsapp/WhatsappShareHelper.kt',
    name: 'WhatsappShareHelper.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Envía el cierre de turno por WhatsApp separando ingresos, egresos y efectivo neto en caja.',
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
        totalSales: Double,
        expenseCount: Int = 0,
        totalExpenses: Double = 0.0,
        cashExpenses: Double = 0.0
    ): String {
        val pe = Locale("es", "PE")
        val fmtIncome = String.format(pe, "S/ %.2f", totalSales)
        val fmtExpenses = String.format(pe, "S/ %.2f", totalExpenses)
        val fmtCashExp = String.format(pe, "S/ %.2f", cashExpenses)
        val netCash = totalSales - cashExpenses
        val fmtNetCash = String.format(pe, "S/ %.2f", netCash)

        return buildString {
            appendLine("*Cierre de turno — \$storeName* (\$storeCode)")
            appendLine()
            appendLine("Colaborador: \$employeeName")
            appendLine("Horario: \$openedTime - \$closedTime")
            appendLine("Ventas registradas: \$saleCount")
            appendLine("Ingresos totales: *\$fmtIncome*")
            if (expenseCount > 0 || totalExpenses > 0.0) {
                appendLine("Egresos registrados (\$expenseCount): *-\$fmtExpenses* (de caja: -\$fmtCashExp)")
                appendLine("Efectivo neto en caja: *\$fmtNetCash*")
            }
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
    summary: 'Modelos actualizados con egresos, bandera pendingSync offline, stock progresivo y estado de cierre WhatsApp.',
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
`,
  },
  {
    path: 'app/src/main/java/pe/vozcaja/pos/core/export/ReportExportHelper.kt',
    name: 'ReportExportHelper.kt',
    language: 'kotlin',
    category: 'data',
    summary: 'Compresor de fotos offline, exportador Excel CSV / PDF con ingresos vs egresos separados y generador PDF A4 de etiquetas QR.',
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
import pe.vozcaja.pos.core.barcode.QrBarcodeHelper
import pe.vozcaja.pos.data.model.CatalogItem
import pe.vozcaja.pos.data.model.Expense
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
        summary: List<CashierSummary>,
        expenses: List<Expense> = emptyList()
    ): String {
        val clean = { v: String -> "\\"\${v.replace("\\"", "\\"\\"")}\\"" }
        val fmtDate = SimpleDateFormat("dd/MM/yyyy", Locale("es", "PE"))
        val fmtTime = SimpleDateFormat("HH:mm", Locale("es", "PE"))
        val totalIncome = sales.sumOf { it.amount }
        val totalExpenses = expenses.sumOf { it.amount }
        val cashExpenses = expenses.filter { it.paymentSource == "caja" }.sumOf { it.amount }
        val netBalance = totalIncome - totalExpenses

        val sb = StringBuilder()
        sb.append(clean("Reporte VozCaja POS")).append(",").append(clean(storeName)).append(",").append(clean(storeCode)).append("\\r\\n")
        sb.append(clean("Periodo")).append(",").append(clean(periodLabel)).append(",").append(clean("\$staffLabel: \$staffFilterLabel")).append("\\r\\n")
        sb.append(clean("Ingresos (S/)")).append(",").append(String.format(Locale.US, "%.2f", totalIncome)).append(",").append(clean("Ventas: \${sales.size}")).append("\\r\\n")
        sb.append(clean("Egresos totales (S/)")).append(",").append(String.format(Locale.US, "%.2f", totalExpenses)).append(",").append(clean("Egresos de caja: \${String.format(Locale.US, "%.2f", cashExpenses)}")).append("\\r\\n")
        sb.append(clean("Balance neto (S/)")).append(",").append(String.format(Locale.US, "%.2f", netBalance)).append("\\r\\n\\r\\n")

        sb.append(clean("Resumen ingresos por \$staffLabel")).append(",").append(clean("Ventas")).append(",").append(clean("Total (S/)")).append(",").append(clean("Participacion (%)")).append("\\r\\n")
        summary.forEach { row ->
            sb.append(clean(row.employeeName)).append(",")
                .append(row.saleCount).append(",")
                .append(String.format(Locale.US, "%.2f", row.totalAmount)).append(",")
                .append(String.format(Locale.US, "%.1f", row.sharePct)).append("\\r\\n")
        }
        sb.append("\\r\\n")
        sb.append(clean("DETALLE DE INGRESOS (VENTAS)")).append("\\r\\n")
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

        if (expenses.isNotEmpty()) {
            sb.append("\\r\\n")
            sb.append(clean("DETALLE DE EGRESOS (GASTOS / COMPRAS)")).append("\\r\\n")
            sb.append(clean("Fecha")).append(",").append(clean("Hora")).append(",")
                .append(clean("Descripcion")).append(",").append(clean("Categoria")).append(",")
                .append(clean("Origen")).append(",").append(clean("Monto (S/)")).append(",")
                .append(clean("Responsable")).append(",").append(clean("Nota")).append("\\r\\n")
            expenses.forEach { e ->
                val d = e.createdAt?.toDate() ?: Date()
                sb.append(clean(fmtDate.format(d))).append(",")
                    .append(clean(fmtTime.format(d))).append(",")
                    .append(clean(e.description)).append(",")
                    .append(clean(e.category)).append(",")
                    .append(clean(e.paymentSource)).append(",")
                    .append(String.format(Locale.US, "%.2f", e.amount)).append(",")
                    .append(clean(e.employeeName)).append(",")
                    .append(clean(e.note.orEmpty())).append("\\r\\n")
            }
        }

        // UTF-8 BOM para compatibilidad con Microsoft Excel
        val bomBytes = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
        val contentBytes = sb.toString().toByteArray(Charsets.UTF_8)
        val fileName = "reporte-\${safeName(storeCode)}-\${safeName(periodLabel)}.csv"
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
        summary: List<CashierSummary>,
        expenses: List<Expense> = emptyList()
    ): String {
        val doc = PdfDocument()
        val pageW = 595
        val pageH = 842
        val left = 36f
        val right = pageW - 36f
        val fmt = SimpleDateFormat("dd/MM/yy HH:mm", Locale("es", "PE"))
        val totalIncome = sales.sumOf { it.amount }
        val totalExpenses = expenses.sumOf { it.amount }
        val netBalance = totalIncome - totalExpenses

        val titlePaint = Paint().apply { color = Color.BLACK; textSize = 15f; isFakeBoldText = true }
        val boldPaint = Paint().apply { color = Color.DKGRAY; textSize = 9.5f; isFakeBoldText = true }
        val bodyPaint = Paint().apply { color = Color.BLACK; textSize = 9f }
        val expensePaint = Paint().apply { color = Color.rgb(185, 28, 28); textSize = 9f; isFakeBoldText = true }
        val incomePaint = Paint().apply { color = Color.rgb(14, 124, 91); textSize = 14f; isFakeBoldText = true }
        val mutedPaint = Paint().apply { color = Color.GRAY; textSize = 8.5f }
        val linePaint = Paint().apply { color = Color.LTGRAY; strokeWidth = 0.8f }
        val boxPaint = Paint().apply { color = Color.rgb(243, 244, 246) }

        var pageNum = 1
        var page = doc.startPage(PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create())
        var canvas = page.canvas
        var y = 44f

        fun drawHeader(cont: Boolean) {
            canvas.drawText("Reporte de Caja - \$storeName (\$storeCode)", left, y, titlePaint)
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
        canvas.drawText("INGRESOS (\${sales.size})", left + 10f, y + 8f, mutedPaint)
        canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", totalIncome), left + 10f, y + 26f, incomePaint)
        canvas.drawText("EGRESOS (\${expenses.size})", left + 195f, y + 8f, mutedPaint)
        canvas.drawText(String.format(Locale("es", "PE"), "-S/ %.2f", totalExpenses), left + 195f, y + 26f, Paint(titlePaint).apply { color = Color.rgb(185, 28, 28); textSize = 14f })
        canvas.drawText("BALANCE NETO", left + 380f, y + 8f, mutedPaint)
        canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", netBalance), left + 380f, y + 26f, titlePaint)
        y += 56f

        canvas.drawText("Resumen de ingresos por \$staffLabel", left, y, boldPaint)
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
        canvas.drawText("Detalle de ingresos (ventas)", left, y, boldPaint)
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

        if (expenses.isNotEmpty()) {
            y += 14f
            if (y > pageH - 90f) newPage()
            canvas.drawText("Detalle de egresos (compras / pagos)", left, y, boldPaint)
            y += 14f
            canvas.drawRect(left, y - 10f, right, y + 6f, boxPaint)
            canvas.drawText("Fecha", left + 6f, y, boldPaint)
            canvas.drawText("Descripción / Categoría", left + 96f, y, boldPaint)
            canvas.drawText("Origen", left + 335f, y, boldPaint)
            canvas.drawText("Monto", right - 64f, y, boldPaint)
            y += 16f

            expenses.forEach { e ->
                if (y > pageH - 50f) {
                    newPage()
                    canvas.drawRect(left, y - 10f, right, y + 6f, boxPaint)
                    canvas.drawText("Fecha", left + 6f, y, boldPaint)
                    canvas.drawText("Descripción / Categoría", left + 96f, y, boldPaint)
                    canvas.drawText("Origen", left + 335f, y, boldPaint)
                    canvas.drawText("Monto", right - 64f, y, boldPaint)
                    y += 16f
                }
                val stamp = e.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
                canvas.drawText(stamp, left + 6f, y, mutedPaint)
                canvas.drawText("\${e.description.take(26)} · \${e.category}".take(42), left + 96f, y, bodyPaint)
                canvas.drawText(e.paymentSource, left + 335f, y, mutedPaint)
                canvas.drawText(String.format(Locale("es", "PE"), "-S/ %.2f", e.amount), right - 64f, y, expensePaint)
                y += 5f
                canvas.drawLine(left, y, right, y, linePaint)
                y += 11f
            }
        }

        canvas.drawText("VozCaja POS - Página \$pageNum", left, pageH - 20f, mutedPaint)
        doc.finishPage(page)

        val out = ByteArrayOutputStream()
        doc.writeTo(out)
        doc.close()
        val fileName = "reporte-\${safeName(storeCode)}-\${safeName(periodLabel)}.pdf"
        return saveToDownloadsAndShare(context, fileName, "application/pdf", out.toByteArray(), "Exportar PDF")
    }

    fun exportQrLabelsPdf(
        context: Context,
        storeName: String,
        storeCode: String,
        items: List<CatalogItem>
    ): String {
        val labeledItems = items.filter { it.barcode.isNotBlank() }
        if (labeledItems.isEmpty()) {
            return "Asigna o genera al menos un código QR en tus productos para imprimir etiquetas."
        }
        val doc = PdfDocument()
        val pageW = 595
        val pageH = 842
        val marginX = 32f
        val marginTop = 68f
        val cols = 3
        val rows = 4
        val gapX = 14f
        val gapY = 14f
        val cardW = (pageW - marginX * 2 - gapX * (cols - 1)) / cols
        val cardH = (pageH - marginTop - 40f - gapY * (rows - 1)) / rows

        val titlePaint = Paint().apply { color = Color.BLACK; textSize = 13f; isFakeBoldText = true }
        val namePaint = Paint().apply { color = Color.BLACK; textSize = 9.5f; isFakeBoldText = true }
        val pricePaint = Paint().apply { color = Color.rgb(14, 124, 91); textSize = 10f; isFakeBoldText = true }
        val codePaint = Paint().apply { color = Color.DKGRAY; textSize = 8f }
        val borderPaint = Paint().apply {
            color = Color.LTGRAY
            style = Paint.Style.STROKE
            strokeWidth = 1f
        }

        val perPage = cols * rows
        val chunks = labeledItems.chunked(perPage)
        chunks.forEachIndexed { pageIdx, group ->
            val page = doc.startPage(PdfDocument.PageInfo.Builder(pageW, pageH, pageIdx + 1).create())
            val canvas = page.canvas
            canvas.drawText("Etiquetas QR — \$storeName (\$storeCode)", marginX, 34f, titlePaint)
            canvas.drawText("Recorta y pega cada QR en tu mostrador o envase · Hoja \${pageIdx + 1}/\${chunks.size}", marginX, 49f, codePaint)

            group.forEachIndexed { idx, item ->
                val col = idx % cols
                val row = idx / cols
                val x = marginX + col * (cardW + gapX)
                val y = marginTop + row * (cardH + gapY)
                canvas.drawRect(x, y, x + cardW, y + cardH, borderPaint)

                val qrSize = 96
                val bmp = QrBarcodeHelper.encodeQrBitmap(item.barcode, qrSize)
                if (bmp != null) {
                    val qrX = x + (cardW - qrSize) / 2f
                    canvas.drawBitmap(bmp, qrX, y + 10f, null)
                }
                canvas.drawText(item.name.take(22), x + 10f, y + 122f, namePaint)
                canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", item.referencePrice), x + 10f, y + 137f, pricePaint)
                canvas.drawText(item.barcode.take(22), x + 10f, y + 150f, codePaint)
            }
            doc.finishPage(page)
        }

        val out = ByteArrayOutputStream()
        doc.writeTo(out)
        doc.close()
        val fileName = "etiquetas-qr-\${safeName(storeCode)}.pdf"
        return saveToDownloadsAndShare(context, fileName, "application/pdf", out.toByteArray(), "Imprimir etiquetas QR PDF")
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
    summary: 'Repositorio híbrido nube+offline: acceso PIN sin internet, cola de sincronización pendiente, egresos con RBAC, correo de bienvenida y recuperación de PIN.',
    content: `package pe.vozcaja.pos.data.repository

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import pe.vozcaja.pos.BuildConfig
import pe.vozcaja.pos.core.security.PinHasher
import pe.vozcaja.pos.data.model.AppRoles
import pe.vozcaja.pos.data.model.CatalogItem
import pe.vozcaja.pos.data.model.Employee
import pe.vozcaja.pos.data.model.Expense
import pe.vozcaja.pos.data.model.ExpenseCategory
import pe.vozcaja.pos.data.model.ExpensePaymentSource
import pe.vozcaja.pos.data.model.LicensePlan
import pe.vozcaja.pos.data.model.LicenseStatus
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Shift
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.model.TrialConfig
import java.text.Normalizer
import java.util.Date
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

    private fun isDeviceOnline(): Boolean {
        val cm = db.app.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun isNetworkError(err: Throwable?): Boolean {
        var cur: Throwable? = err
        while (cur != null) {
            if (cur is FirebaseNetworkException) return true
            val msg = cur.message?.lowercase(Locale.US).orEmpty()
            if (msg.contains("network") || msg.contains("unable to resolve host") || msg.contains("offline") || msg.contains("timed out")) {
                return true
            }
            cur = cur.cause
        }
        return false
    }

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

    fun currentUserUidOrFallback(): String =
        auth.currentUser?.uid?.takeIf { it.isNotBlank() } ?: "owner"

    fun signOut() {
        runCatching { auth.signOut() }
    }

    fun isCurrentEmailVerified(): Boolean = auth.currentUser?.isEmailVerified == true

    suspend fun sendOwnerVerificationEmail(): Result<String> = runCatching {
        val u = auth.currentUser ?: error("No hay sesión activa.")
        u.sendEmailVerification().await()
        "Correo de bienvenida/verificación enviado a \${u.email ?: "tu correo"}. Revísalo en tu bandeja."
    }

    suspend fun sendOwnerPinResetEmail(emailRaw: String): Result<String> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        require(email.contains("@") && email.contains(".")) {
            "Ingresa tu correo completo primero."
        }
        if (isUsingPlaceholderFirebase()) {
            error("El envío de correo requiere conexión Firebase activa.")
        }
        auth.sendPasswordResetEmail(email).await()
        "Enviamos un enlace de recuperación a \$email. Abre el correo, define una clave numérica de 6 dígitos (tu nuevo PIN) e inicia sesión aquí."
    }

    suspend fun isCurrentUserSuperAdmin(emailHint: String? = null): Boolean {
        val currentEmail = emailHint ?: auth.currentUser?.email
        if (AppRoles.isSuperAdminEmail(currentEmail)) return true
        val uid = auth.currentUser?.uid ?: return false
        if (isUsingPlaceholderFirebase() || !isDeviceOnline()) return false
        return runCatching {
            val snap = adminsRef.document(uid).get().await()
            snap.exists() && snap.getString("role") == "superadmin"
        }.getOrDefault(false)
    }

    private suspend fun createOrSignInEmailAccount(email: String, authPass: String): Pair<FirebaseUser, Boolean> {
        return try {
            val created = auth.createUserWithEmailAndPassword(email, authPass).await()
            val user = created.user ?: error("No se pudo crear la cuenta.")
            Pair(user, true)
        } catch (_: FirebaseAuthUserCollisionException) {
            try {
                val signedIn = auth.signInWithEmailAndPassword(email, authPass).await()
                val user = signedIn.user ?: error("No se pudo acceder con ese correo.")
                Pair(user, false)
            } catch (_: FirebaseAuthInvalidCredentialsException) {
                throw IllegalStateException(
                    "Este correo ya existe en Firebase con otro PIN. Usa 'Ya tengo cuenta', '¿Olvidaste tu PIN?' o 'Reiniciar claves en Nube Firebase'."
                )
            } catch (err: FirebaseAuthException) {
                throw IllegalStateException(
                    "Error Firebase Auth [\${err.errorCode}]: \${err.localizedMessage ?: "no se pudo iniciar sesión."}"
                )
            }
        } catch (err: FirebaseAuthException) {
            throw IllegalStateException(
                "Error Firebase Auth [\${err.errorCode}]: \${err.localizedMessage ?: "verifica tu conexión o Nube Firebase."}"
            )
        }
    }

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

        require(email.contains("@") && email.contains(".")) {
            "Ingresa tu correo completo (ej. juliocporrasp1985@gmail.com)."
        }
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
        val (authedUser, isNewUser) = try {
            if (currentUser != null && !currentUser.email.equals(email, ignoreCase = true)) {
                auth.signOut()
            }
            createOrSignInEmailAccount(email, authPass)
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                throw IllegalStateException("Se requiere internet la primera vez que creas un negocio en la nube.", err)
            }
            throw err
        }

        if (isNewUser || !authedUser.isEmailVerified) {
            runCatching { authedUser.sendEmailVerification().await() }
        }

        val uid = authedUser.uid
        val verifiedEmail = (authedUser.email ?: email).trim().lowercase(Locale.US)

        val existingSnap = storesRef.whereEqualTo("ownerUid", uid).limit(1).get().await()
        existingSnap.documents.firstOrNull()?.let { doc ->
            var existingStore = doc.toObject(Store::class.java)?.copy(id = doc.id)
            if (existingStore != null) {
                if (!PinHasher.verifyPin(plainPin, existingStore!!.pinHash)) {
                    val syncedHash = PinHasher.hashPin(plainPin)
                    runCatching {
                        storesRef.document(doc.id).update(
                            mapOf("pinHash" to syncedHash, "updatedAt" to FieldValue.serverTimestamp())
                        ).await()
                        existingStore = existingStore!!.copy(pinHash = syncedHash)
                    }
                }
                LocalDemoMemory.cacheStoreSnapshot(existingStore!!)
                return@runCatching existingStore!!
            }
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

        val createdStore = Store(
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
        LocalDemoMemory.cacheStoreSnapshot(createdStore)
        createdStore
    }

    suspend fun loginOwnerWithEmailAndPin(emailRaw: String, plainPin: String): Result<Store> = runCatching {
        val email = emailRaw.trim().lowercase(Locale.US)
        require(email.contains("@") && email.contains(".")) {
            "Ingresa tu correo completo (ej. juliocporrasp1985@gmail.com)."
        }
        require(PinHasher.isValidPinFormat(plainPin)) { "El PIN debe tener entre 4 y 6 dígitos." }

        LocalDemoMemory.saveLastOwnerEmail(email)

        if (isUsingPlaceholderFirebase()) {
            return@runCatching LocalDemoMemory.loginOwner(email, plainPin)
        }

        // Modo sin internet directo: validar PBKDF2 contra respaldo local guardado en el teléfono
        if (!isDeviceOnline()) {
            return@runCatching LocalDemoMemory.loginOwnerOffline(email, plainPin)
        }

        val authPass = PinHasher.deriveAuthPassword(email, plainPin)
        val currentUser = auth.currentUser
        if (currentUser != null && !currentUser.email.equals(email, ignoreCase = true)) {
            auth.signOut()
        }

        val authedUser = try {
            val signIn = auth.signInWithEmailAndPassword(email, authPass).await()
            signIn.user ?: error("No se pudo iniciar sesión.")
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                return@runCatching LocalDemoMemory.loginOwnerOffline(email, plainPin)
            }
            when (err) {
                is FirebaseAuthInvalidUserException -> throw IllegalStateException(
                    "No existe cuenta registrada con ese correo. Cambia a 'Registrar negocio' para crearla."
                )
                is FirebaseAuthInvalidCredentialsException -> {
                    // Respaldo post-recuperación por correo: si el dueño definió su nuevo PIN de 6 dígitos en el enlace de Firebase
                    if (plainPin.length == 6) {
                        val recoveredUser = runCatching {
                            val retry = auth.signInWithEmailAndPassword(email, plainPin).await()
                            retry.user?.apply { updatePassword(authPass).await() }
                        }.getOrNull()
                        if (recoveredUser != null) {
                            recoveredUser
                        } else {
                            throw IllegalStateException(
                                "Correo o PIN incorrecto. Si olvidaste tu PIN usa '¿Olvidaste tu PIN?' abajo para restablecerlo por correo."
                            )
                        }
                    } else {
                        throw IllegalStateException(
                            "Correo o PIN incorrecto. Si restableciste tu PIN por correo, recuerda usar 6 dígitos."
                        )
                    }
                }
                is FirebaseAuthException -> throw IllegalStateException(
                    "Error Firebase Auth [\${err.errorCode}]: \${err.localizedMessage ?: "no se pudo verificar correo y PIN."}"
                )
                else -> throw IllegalStateException(err.message ?: "No se pudo verificar correo y PIN.")
            }
        }

        val byUidSnap = storesRef.whereEqualTo("ownerUid", authedUser.uid).limit(1).get().await()
        var doc = byUidSnap.documents.firstOrNull()
        if (doc == null && (authedUser.isEmailVerified || AppRoles.isSuperAdminEmail(email))) {
            doc = runCatching {
                storesRef.whereEqualTo("ownerEmail", email).limit(1).get().await().documents.firstOrNull()
            }.getOrNull()
        }
        val finalDoc = doc
            ?: error("Tu correo está conectado pero aún no tiene negocio en la nube. Cambia a 'Registrar negocio' para crearlo.")
        var store = finalDoc.toObject(Store::class.java)?.copy(id = finalDoc.id)
            ?: error("Error al leer los datos de la tienda.")

        val needsUidSync = store.ownerUid != authedUser.uid && (authedUser.isEmailVerified || AppRoles.isSuperAdminEmail(email))
        val needsPinSync = !PinHasher.verifyPin(plainPin, store.pinHash)
        if (needsUidSync || needsPinSync) {
            val syncedPinHash = if (needsPinSync) PinHasher.hashPin(plainPin) else store.pinHash
            val patch = mutableMapOf<String, Any>(
                "pinHash" to syncedPinHash,
                "updatedAt" to FieldValue.serverTimestamp()
            )
            if (needsUidSync) {
                patch["ownerUid"] = authedUser.uid
            }
            runCatching {
                storesRef.document(finalDoc.id).update(patch).await()
                store = store.copy(ownerUid = authedUser.uid, pinHash = syncedPinHash)
            }
        }

        LocalDemoMemory.cacheStoreSnapshot(store)
        runCatching { syncPendingOfflineWrites(store.id) }
        store
    }

    /**
     * Valida al colaborador por codigoTienda + nombre + PIN (en la nube o sin internet si ya usó el dispositivo) y abre su turno.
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
            return@runCatching LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin, queueOfflineOp = false)
        }

        if (!isDeviceOnline()) {
            return@runCatching LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin, queueOfflineOp = true)
        }

        return@runCatching try {
            val codeSnap = storeCodesRef.document(storeCode).get().await()
            if (!codeSnap.exists()) {
                error("Código de tienda no encontrado.")
            }

            val lookupId = PinHasher.staffLookupId(storeCode, cleanName)
            val lookupSnap = staffLookupRef.document(lookupId).get().await()
            if (!lookupSnap.exists()) {
                error("No se encontró acceso para '\$cleanName' en la tienda \$storeCode. Pide al dueño revisar tu nombre o actualizar tu PIN en Mi tienda.")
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
            } catch (_: FirebaseAuthInvalidCredentialsException) {
                throw SecurityException("PIN de colaborador incorrecto.")
            } catch (_: FirebaseAuthInvalidUserException) {
                error("Tu acceso fue revocado o eliminado. Solicita un nuevo alta al dueño.")
            }

            val storeSnap = storesRef.document(storeId).get().await()
            val store = storeSnap.toObject(Store::class.java)?.copy(id = storeSnap.id)
                ?: error("No se pudo cargar la tienda.")
            LocalDemoMemory.cacheStoreSnapshot(store)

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
            LocalDemoMemory.upsertCachedEmployee(storeId, employee)

            if (!employee.active) {
                error("Tu acceso de colaborador fue deshabilitado por el dueño.")
            }

            if (!PinHasher.verifyPin(plainPin, employee.pinHash)) {
                throw SecurityException("PIN de colaborador incorrecto.")
            }

            // Sincroniza primero ventas/turnos guardados offline antes de abrir el turno actual
            runCatching { syncPendingOfflineWrites(storeId) }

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
                totalExpenses = 0.0,
                expenseCount = 0,
                sentWhatsapp = false
            )
            shiftRef.set(
                mapOf(
                    "employeeId" to employee.id,
                    "employeeName" to employee.name,
                    "openedAt" to FieldValue.serverTimestamp(),
                    "totalSales" to 0.0,
                    "saleCount" to 0,
                    "totalExpenses" to 0.0,
                    "expenseCount" to 0,
                    "sentWhatsapp" to false
                )
            ).await()
            LocalDemoMemory.upsertCachedShift(storeId, shift)
            Pair(store, shift)
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                LocalDemoMemory.loginEmployee(storeCode, cleanName, plainPin, queueOfflineOp = true)
            } else {
                throw err
            }
        }
    }

    fun observeStore(storeId: String): Flow<Store?> = callbackFlow {
        LocalDemoMemory.findStore(storeId)?.let { trySend(it) }
        if (isUsingPlaceholderFirebase()) {
            awaitClose {}
            return@callbackFlow
        }
        val reg = storesRef.document(storeId).addSnapshotListener { snap, _ ->
            val store = snap?.toObject(Store::class.java)?.copy(id = snap.id)
            if (store != null) {
                LocalDemoMemory.cacheStoreSnapshot(store)
                trySend(store)
            }
        }
        awaitClose { reg.remove() }
    }

    fun observePendingSyncCount(storeId: String): Flow<Int> =
        LocalDemoMemory.pendingCountFlow().map { it[storeId] ?: 0 }

    suspend fun syncPendingOfflineWrites(storeId: String): Result<Int> = runCatching {
        if (isUsingPlaceholderFirebase()) return@runCatching 0
        if (!isDeviceOnline() || auth.currentUser == null) return@runCatching 0
        val ops = LocalDemoMemory.pendingOpsFor(storeId)
        if (ops.isEmpty()) return@runCatching 0

        var flushed = 0
        for (op in ops) {
            val payload = runCatching { org.json.JSONObject(op.payloadJson) }.getOrNull() ?: continue
            when (op.type) {
                "OPEN_SHIFT" -> {
                    val shiftId = payload.getString("shiftId")
                    storesRef.document(storeId).collection("shifts").document(shiftId).set(
                        mapOf(
                            "employeeId" to payload.getString("employeeId"),
                            "employeeName" to payload.getString("employeeName"),
                            "openedAt" to FieldValue.serverTimestamp(),
                            "totalSales" to 0.0,
                            "saleCount" to 0,
                            "totalExpenses" to 0.0,
                            "expenseCount" to 0,
                            "sentWhatsapp" to false
                        ),
                        SetOptions.merge()
                    ).await()
                    LocalDemoMemory.markShiftSynced(storeId, shiftId)
                }
                "SALE" -> {
                    val saleId = payload.getString("saleId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }.take(128)
                    val amount = payload.getDouble("amount")
                    val safeEmpId = payload.optString("employeeId").ifBlank { currentUserUidOrFallback() }.take(128)
                    val safeEmpName = payload.optString("employeeName").ifBlank { "Dueño" }.take(80)
                    val safeItemName = payload.optString("itemName").ifBlank { "Venta" }.take(120)
                    val saleRef = storesRef.document(storeId).collection("sales").document(saleId)
                    val shiftRef = storesRef.document(storeId).collection("shifts").document(shiftId)
                    saleRef.set(
                        mapOf(
                            "rawVoiceText" to payload.optString("rawVoiceText").ifBlank { safeItemName }.take(240),
                            "itemName" to safeItemName,
                            "amount" to amount,
                            "employeeId" to safeEmpId,
                            "employeeName" to safeEmpName,
                            "shiftId" to shiftId,
                            "barcode" to payload.optString("barcode").ifBlank { null }?.take(64),
                            "note" to payload.optString("note").ifBlank { null }?.take(160),
                            "createdAt" to FieldValue.serverTimestamp()
                        )
                    ).await()
                    if (shiftId != "owner_shift") {
                        runCatching {
                            shiftRef.update(
                                mapOf(
                                    "totalSales" to FieldValue.increment(amount),
                                    "saleCount" to FieldValue.increment(1)
                                )
                            ).await()
                        }
                    }
                    LocalDemoMemory.markSaleSynced(storeId, saleId)
                }
                "EXPENSE" -> {
                    val expenseId = payload.getString("expenseId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }.take(128)
                    val amount = payload.getDouble("amount")
                    val safeEmpId = payload.optString("employeeId").ifBlank { currentUserUidOrFallback() }.take(128)
                    val safeEmpName = payload.optString("employeeName").ifBlank { "Dueño" }.take(80)
                    val safeDesc = payload.optString("description").ifBlank { "Egreso" }.take(160)
                    val safeCat = ExpenseCategory.fromLabel(payload.optString("category", ExpenseCategory.MERCADERIA.label)).label
                    val safeSource = ExpensePaymentSource.fromValue(payload.optString("paymentSource", ExpensePaymentSource.CAJA.value)).value
                    val expRef = storesRef.document(storeId).collection("expenses").document(expenseId)
                    val shiftRef = storesRef.document(storeId).collection("shifts").document(shiftId)
                    expRef.set(
                        mapOf(
                            "description" to safeDesc,
                            "amount" to amount,
                            "category" to safeCat,
                            "paymentSource" to safeSource,
                            "employeeId" to safeEmpId,
                            "employeeName" to safeEmpName,
                            "shiftId" to shiftId,
                            "note" to payload.optString("note").ifBlank { null }?.take(160),
                            "rawVoiceText" to payload.optString("rawVoiceText").ifBlank { null }?.take(240),
                            "createdAt" to FieldValue.serverTimestamp()
                        )
                    ).await()
                    if (shiftId != "owner_shift") {
                        runCatching {
                            shiftRef.update(
                                mapOf(
                                    "totalExpenses" to FieldValue.increment(amount),
                                    "expenseCount" to FieldValue.increment(1)
                                )
                            ).await()
                        }
                    }
                    LocalDemoMemory.markExpenseSynced(storeId, expenseId)
                }
                "CLOSE_SHIFT" -> {
                    val shiftId = payload.getString("shiftId")
                    if (shiftId != "owner_shift") {
                        storesRef.document(storeId).collection("shifts").document(shiftId).set(
                            mapOf(
                                "closedAt" to FieldValue.serverTimestamp(),
                                "sentWhatsapp" to payload.optBoolean("sentWhatsapp", false),
                                "closedWithoutWhatsapp" to payload.optBoolean("closedWithoutWhatsapp", false)
                            ),
                            SetOptions.merge()
                        ).await()
                    }
                }
                "CATALOG_SAVE" -> {
                    val docId = payload.getString("docId")
                    val photo = payload.optString("photoBase64")
                    val data = mutableMapOf<String, Any?>(
                        "name" to payload.getString("name"),
                        "normalizedKey" to payload.getString("normalizedKey"),
                        "barcode" to payload.optString("barcode"),
                        "referencePrice" to payload.getDouble("referencePrice"),
                        "note" to payload.optString("note").ifBlank { null },
                        "trackStock" to payload.optBoolean("trackStock", false),
                        "stock" to payload.optInt("stock", 0),
                        "lowStockThreshold" to 3,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                    if (photo.isNotBlank()) {
                        data["photoBase64"] = photo
                    }
                    storesRef.document(storeId).collection("catalog").document(docId)
                        .set(data, SetOptions.merge()).await()
                }
                "SALE_UPDATE" -> {
                    val saleId = payload.getString("saleId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }
                    val cleanItem = payload.getString("itemName").take(120)
                    val nextAmount = payload.getDouble("amount")
                    val delta = payload.optDouble("delta", 0.0)
                    val cleanNote = payload.optString("note").ifBlank { null }?.take(160)
                    storesRef.document(storeId).collection("sales").document(saleId)
                        .update(
                            mapOf(
                                "itemName" to cleanItem,
                                "amount" to nextAmount,
                                "note" to cleanNote
                            )
                        ).await()
                    if (shiftId != "owner_shift" && delta != 0.0) {
                        runCatching {
                            storesRef.document(storeId).collection("shifts").document(shiftId)
                                .update("totalSales", FieldValue.increment(delta)).await()
                        }
                    }
                    LocalDemoMemory.markSaleSynced(storeId, saleId)
                }
                "SALE_DELETE" -> {
                    val saleId = payload.getString("saleId")
                    val shiftId = payload.optString("shiftId").ifBlank { "owner_shift" }
                    val amount = payload.optDouble("amount", 0.0)
                    storesRef.document(storeId).collection("sales").document(saleId).delete().await()
                    if (shiftId != "owner_shift" && amount > 0.0) {
                        runCatching {
                            storesRef.document(storeId).collection("shifts").document(shiftId)
                                .update(
                                    mapOf(
                                        "totalSales" to FieldValue.increment(-amount),
                                        "saleCount" to FieldValue.increment(-1)
                                    )
                                ).await()
                        }
                    }
                }
            }
            LocalDemoMemory.removePendingOp(op.id)
            flushed++
        }
        flushed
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
        val safeItemName = itemName.trim().ifBlank { "Venta rápida" }.take(120)
        val safeShiftId = shiftId.trim().ifBlank { "owner_shift" }.take(128)
        val safeEmpId = employeeId.trim().ifBlank { currentUserUidOrFallback() }.take(128)
        val safeEmpName = employeeName.trim().ifBlank { "Dueño" }.take(80)
        val safeRawVoice = rawVoiceText.trim().ifBlank { safeItemName }.take(240)
        require(amount > 0.0 && amount < 100000.0) { "El monto debe ser mayor a 0 y menor a S/ 100,000." }

        val saveLocalOffline = { queueSync: Boolean, forcedId: String? ->
            val created = LocalDemoMemory.recordSale(
                storeId = storeId,
                shiftId = safeShiftId,
                employeeId = safeEmpId,
                employeeName = safeEmpName,
                rawVoiceText = safeRawVoice,
                itemName = safeItemName,
                amount = amount,
                barcode = barcode?.trim()?.ifBlank { null }?.take(64),
                note = note?.trim()?.ifBlank { null }?.take(160),
                pendingSync = queueSync,
                id = forcedId
            )
            if (queueSync) {
                LocalDemoMemory.enqueuePendingOp(
                    type = "SALE",
                    storeId = storeId,
                    payload = org.json.JSONObject().apply {
                        put("saleId", created.id)
                        put("shiftId", safeShiftId)
                        put("employeeId", safeEmpId)
                        put("employeeName", safeEmpName)
                        put("rawVoiceText", safeRawVoice)
                        put("itemName", safeItemName)
                        put("amount", amount)
                        put("barcode", barcode.orEmpty())
                        put("note", note.orEmpty())
                    }
                )
            }
        }

        if (isUsingPlaceholderFirebase()) {
            saveLocalOffline(false, null)
            return@runCatching
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            saveLocalOffline(true, null)
            return@runCatching
        }

        val saleRef = storesRef.document(storeId).collection("sales").document()
        val shiftRef = storesRef.document(storeId).collection("shifts").document(safeShiftId)
        try {
            saleRef.set(
                mapOf(
                    "rawVoiceText" to safeRawVoice,
                    "itemName" to safeItemName,
                    "amount" to amount,
                    "employeeId" to safeEmpId,
                    "employeeName" to safeEmpName,
                    "shiftId" to safeShiftId,
                    "barcode" to barcode?.trim()?.ifBlank { null }?.take(64),
                    "note" to note?.trim()?.ifBlank { null }?.take(160),
                    "createdAt" to FieldValue.serverTimestamp()
                )
            ).await()
            saveLocalOffline(false, saleRef.id)
            if (safeShiftId != "owner_shift") {
                runCatching {
                    shiftRef.update(
                        mapOf(
                            "totalSales" to FieldValue.increment(amount),
                            "saleCount" to FieldValue.increment(1)
                        )
                    ).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                saveLocalOffline(true, saleRef.id)
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("Sin permisos en Firestore para guardar la venta. Verifica tu sesión o licencia.")
                }
                throw err
            }
        }
    }

    suspend fun recordExpense(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        description: String,
        amount: Double,
        category: String,
        paymentSource: String,
        isOwner: Boolean,
        note: String? = null,
        rawVoiceText: String? = null
    ): Result<Unit> = runCatching {
        val cleanDesc = description.trim().take(160)
        val cleanCat = ExpenseCategory.fromLabel(category).label
        val cleanSource = ExpensePaymentSource.fromValue(paymentSource).value
        val safeShiftId = shiftId.trim().ifBlank { "owner_shift" }.take(128)
        val safeEmpId = employeeId.trim().ifBlank { currentUserUidOrFallback() }.take(128)
        val safeEmpName = employeeName.trim().ifBlank { if (isOwner) "Dueño" else "Colaborador" }.take(80)
        val safeNote = note?.trim()?.ifBlank { null }?.take(160)
        val safeRawVoice = rawVoiceText?.trim()?.ifBlank { null }?.take(240)
        require(cleanDesc.isNotBlank()) { "Ingresa el detalle del egreso." }
        require(amount > 0.0 && amount < 1000000.0) { "El monto del egreso debe ser mayor a 0 y menor a S/ 1,000,000." }
        if (!isOwner && cleanCat == ExpenseCategory.PERSONAL.label) {
            throw SecurityException("Solo el dueño puede registrar egresos de Personal.")
        }

        val saveLocalOffline = { queueSync: Boolean, forcedId: String? ->
            val created = LocalDemoMemory.recordExpense(
                storeId = storeId,
                shiftId = safeShiftId,
                employeeId = safeEmpId,
                employeeName = safeEmpName,
                description = cleanDesc,
                amount = amount,
                category = cleanCat,
                paymentSource = cleanSource,
                note = safeNote,
                rawVoiceText = safeRawVoice,
                pendingSync = queueSync,
                id = forcedId
            )
            if (queueSync) {
                LocalDemoMemory.enqueuePendingOp(
                    type = "EXPENSE",
                    storeId = storeId,
                    payload = org.json.JSONObject().apply {
                        put("expenseId", created.id)
                        put("shiftId", safeShiftId)
                        put("employeeId", safeEmpId)
                        put("employeeName", safeEmpName)
                        put("description", cleanDesc)
                        put("amount", amount)
                        put("category", cleanCat)
                        put("paymentSource", cleanSource)
                        put("note", safeNote.orEmpty())
                        put("rawVoiceText", safeRawVoice.orEmpty())
                    }
                )
            }
        }

        if (isUsingPlaceholderFirebase()) {
            saveLocalOffline(false, null)
            return@runCatching
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            saveLocalOffline(true, null)
            return@runCatching
        }

        val expenseRef = storesRef.document(storeId).collection("expenses").document()
        val shiftRef = storesRef.document(storeId).collection("shifts").document(safeShiftId)
        try {
            expenseRef.set(
                mapOf(
                    "description" to cleanDesc,
                    "amount" to amount,
                    "category" to cleanCat,
                    "paymentSource" to cleanSource,
                    "employeeId" to safeEmpId,
                    "employeeName" to safeEmpName,
                    "shiftId" to safeShiftId,
                    "note" to safeNote,
                    "rawVoiceText" to safeRawVoice,
                    "createdAt" to FieldValue.serverTimestamp()
                )
            ).await()
            saveLocalOffline(false, expenseRef.id)
            if (safeShiftId != "owner_shift") {
                runCatching {
                    shiftRef.update(
                        mapOf(
                            "totalExpenses" to FieldValue.increment(amount),
                            "expenseCount" to FieldValue.increment(1)
                        )
                    ).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                saveLocalOffline(true, expenseRef.id)
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("No tienes permisos en Firestore para guardar egresos o el negocio está bloqueado.")
                }
                throw err
            }
        }
    }

    suspend fun updateSale(
        storeId: String,
        sale: Sale,
        itemName: String,
        amount: Double,
        note: String?,
        isOwner: Boolean
    ): Result<Unit> = runCatching {
        if (!isOwner) {
            throw SecurityException("Solo el dueño puede editar ingresos.")
        }
        val cleanItem = itemName.trim().take(120)
        val cleanNote = note?.trim()?.ifBlank { null }?.take(160)
        require(cleanItem.isNotBlank()) { "Ingresa el concepto o producto del ingreso." }
        require(amount > 0.0 && amount < 100000.0) { "El monto debe ser mayor a 0 y menor a S/ 100,000." }

        val delta = LocalDemoMemory.updateSale(
            storeId = storeId,
            saleId = sale.id,
            itemName = cleanItem,
            amount = amount,
            note = cleanNote,
            pendingSync = !isUsingPlaceholderFirebase() && (!isDeviceOnline() || auth.currentUser == null || sale.pendingSync)
        )

        if (isUsingPlaceholderFirebase() || sale.pendingSync) {
            return@runCatching
        }

        val queueUpdate = {
            LocalDemoMemory.enqueuePendingOp(
                type = "SALE_UPDATE",
                storeId = storeId,
                payload = org.json.JSONObject().apply {
                    put("saleId", sale.id)
                    put("shiftId", sale.shiftId.ifBlank { "owner_shift" })
                    put("itemName", cleanItem)
                    put("amount", amount)
                    put("delta", delta)
                    put("note", cleanNote.orEmpty())
                }
            )
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            queueUpdate()
            return@runCatching
        }

        try {
            storesRef.document(storeId).collection("sales").document(sale.id)
                .update(
                    mapOf(
                        "itemName" to cleanItem,
                        "amount" to amount,
                        "note" to cleanNote
                    )
                ).await()
            if (sale.shiftId.isNotBlank() && sale.shiftId != "owner_shift" && delta != 0.0) {
                runCatching {
                    storesRef.document(storeId).collection("shifts").document(sale.shiftId)
                        .update("totalSales", FieldValue.increment(delta)).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                queueUpdate()
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("Solo el dueño puede editar ingresos en Firestore.")
                }
                throw err
            }
        }
    }

    suspend fun deleteSale(
        storeId: String,
        sale: Sale,
        isOwner: Boolean
    ): Result<Unit> = runCatching {
        if (!isOwner) {
            throw SecurityException("Solo el dueño puede eliminar ingresos.")
        }
        val wasPendingOnly = sale.pendingSync
        LocalDemoMemory.deleteSale(storeId, sale.id)
        if (isUsingPlaceholderFirebase() || wasPendingOnly) {
            return@runCatching
        }

        val queueDelete = {
            LocalDemoMemory.enqueuePendingOp(
                type = "SALE_DELETE",
                storeId = storeId,
                payload = org.json.JSONObject().apply {
                    put("saleId", sale.id)
                    put("shiftId", sale.shiftId.ifBlank { "owner_shift" })
                    put("amount", sale.amount)
                }
            )
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            queueDelete()
            return@runCatching
        }

        try {
            storesRef.document(storeId).collection("sales").document(sale.id).delete().await()
            if (sale.shiftId.isNotBlank() && sale.shiftId != "owner_shift") {
                runCatching {
                    storesRef.document(storeId).collection("shifts").document(sale.shiftId)
                        .update(
                            mapOf(
                                "totalSales" to FieldValue.increment(-sale.amount),
                                "saleCount" to FieldValue.increment(-1)
                            )
                        ).await()
                }
            }
        } catch (err: Exception) {
            if (isNetworkError(err)) {
                queueDelete()
            } else {
                val msg = err.message.orEmpty()
                if (msg.contains("PERMISSION_DENIED", ignoreCase = true)) {
                    throw SecurityException("Solo el dueño puede eliminar ingresos en Firestore.")
                }
                throw err
            }
        }
    }

    suspend fun deleteExpense(storeId: String, expense: Expense): Result<Unit> = runCatching {
        LocalDemoMemory.deleteExpense(storeId, expense.id)
        if (isUsingPlaceholderFirebase() || expense.pendingSync || !isDeviceOnline() || auth.currentUser == null) {
            return@runCatching
        }
        storesRef.document(storeId).collection("expenses").document(expense.id).delete().await()
    }

    suspend fun closeShift(
        storeId: String,
        shiftId: String,
        sentWhatsapp: Boolean,
        closedWithoutWhatsapp: Boolean = false
    ): Result<Unit> = runCatching {
        LocalDemoMemory.closeShift(storeId, shiftId, sentWhatsapp, closedWithoutWhatsapp)
        if (isUsingPlaceholderFirebase() || shiftId == "owner_shift") return@runCatching
        if (!isDeviceOnline() || auth.currentUser == null) {
            LocalDemoMemory.enqueuePendingOp(
                type = "CLOSE_SHIFT",
                storeId = storeId,
                payload = org.json.JSONObject().apply {
                    put("shiftId", shiftId)
                    put("sentWhatsapp", sentWhatsapp)
                    put("closedWithoutWhatsapp", closedWithoutWhatsapp)
                }
            )
            return@runCatching
        }
        storesRef.document(storeId).collection("shifts").document(shiftId)
            .set(
                mapOf(
                    "closedAt" to FieldValue.serverTimestamp(),
                    "sentWhatsapp" to sentWhatsapp,
                    "closedWithoutWhatsapp" to closedWithoutWhatsapp
                ),
                SetOptions.merge()
            ).await()
    }

    suspend fun verifyOwnerPin(storeId: String, plainPin: String): Boolean {
        if (isUsingPlaceholderFirebase() || !isDeviceOnline()) {
            val store = LocalDemoMemory.findStore(storeId) ?: return false
            return PinHasher.verifyPin(plainPin, store.pinHash)
        }
        return runCatching {
            val snap = storesRef.document(storeId).get().await()
            val hash = snap.getString("pinHash") ?: LocalDemoMemory.findStore(storeId)?.pinHash ?: return false
            PinHasher.verifyPin(plainPin, hash)
        }.getOrElse {
            val cached = LocalDemoMemory.findStore(storeId) ?: return false
            PinHasher.verifyPin(plainPin, cached.pinHash)
        }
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
        val updated = storesRef.document(storeId).get().await().toObject(Store::class.java)?.copy(id = storeId)
        if (updated != null) LocalDemoMemory.cacheStoreSnapshot(updated)
        updated
    }

    fun observeStoreCatalog(storeId: String): Flow<List<CatalogItem>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.catalogFlow(storeId)
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.catalogFlow(storeId).collect { trySend(it) }
            }
            val reg = storesRef.document(storeId).collection("catalog")
                .addSnapshotListener { snap, _ ->
                    if (snap != null) {
                        val list = snap.documents.mapNotNull { it.toObject(CatalogItem::class.java)?.copy(id = it.id) }
                        LocalDemoMemory.mergeRemoteCatalog(storeId, list)
                    }
                }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
        }
    }

    fun observeStoreShifts(storeId: String): Flow<List<Shift>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.shiftsFlow(storeId)
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.shiftsFlow(storeId).collect { trySend(it) }
            }
            val reg = storesRef.document(storeId).collection("shifts")
                .orderBy("openedAt", Query.Direction.DESCENDING)
                .limit(100)
                .addSnapshotListener { snap, _ ->
                    if (snap != null) {
                        val list = snap.documents.mapNotNull { it.toObject(Shift::class.java)?.copy(id = it.id) }
                        LocalDemoMemory.mergeRemoteShifts(storeId, list)
                    }
                }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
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
        val safeId = normalizedKey.replace(Regex("[^a-z0-9]+"), "_").trim('_').ifBlank { "prod_\${System.currentTimeMillis()}" }
        val docId = itemId?.takeIf { it.isNotBlank() && it.matches(Regex("^[a-zA-Z0-9_\\\\-]+$")) } ?: safeId

        val saveLocal = { queueSync: Boolean ->
            LocalDemoMemory.saveProduct(
                storeId = storeId,
                name = name.trim(),
                normalizedKey = normalizedKey,
                barcode = barcode.trim(),
                referencePrice = referencePrice,
                note = note?.trim()?.ifBlank { null },
                trackStock = trackStock,
                stock = stock.coerceAtLeast(0),
                itemId = docId,
                photoBase64 = photoBase64,
                pendingSync = queueSync
            )
            if (queueSync) {
                LocalDemoMemory.enqueuePendingOp(
                    type = "CATALOG_SAVE",
                    storeId = storeId,
                    payload = org.json.JSONObject().apply {
                        put("docId", docId)
                        put("name", name.trim())
                        put("normalizedKey", normalizedKey)
                        put("barcode", barcode.trim())
                        put("referencePrice", referencePrice)
                        put("note", note?.trim().orEmpty())
                        put("trackStock", trackStock)
                        put("stock", if (trackStock) stock.coerceAtLeast(0) else 0)
                        put("photoBase64", photoBase64.orEmpty())
                    }
                )
            }
        }

        if (isUsingPlaceholderFirebase()) {
            saveLocal(false)
            return@runCatching
        }

        if (!isDeviceOnline() || auth.currentUser == null) {
            saveLocal(true)
            return@runCatching
        }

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
        try {
            storesRef.document(storeId).collection("catalog").document(docId)
                .set(payload, SetOptions.merge()).await()
            saveLocal(false)
        } catch (err: Exception) {
            if (isNetworkError(err)) saveLocal(true) else throw err
        }
    }

    suspend fun deleteCatalogProduct(storeId: String, itemId: String): Result<Unit> = runCatching {
        LocalDemoMemory.deleteProduct(storeId, itemId)
        if (isUsingPlaceholderFirebase() || !isDeviceOnline() || auth.currentUser == null) return@runCatching
        storesRef.document(storeId).collection("catalog").document(itemId).delete().await()
    }

    suspend fun setProductStock(storeId: String, itemId: String, newStock: Int): Result<Unit> = runCatching {
        val safeStock = newStock.coerceIn(0, 999999)
        LocalDemoMemory.setStock(storeId, itemId, safeStock)
        if (isUsingPlaceholderFirebase() || !isDeviceOnline() || auth.currentUser == null) return@runCatching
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
        LocalDemoMemory.adjustStock(storeId, itemId, delta)
        if (isUsingPlaceholderFirebase() || !isDeviceOnline() || auth.currentUser == null) return@runCatching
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
        observeStoreSales(storeId).map { list -> list.filter { it.shiftId == shiftId } }

    fun observeStoreSales(storeId: String): Flow<List<Sale>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.salesFlow(storeId)
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.salesFlow(storeId).collect { trySend(it) }
            }
            val reg = storesRef.document(storeId).collection("sales")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(200)
                .addSnapshotListener { snap, _ ->
                    if (snap != null) {
                        val list = snap.documents.mapNotNull { it.toObject(Sale::class.java)?.copy(id = it.id) }
                        LocalDemoMemory.mergeRemoteSales(storeId, list)
                    }
                }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
        }
    }

    fun observeStoreExpenses(
        storeId: String,
        isOwner: Boolean,
        employeeId: String = ""
    ): Flow<List<Expense>> {
        if (isUsingPlaceholderFirebase()) {
            return LocalDemoMemory.expensesFlow(storeId).map { list ->
                if (isOwner) list else list.filter { it.employeeId == employeeId && it.category != ExpenseCategory.PERSONAL.label }
            }
        }
        return callbackFlow {
            val forwardJob = launch {
                LocalDemoMemory.expensesFlow(storeId).collect { list ->
                    val filtered = if (isOwner) list else list.filter { it.employeeId == employeeId && it.category != ExpenseCategory.PERSONAL.label }
                    trySend(filtered)
                }
            }
            val query: Query = if (isOwner) {
                storesRef.document(storeId).collection("expenses")
                    .orderBy("createdAt", Query.Direction.DESCENDING)
                    .limit(200)
            } else {
                // Coincide exactamente con firestore.rules (staff solo lista sus egresos no-Personal)
                storesRef.document(storeId).collection("expenses")
                    .whereEqualTo("employeeId", employeeId)
                    .whereIn("category", listOf("Mercadería", "Servicios", "Otros"))
            }
            val reg = query.addSnapshotListener { snap, _ ->
                if (snap != null) {
                    val list = snap.documents
                        .mapNotNull { it.toObject(Expense::class.java)?.copy(id = it.id) }
                        .sortedByDescending { it.createdAt?.seconds ?: 0L }
                    LocalDemoMemory.mergeRemoteExpenses(storeId, list)
                }
            }
            awaitClose {
                forwardJob.cancel()
                reg.remove()
            }
        }
    }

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
        val cached = LocalDemoMemory.getEmployees(storeId)
        if (cached.isNotEmpty() || isUsingPlaceholderFirebase()) {
            trySend(cached)
        }
        if (isUsingPlaceholderFirebase()) {
            awaitClose {}
            return@callbackFlow
        }
        val reg = storesRef.document(storeId).collection("employees")
            .addSnapshotListener { snap, _ ->
                if (snap != null) {
                    val list = snap.documents
                        .mapNotNull { it.toObject(Employee::class.java)?.copy(id = it.id) }
                        .sortedByDescending { it.createdAt?.seconds ?: Long.MAX_VALUE }
                    LocalDemoMemory.cacheEmployeesSnapshot(storeId, list)
                    trySend(list)
                }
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
            error("Ya existe un colaborador llamado '\$cleanName'. Edítalo si deseas cambiar su PIN o cargo.")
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
        LocalDemoMemory.upsertCachedEmployee(storeId, emp)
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
                error("Ya existe otro colaborador llamado '\$cleanName'.")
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

        val newPinHash = if (cleanPin.isNotEmpty()) PinHasher.hashPin(cleanPin) else null
        val empUpdate = mutableMapOf<String, Any>(
            "name" to cleanName,
            "role" to cleanRole,
            "staffUid" to targetUid,
            "staffEmail" to targetEmail,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (newPinHash != null) {
            empUpdate["pinHash"] = newPinHash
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
        LocalDemoMemory.updateEmployee(storeId, employee.id, cleanName, cleanRole, newPinHash)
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
        LocalDemoMemory.setEmployeeActive(storeId, employee.id, active)
    }

    /**
     * Elimina el acceso y ficha del colaborador SIN borrar sus ventas, egresos ni turnos pasados.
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
        LocalDemoMemory.deleteEmployee(storeId, employee.id)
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
        var fallbackReg: ListenerRegistration? = null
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
        if (isUsingPlaceholderFirebase() || !isDeviceOnline()) {
            return TrialConfig(trialCap = 100, registeredTrialCount = LocalDemoMemory.listStores("free_trial").size)
        }
        val snap = runCatching { trialConfigRef.get().await() }.getOrNull()
        return TrialConfig(
            trialCap = (snap?.getLong("trialCap") ?: 100L).toInt(),
            registeredTrialCount = (snap?.getLong("registeredTrialCount") ?: 0L).toInt(),
            supportWhatsapp = snap?.getString("supportWhatsapp") ?: "51987654321"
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
        for (sub in listOf("employees", "staff", "shifts", "sales", "expenses", "catalog")) {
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
        LocalDemoMemory.deleteStore(store.id)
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
            for (sub in listOf("employees", "staff", "shifts", "sales", "expenses", "catalog")) {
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
        LocalDemoMemory.clearAllStores()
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

data class PendingSyncOp(
    val id: String,
    val type: String,
    val storeId: String,
    val payloadJson: String,
    val createdAtMs: Long
)

/**
 * Persistencia offline local + cola de sincronización en SharedPreferences (org.json).
 * Permite iniciar sesión por PIN sin internet, registrar ventas/egresos/turnos offline y sincronizarlos al recuperar señal.
 */
object LocalDemoMemory {
    private const val PREFS_NAME = "vozcaja_offline_db_v2"
    private const val KEY_JSON = "db_snapshot"
    private const val KEY_LAST_EMAIL = "last_owner_email"
    private const val KEY_PENDING_OPS = "pending_sync_ops"

    private var prefs: android.content.SharedPreferences? = null
    private val stores = mutableListOf<Store>()
    private val employees = mutableMapOf<String, MutableList<Employee>>()
    private val salesByStore = mutableMapOf<String, MutableStateFlow<List<Sale>>>()
    private val expensesByStore = mutableMapOf<String, MutableStateFlow<List<Expense>>>()
    private val catalogByStore = mutableMapOf<String, MutableStateFlow<List<CatalogItem>>>()
    private val shiftsByStore = mutableMapOf<String, MutableStateFlow<List<Shift>>>()
    private val pendingOps = mutableListOf<PendingSyncOp>()
    private val pendingCountByStore = MutableStateFlow<Map<String, Int>>(emptyMap())

    fun init(context: Context) {
        if (prefs != null) return
        prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        loadFromPrefs()
    }

    fun getLastOwnerEmail(): String = prefs?.getString(KEY_LAST_EMAIL, "").orEmpty()

    fun saveLastOwnerEmail(email: String) {
        prefs?.edit()?.putString(KEY_LAST_EMAIL, email.trim().lowercase(Locale.US))?.apply()
    }

    fun pendingCountFlow(): StateFlow<Map<String, Int>> = pendingCountByStore

    fun pendingOpsFor(storeId: String): List<PendingSyncOp> =
        pendingOps.filter { it.storeId == storeId }.sortedBy { it.createdAtMs }

    fun enqueuePendingOp(type: String, storeId: String, payload: org.json.JSONObject) {
        pendingOps.add(
            PendingSyncOp(
                id = "op_\${System.currentTimeMillis()}_\${Random.nextInt(100, 999)}",
                type = type,
                storeId = storeId,
                payloadJson = payload.toString(),
                createdAtMs = System.currentTimeMillis()
            )
        )
        refreshPendingCounts()
        persistPendingOps()
    }

    fun removePendingOp(opId: String) {
        pendingOps.removeAll { it.id == opId }
        refreshPendingCounts()
        persistPendingOps()
    }

    fun removePendingOpsForField(storeId: String, field: String, value: String) {
        pendingOps.removeAll { op ->
            if (op.storeId != storeId) false
            else runCatching { org.json.JSONObject(op.payloadJson).optString(field) == value }.getOrDefault(false)
        }
        refreshPendingCounts()
        persistPendingOps()
    }

    private fun refreshPendingCounts() {
        pendingCountByStore.value = pendingOps.groupingBy { it.storeId }.eachCount()
    }

    fun findStore(storeId: String): Store? = stores.firstOrNull { it.id == storeId }

    fun cacheStoreSnapshot(store: Store) {
        val idx = stores.indexOfFirst { it.id == store.id }
        if (idx >= 0) stores[idx] = store else stores.add(0, store)
        persistToPrefs()
    }

    fun cacheEmployeesSnapshot(storeId: String, list: List<Employee>) {
        employees[storeId] = list.toMutableList()
        persistToPrefs()
    }

    fun upsertCachedEmployee(storeId: String, emp: Employee) {
        val list = employees.getOrPut(storeId) { mutableListOf() }
        val idx = list.indexOfFirst { it.id == emp.id }
        if (idx >= 0) list[idx] = emp else list.add(0, emp)
        persistToPrefs()
    }

    fun upsertCachedShift(storeId: String, shift: Shift) {
        val flow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val current = flow.value.toMutableList()
        val idx = current.indexOfFirst { it.id == shift.id }
        if (idx >= 0) current[idx] = shift else current.add(0, shift)
        flow.value = current
        persistToPrefs()
    }

    fun mergeRemoteSales(storeId: String, remote: List<Sale>) {
        val flow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun mergeRemoteExpenses(storeId: String, remote: List<Expense>) {
        val flow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun mergeRemoteCatalog(storeId: String, remote: List<CatalogItem>) {
        val flow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun mergeRemoteShifts(storeId: String, remote: List<Shift>) {
        val flow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val remoteIds = remote.map { it.id }.toSet()
        val pendingOnly = flow.value.filter { it.pendingSync && it.id !in remoteIds }
        flow.value = pendingOnly + remote
        persistToPrefs()
    }

    fun markSaleSynced(storeId: String, saleId: String) {
        val flow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        flow.value = flow.value.map { if (it.id == saleId) it.copy(pendingSync = false) else it }
        persistToPrefs()
    }

    fun markExpenseSynced(storeId: String, expenseId: String) {
        val flow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        flow.value = flow.value.map { if (it.id == expenseId) it.copy(pendingSync = false) else it }
        persistToPrefs()
    }

    fun markShiftSynced(storeId: String, shiftId: String) {
        val flow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        flow.value = flow.value.map { if (it.id == shiftId) it.copy(pendingSync = false) else it }
        persistToPrefs()
    }

    fun salesFlow(storeId: String): StateFlow<List<Sale>> =
        salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun expensesFlow(storeId: String): StateFlow<List<Expense>> =
        expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun catalogFlow(storeId: String): StateFlow<List<CatalogItem>> =
        catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun shiftsFlow(storeId: String): StateFlow<List<Shift>> =
        shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }

    fun recordSale(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        rawVoiceText: String,
        itemName: String,
        amount: Double,
        barcode: String? = null,
        note: String? = null,
        pendingSync: Boolean = false,
        id: String? = null
    ): Sale {
        val now = Timestamp.now()
        val sFlow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val resolvedId = id?.takeIf { it.isNotBlank() }
            ?: "sale_\${System.currentTimeMillis()}_\${Random.nextInt(100, 999)}"
        val sale = Sale(
            id = resolvedId,
            rawVoiceText = rawVoiceText,
            itemName = itemName,
            amount = amount,
            employeeId = employeeId,
            employeeName = employeeName,
            shiftId = shiftId,
            barcode = barcode,
            note = note,
            createdAt = now,
            pendingSync = pendingSync
        )
        sFlow.value = listOf(sale) + sFlow.value.filterNot { it.id == resolvedId }

        val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val existingShift = shFlow.value.firstOrNull { it.id == shiftId }
        if (existingShift != null) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) it.copy(totalSales = it.totalSales + amount, saleCount = it.saleCount + 1) else it
            }
        } else if (shiftId != "owner_shift") {
            shFlow.value = listOf(
                Shift(
                    id = shiftId,
                    employeeId = employeeId,
                    employeeName = employeeName,
                    openedAt = now,
                    totalSales = amount,
                    saleCount = 1,
                    pendingSync = pendingSync
                )
            ) + shFlow.value
        }

        val norm = Normalizer.normalize(itemName.trim().lowercase(Locale("es", "PE")), Normalizer.Form.NFD)
            .replace(Regex("\\\\p{InCombiningDiacriticalMarks}+"), "")
            .trim()
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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

    fun recordExpense(
        storeId: String,
        shiftId: String,
        employeeId: String,
        employeeName: String,
        description: String,
        amount: Double,
        category: String,
        paymentSource: String,
        note: String? = null,
        rawVoiceText: String? = null,
        pendingSync: Boolean = false,
        id: String? = null
    ): Expense {
        val now = Timestamp.now()
        val eFlow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val resolvedId = id?.takeIf { it.isNotBlank() }
            ?: "exp_\${System.currentTimeMillis()}_\${Random.nextInt(100, 999)}"
        val exp = Expense(
            id = resolvedId,
            description = description,
            amount = amount,
            category = category,
            paymentSource = paymentSource,
            employeeId = employeeId,
            employeeName = employeeName,
            shiftId = shiftId,
            note = note,
            rawVoiceText = rawVoiceText,
            createdAt = now,
            pendingSync = pendingSync
        )
        eFlow.value = listOf(exp) + eFlow.value.filterNot { it.id == resolvedId }

        val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val existingShift = shFlow.value.firstOrNull { it.id == shiftId }
        if (existingShift != null) {
            shFlow.value = shFlow.value.map {
                if (it.id == shiftId) it.copy(totalExpenses = it.totalExpenses + amount, expenseCount = it.expenseCount + 1) else it
            }
        }

        persistToPrefs()
        return exp
    }

    fun updateSale(
        storeId: String,
        saleId: String,
        itemName: String,
        amount: Double,
        note: String?,
        pendingSync: Boolean = false
    ): Double {
        val sFlow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val existing = sFlow.value.firstOrNull { it.id == saleId } ?: return 0.0
        val delta = amount - existing.amount
        sFlow.value = sFlow.value.map {
            if (it.id == saleId) {
                it.copy(
                    itemName = itemName,
                    amount = amount,
                    note = note,
                    pendingSync = it.pendingSync || pendingSync
                )
            } else {
                it
            }
        }

        if (existing.shiftId != "owner_shift" && delta != 0.0) {
            val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
            shFlow.value = shFlow.value.map {
                if (it.id == existing.shiftId) {
                    it.copy(totalSales = (it.totalSales + delta).coerceAtLeast(0.0))
                } else {
                    it
                }
            }
        }

        // Si había una operación SALE pendiente offline con ese saleId, actualizar sus datos en cola
        for (idx in pendingOps.indices) {
            val op = pendingOps[idx]
            if (op.storeId == storeId && op.type == "SALE") {
                val obj = runCatching { org.json.JSONObject(op.payloadJson) }.getOrNull()
                if (obj?.optString("saleId") == saleId) {
                    obj.put("itemName", itemName)
                    obj.put("amount", amount)
                    obj.put("note", note.orEmpty())
                    pendingOps[idx] = op.copy(payloadJson = obj.toString())
                }
            }
        }
        persistPendingOps()
        persistToPrefs()
        return delta
    }

    fun deleteSale(storeId: String, saleId: String) {
        val sFlow = salesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val target = sFlow.value.firstOrNull { it.id == saleId }
        sFlow.value = sFlow.value.filterNot { it.id == saleId }
        if (target != null && target.shiftId != "owner_shift") {
            val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
            shFlow.value = shFlow.value.map {
                if (it.id == target.shiftId) {
                    it.copy(
                        totalSales = (it.totalSales - target.amount).coerceAtLeast(0.0),
                        saleCount = (it.saleCount - 1).coerceAtLeast(0)
                    )
                } else {
                    it
                }
            }
        }
        removePendingOpsForField(storeId, "saleId", saleId)
        persistToPrefs()
    }

    fun deleteExpense(storeId: String, expenseId: String) {
        val eFlow = expensesByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        eFlow.value = eFlow.value.filterNot { it.id == expenseId }
        persistToPrefs()
    }

    fun closeShift(storeId: String, shiftId: String, sentWhatsapp: Boolean, closedWithoutWhatsapp: Boolean) {
        val shFlow = shiftsByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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
        photoBase64: String? = null,
        pendingSync: Boolean = false
    ) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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
                        updatedAt = now,
                        pendingSync = pendingSync
                    )
                } else {
                    it
                }
            }
        } else {
            listOf(
                CatalogItem(
                    id = itemId?.takeIf { it.isNotBlank() } ?: "cat_\${System.currentTimeMillis()}",
                    name = name,
                    normalizedKey = normalizedKey,
                    barcode = barcode,
                    referencePrice = referencePrice,
                    note = note,
                    trackStock = trackStock,
                    stock = if (trackStock) stock else 0,
                    lowStockThreshold = 3,
                    photoBase64 = photoBase64?.ifBlank { null },
                    salesCount = 0,
                    totalRevenue = 0.0,
                    updatedAt = now,
                    pendingSync = pendingSync
                )
            ) + cFlow.value
        }
        persistToPrefs()
    }

    fun deleteProduct(storeId: String, itemId: String) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        cFlow.value = cFlow.value.filterNot { it.id == itemId }
        persistToPrefs()
    }

    fun setStock(storeId: String, itemId: String, newStock: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
        val now = Timestamp.now()
        val safe = newStock.coerceIn(0, 999999)
        cFlow.value = cFlow.value.map {
            if (it.id == itemId) it.copy(trackStock = true, stock = safe, updatedAt = now) else it
        }
        persistToPrefs()
    }

    fun adjustStock(storeId: String, itemId: String, delta: Int) {
        val cFlow = catalogByStore.getOrPut(storeId) { MutableStateFlow(emptyList()) }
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

    fun loginOwnerOffline(email: String, pin: String): Store {
        val store = stores.firstOrNull { it.ownerEmail.equals(email, ignoreCase = true) }
            ?: error("Sin internet y sin sesión guardada previamente para \$email en este teléfono. Conéctate una vez para iniciar sesión.")
        if (!PinHasher.verifyPin(pin, store.pinHash)) {
            throw SecurityException("PIN de negocio incorrecto (modo sin internet).")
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
        expensesByStore.remove(storeId)
        catalogByStore.remove(storeId)
        shiftsByStore.remove(storeId)
        pendingOps.removeAll { it.storeId == storeId }
        refreshPendingCounts()
        persistToPrefs()
        persistPendingOps()
    }

    fun clearAllStores(): Int {
        val count = stores.size
        stores.clear()
        employees.clear()
        salesByStore.clear()
        expensesByStore.clear()
        catalogByStore.clear()
        shiftsByStore.clear()
        pendingOps.clear()
        refreshPendingCounts()
        persistToPrefs()
        persistPendingOps()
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
        employees[storeId]?.removeAll { it.id == empId }
        persistToPrefs()
    }

    fun loginEmployee(
        storeCodeRaw: String,
        employeeName: String,
        plainPin: String,
        queueOfflineOp: Boolean = false
    ): Pair<Store, Shift> {
        val store = stores.firstOrNull { it.code.equals(storeCodeRaw.trim(), ignoreCase = true) }
            ?: error("Sin internet o código no guardado aún en este dispositivo. Conéctate la primera vez.")
        if (!store.canOperate) return Pair(store, Shift())
        val normTarget = PinHasher.normalizeStaffName(employeeName)
        val emp = employees[store.id]?.firstOrNull {
            it.active && PinHasher.normalizeStaffName(it.name) == normTarget
        } ?: error("Colaborador no encontrado o deshabilitado en este dispositivo.")
        if (!PinHasher.verifyPin(plainPin, emp.pinHash)) {
            throw SecurityException("PIN de colaborador incorrecto.")
        }
        val shift = Shift(
            id = "shift_\${System.currentTimeMillis()}_\${Random.nextInt(100, 999)}",
            employeeId = emp.id,
            employeeName = emp.name,
            openedAt = Timestamp.now(),
            pendingSync = queueOfflineOp
        )
        val shFlow = shiftsByStore.getOrPut(store.id) { MutableStateFlow(emptyList()) }
        shFlow.value = listOf(shift) + shFlow.value
        if (queueOfflineOp) {
            enqueuePendingOp(
                type = "OPEN_SHIFT",
                storeId = store.id,
                payload = org.json.JSONObject().apply {
                    put("shiftId", shift.id)
                    put("employeeId", emp.id)
                    put("employeeName", emp.name)
                }
            )
        }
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
        root.put("version", 2)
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
                    put("staffUid", e.staffUid); put("staffEmail", e.staffEmail)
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
                    put("pendingSync", sl.pendingSync)
                })
            }
            salesObj.put(sid, arr)
        }
        root.put("sales", salesObj)

        val expObj = org.json.JSONObject()
        expensesByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { ex ->
                arr.put(org.json.JSONObject().apply {
                    put("id", ex.id); put("description", ex.description); put("amount", ex.amount)
                    put("category", ex.category); put("paymentSource", ex.paymentSource)
                    put("employeeId", ex.employeeId); put("employeeName", ex.employeeName)
                    put("shiftId", ex.shiftId); put("note", ex.note ?: ""); put("rawVoiceText", ex.rawVoiceText ?: "")
                    put("createdAtMs", ex.createdAt?.toDate()?.time ?: System.currentTimeMillis())
                    put("pendingSync", ex.pendingSync)
                })
            }
            expObj.put(sid, arr)
        }
        root.put("expenses", expObj)

        val shiftsObj = org.json.JSONObject()
        shiftsByStore.filter { storeId.isBlank() || it.key == storeId }.forEach { (sid, flow) ->
            val arr = org.json.JSONArray()
            flow.value.forEach { sh ->
                arr.put(org.json.JSONObject().apply {
                    put("id", sh.id); put("employeeId", sh.employeeId); put("employeeName", sh.employeeName)
                    put("openedAtMs", sh.openedAt?.toDate()?.time ?: 0L)
                    put("closedAtMs", sh.closedAt?.toDate()?.time ?: 0L)
                    put("totalSales", sh.totalSales); put("saleCount", sh.saleCount)
                    put("totalExpenses", sh.totalExpenses); put("expenseCount", sh.expenseCount)
                    put("sentWhatsapp", sh.sentWhatsapp); put("closedWithoutWhatsapp", sh.closedWithoutWhatsapp)
                    put("pendingSync", sh.pendingSync)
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
                    put("pendingSync", c.pendingSync)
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
                    createdAt = Timestamp(Date(o.optLong("createdAtMs", System.currentTimeMillis())))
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
                            active = o.optBoolean("active", true),
                            staffUid = o.optString("staffUid", ""),
                            staffEmail = o.optString("staffEmail", "")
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
                            createdAt = Timestamp(Date(o.optLong("createdAtMs", System.currentTimeMillis()))),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                salesByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
            }
        }
        root.optJSONObject("expenses")?.let { obj ->
            obj.keys().forEach { sid ->
                val arr = obj.getJSONArray(sid)
                val list = mutableListOf<Expense>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    list.add(
                        Expense(
                            id = o.getString("id"),
                            description = o.optString("description"),
                            amount = o.optDouble("amount", 0.0),
                            category = o.optString("category", ExpenseCategory.MERCADERIA.label),
                            paymentSource = o.optString("paymentSource", ExpensePaymentSource.CAJA.value),
                            employeeId = o.optString("employeeId"),
                            employeeName = o.optString("employeeName"),
                            shiftId = o.optString("shiftId"),
                            note = o.optString("note").ifBlank { null },
                            rawVoiceText = o.optString("rawVoiceText").ifBlank { null },
                            createdAt = Timestamp(Date(o.optLong("createdAtMs", System.currentTimeMillis()))),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                expensesByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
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
                            openedAt = if (openMs > 0L) Timestamp(Date(openMs)) else null,
                            closedAt = if (closeMs > 0L) Timestamp(Date(closeMs)) else null,
                            totalSales = o.optDouble("totalSales", 0.0),
                            saleCount = o.optInt("saleCount", 0),
                            totalExpenses = o.optDouble("totalExpenses", 0.0),
                            expenseCount = o.optInt("expenseCount", 0),
                            sentWhatsapp = o.optBoolean("sentWhatsapp", false),
                            closedWithoutWhatsapp = o.optBoolean("closedWithoutWhatsapp", false),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                shiftsByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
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
                            totalRevenue = o.optDouble("totalRevenue", 0.0),
                            pendingSync = o.optBoolean("pendingSync", false)
                        )
                    )
                }
                catalogByStore.getOrPut(sid) { MutableStateFlow(emptyList()) }.value = list
            }
        }
        persistToPrefs()
    }

    fun exportCsvSales(storeId: String): String {
        val sb = StringBuilder("Tipo,Fecha,Detalle,Categoria,Origen,Monto_Soles,Responsable,Codigo\\n")
        val fmt = java.text.SimpleDateFormat("dd/MM/yyyy HH:mm", Locale("es", "PE"))
        val clean = { v: String -> "\\"\${v.replace("\\"", "\\"\\"")}\\"" }
        salesByStore[storeId]?.value.orEmpty().forEach { sl ->
            val date = sl.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            sb.append(clean("INGRESO")).append(",")
                .append(clean(date)).append(",")
                .append(clean(sl.itemName)).append(",")
                .append(clean("Venta")).append(",")
                .append(clean("caja")).append(",")
                .append(String.format(Locale.US, "%.2f", sl.amount)).append(",")
                .append(clean(sl.employeeName)).append(",")
                .append(clean(sl.barcode.orEmpty())).append("\\n")
        }
        expensesByStore[storeId]?.value.orEmpty().forEach { ex ->
            val date = ex.createdAt?.toDate()?.let { fmt.format(it) }.orEmpty()
            sb.append(clean("EGRESO")).append(",")
                .append(clean(date)).append(",")
                .append(clean(ex.description)).append(",")
                .append(clean(ex.category)).append(",")
                .append(clean(ex.paymentSource)).append(",")
                .append(String.format(Locale.US, "-%.2f", ex.amount)).append(",")
                .append(clean(ex.employeeName)).append(",")
                .append(clean("")).append("\\n")
        }
        return sb.toString()
    }

    private fun persistPendingOps() {
        runCatching {
            val arr = org.json.JSONArray()
            pendingOps.forEach { op ->
                arr.put(org.json.JSONObject().apply {
                    put("id", op.id)
                    put("type", op.type)
                    put("storeId", op.storeId)
                    put("payloadJson", op.payloadJson)
                    put("createdAtMs", op.createdAtMs)
                })
            }
            prefs?.edit()?.putString(KEY_PENDING_OPS, arr.toString())?.apply()
        }
    }

    private fun persistToPrefs() {
        runCatching {
            prefs?.edit()?.putString(KEY_JSON, exportBackupJson(""))?.apply()
        }
    }

    private fun loadFromPrefs() {
        prefs?.getString(KEY_JSON, null)?.let { raw ->
            runCatching { restoreBackupJson(raw) }
        }
        prefs?.getString(KEY_PENDING_OPS, null)?.let { opsRaw ->
            runCatching {
                val arr = org.json.JSONArray(opsRaw)
                pendingOps.clear()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    pendingOps.add(
                        PendingSyncOp(
                            id = o.getString("id"),
                            type = o.getString("type"),
                            storeId = o.getString("storeId"),
                            payloadJson = o.getString("payloadJson"),
                            createdAtMs = o.optLong("createdAtMs", System.currentTimeMillis())
                        )
                    )
                }
                refreshPendingCounts()
            }
        }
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
