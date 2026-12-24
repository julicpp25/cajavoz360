package pe.vozcaja.pos.core.export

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
        var savedMsg = "Listo para compartir: $fileName"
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
                    savedMsg = "Guardado en Descargas: $fileName"
                }
            }
        }
        runCatching {
            val dir = File(context.cacheDir, "reports").apply { mkdirs() }
            val file = File(dir, fileName)
            file.writeBytes(bytes)
            val contentUri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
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
        val clean = { v: String -> "\"${v.replace("\"", "\"\"")}\"" }
        val fmtDate = SimpleDateFormat("dd/MM/yyyy", Locale("es", "PE"))
        val fmtTime = SimpleDateFormat("HH:mm", Locale("es", "PE"))
        val total = sales.sumOf { it.amount }
        val sb = StringBuilder()
        sb.append(clean("Reporte VozCaja POS")).append(",").append(clean(storeName)).append(",").append(clean(storeCode)).append("\r\n")
        sb.append(clean("Periodo")).append(",").append(clean(periodLabel)).append(",").append(clean("$staffLabel: $staffFilterLabel")).append("\r\n")
        sb.append(clean("Total (S/)")).append(",").append(String.format(Locale.US, "%.2f", total)).append(",").append(clean("Ventas: ${sales.size}")).append("\r\n\r\n")
        sb.append(clean("Resumen por $staffLabel")).append(",").append(clean("Ventas")).append(",").append(clean("Total (S/)")).append(",").append(clean("Participacion (%)")).append("\r\n")
        summary.forEach { row ->
            sb.append(clean(row.employeeName)).append(",")
                .append(row.saleCount).append(",")
                .append(String.format(Locale.US, "%.2f", row.totalAmount)).append(",")
                .append(String.format(Locale.US, "%.1f", row.sharePct)).append("\r\n")
        }
        sb.append("\r\n")
        sb.append(clean("Fecha")).append(",").append(clean("Hora")).append(",")
            .append(clean("Producto / Servicio")).append(",").append(clean("Monto (S/)")).append(",")
            .append(clean(staffLabel)).append(",").append(clean("Nota")).append(",")
            .append(clean("Dictado")).append(",").append(clean("Codigo")).append("\r\n")
        sales.forEach { s ->
            val d = s.createdAt?.toDate() ?: Date()
            sb.append(clean(fmtDate.format(d))).append(",")
                .append(clean(fmtTime.format(d))).append(",")
                .append(clean(s.itemName)).append(",")
                .append(String.format(Locale.US, "%.2f", s.amount)).append(",")
                .append(clean(s.employeeName)).append(",")
                .append(clean(s.note.orEmpty())).append(",")
                .append(clean(s.rawVoiceText)).append(",")
                .append(clean(s.barcode.orEmpty())).append("\r\n")
        }
        // UTF-8 BOM para compatibilidad con Microsoft Excel
        val bomBytes = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())
        val contentBytes = sb.toString().toByteArray(Charsets.UTF_8)
        val fileName = "ventas-${safeName(storeCode)}-${safeName(periodLabel)}.csv"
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
            canvas.drawText("Reporte de Ventas - $storeName ($storeCode)", left, y, titlePaint)
            y += 16f
            canvas.drawText("Periodo: $periodLabel  |  $staffLabel: $staffFilterLabel" + if (cont) " (cont.)" else "", left, y, mutedPaint)
            y += 10f
            canvas.drawLine(left, y, right, y, linePaint)
            y += 18f
        }

        fun newPage() {
            canvas.drawText("VozCaja POS - Página $pageNum", left, pageH - 20f, mutedPaint)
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
        canvas.drawText("${sales.size}", left + 190f, y + 26f, titlePaint)
        canvas.drawText("PROMEDIO", left + 340f, y + 8f, mutedPaint)
        canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", avg), left + 340f, y + 26f, titlePaint)
        y += 56f

        canvas.drawText("Resumen por $staffLabel", left, y, boldPaint)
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
            canvas.drawText("${row.saleCount}", left + 255f, y, bodyPaint)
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
            canvas.drawText((s.itemName + if (!s.note.isNullOrBlank()) " (${s.note})" else "").take(38), left + 96f, y, bodyPaint)
            canvas.drawText(s.employeeName.take(18), left + 325f, y, mutedPaint)
            canvas.drawText(String.format(Locale("es", "PE"), "S/ %.2f", s.amount), right - 64f, y, boldPaint)
            y += 5f
            canvas.drawLine(left, y, right, y, linePaint)
            y += 11f
        }

        canvas.drawText("VozCaja POS - Página $pageNum", left, pageH - 20f, mutedPaint)
        doc.finishPage(page)

        val out = ByteArrayOutputStream()
        doc.writeTo(out)
        doc.close()
        val fileName = "reporte-${safeName(storeCode)}-${safeName(periodLabel)}.pdf"
        return saveToDownloadsAndShare(context, fileName, "application/pdf", out.toByteArray(), "Exportar PDF")
    }
}
