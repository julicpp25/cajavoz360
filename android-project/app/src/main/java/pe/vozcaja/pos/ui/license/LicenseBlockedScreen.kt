package pe.vozcaja.pos.ui.license

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper

@Composable
fun LicenseBlockedScreen(
    storeName: String,
    storeCode: String,
    licenseStatus: String,
    supportWhatsapp: String,
    onBackToLogin: () -> Unit
) {
    val context = LocalContext.current
    val label = if (licenseStatus == "expired") "expirada" else "suspendida"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = "Operación bloqueada",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.error
        )
        Text(
            text = "La licencia de $storeName ($storeCode) se encuentra $label. El registro de ventas está pausado hasta reactivarla.",
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.padding(top = 12.dp, bottom = 24.dp)
        )

        Button(
            onClick = {
                val msg = "Hola, necesito reactivar la licencia de mi tienda $storeName ($storeCode)."
                WhatsappShareHelper.openWhatsappChat(context, supportWhatsapp, msg)
            },
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
        ) {
            Text("Contactar soporte por WhatsApp")
        }

        TextButton(
            onClick = onBackToLogin,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp)
        ) {
            Text("Volver al inicio")
        }
    }
}
