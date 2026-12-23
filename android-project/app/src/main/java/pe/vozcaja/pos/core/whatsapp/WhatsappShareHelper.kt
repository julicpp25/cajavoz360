package pe.vozcaja.pos.core.whatsapp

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
            appendLine("*Cierre de turno — $storeName* ($storeCode)")
            appendLine()
            appendLine("Colaborador: $employeeName")
            appendLine("Horario: $openedTime - $closedTime")
            appendLine("Ventas registradas: $saleCount")
            appendLine("Total acumulado: *$formattedTotal*")
            appendLine()
            append("Enviado desde VozCaja POS")
        }
    }

    fun openWhatsappChat(context: Context, phone: String, message: String) {
        val cleanPhone = sanitizePhone(phone)
        val encoded = URLEncoder.encode(message, Charsets.UTF_8.name())
        val waUri = Uri.parse("https://wa.me/$cleanPhone?text=$encoded")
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
        return if (digits.length == 9 && digits.startsWith("9")) "51$digits" else digits
    }
}
