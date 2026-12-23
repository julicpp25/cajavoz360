package pe.vozcaja.pos.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import pe.vozcaja.pos.core.rubric.RubricCatalog

val BrandEmerald = Color(0xFF0E7C5B)
val BrandEmeraldSoft = Color(0xFFECF7F3)
val SlateInk = Color(0xFF0F172A)
val SlateMuted = Color(0xFF526071)
val NeutralCanvas = Color(0xFFF5F6F8)
val Hairline = Color(0xFFE2E6EC)
val StatusDanger = Color(0xFFB91C1C)
val StatusWarning = Color(0xFFB45309)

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
        background = NeutralCanvas,
        onBackground = SlateInk,
        surface = Color.White,
        onSurface = SlateInk,
        surfaceVariant = Color(0xFFEEF1F4),
        onSurfaceVariant = SlateMuted,
        outline = Hairline,
        error = StatusDanger
    )

    MaterialTheme(
        colorScheme = colors,
        content = content
    )
}
