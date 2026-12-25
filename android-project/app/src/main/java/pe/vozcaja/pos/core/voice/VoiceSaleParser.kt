package pe.vozcaja.pos.core.voice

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

    private val numericTailRegex = Regex("(?:s/\\.?\\s*)?(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)\\s*(?:soles?|sol)?\\s*$", RegexOption.IGNORE_CASE)
    private val numericLeadRegex = Regex("^(?:s/\\.?\\s*)?(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)\\s*(?:soles?|sol)?(?:\\s+(?:en|de|por))?\\s+(.+)$", RegexOption.IGNORE_CASE)
    private val expensePrefixRegex = Regex("^(?:egresos?|gastos?|gast[eé]|pagar|pag[oóu][eé]?|pague|pagu[eé]|compr[aoeé]|salidas?|retiros?)(?:\\s+(?:de|en|por|a))?\\s+", RegexOption.IGNORE_CASE)
    private val expenseKeywordHintRegex = Regex("\\b(?:egreso|gasto|gast[eé]|pagar|pago|pagu[eé]|compra|compr[eé]|sueldo|salario|planilla|personal|alquiler|renta|flete|proveedor|mercader[ií]a|recibo|luz|agua|internet)\\b", RegexOption.IGNORE_CASE)

    private fun parseNumericToken(raw: String): Double? {
        val clean = raw.trim()
        if (Regex("^\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?$").matches(clean)) {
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
        val cleaned = rawInput.trim().replace(Regex("\\s+"), " ")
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
        val cleaned = rawInput.trim().replace(Regex("\\s+"), " ")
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
                .split(Regex("\\s+"))
            val amount = parseWordsWithCents(amountTokens)
            if (amount != null && amount > 0) {
                return ParsedSale(cleaned, itemPart.ifBlank { "Venta rápida" }.capitalizeEs(), amount)
            }
        }

        // 3. Caso sin coma ("dos polos sesenta soles")
        val stripped = cleaned.replace(Regex("\\b(soles?|sol)\\b", RegexOption.IGNORE_CASE), "").trim()
        val words = stripped.split(Regex("\\s+"))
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
        return nfd.replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "").lowercase(Locale("es", "PE"))
    }

    private fun String.capitalizeEs(): String =
        replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale("es", "PE")) else it.toString() }
}
