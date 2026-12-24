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
            appendLine("*Cierre de turno — $storeName* ($storeCode)")
            appendLine()
            appendLine("Colaborador: $employeeName")
            appendLine("Horario: $openedTime - $closedTime")
            appendLine("Ventas registradas: $saleCount")
            appendLine("Ingresos totales: *$fmtIncome*")
            if (expenseCount > 0 || totalExpenses > 0.0) {
                appendLine("Egresos registrados ($expenseCount): *-$fmtExpenses* (de caja: -$fmtCashExp)")
                appendLine("Efectivo neto en caja: *$fmtNetCash*")
            }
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
