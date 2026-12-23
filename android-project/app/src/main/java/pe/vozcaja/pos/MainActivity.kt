package pe.vozcaja.pos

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
