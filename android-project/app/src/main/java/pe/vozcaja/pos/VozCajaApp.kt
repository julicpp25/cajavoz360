package pe.vozcaja.pos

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
        FirebaseFirestore.getInstance().firestoreSettings = settings
    }
}
