package pe.vozcaja.pos.core.barcode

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
            .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        val prefix = nfd.replace(Regex("[^A-Za-z0-9]"), "")
            .uppercase(Locale.US)
            .take(3)
            .padEnd(3, 'X')
        val used = existingCodes.map { it.trim().uppercase(Locale.US) }.toSet()
        val letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
        repeat(30) {
            val digits = (100..999).random()
            val tail = letters[Random.nextInt(letters.length)]
            val candidate = "VC-$prefix$digits$tail"
            if (candidate !in used) return candidate
        }
        return "VC-$prefix${(System.currentTimeMillis() % 9999).toString().padStart(4, '0')}"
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
