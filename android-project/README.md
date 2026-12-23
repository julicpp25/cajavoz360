# VozCaja POS (Android + Firebase Firestore)

Base completa en **Kotlin + Jetpack Compose (Material 3)** para bodegas y tiendas de ropa, lista para compilar en APK debug mediante GitHub Actions (`./gradlew assembleDebug`).

## 1. Configuración en Firebase Console
1. Crea un proyecto en Firebase Console y agrega una app Android con package `pe.vozcaja.pos` (y `pe.vozcaja.pos.debug` para builds debug).
2. Descarga `google-services.json` y colócalo en `app/google-services.json` (o guárdalo en base64 como secreto `GOOGLE_SERVICES_JSON_BASE64` en GitHub Actions).
3. Habilita **Authentication > Google Sign-In** y copia el **Web Client ID** en `GOOGLE_WEB_CLIENT_ID`.
4. Crea la base **Firestore** y despliega `firestore.rules` e `firestore.indexes.json`.
5. Crea manualmente dos documentos iniciales:
   - `config/trial`: `{ trialCap: 100, registeredTrialCount: 0, supportWhatsapp: "51987654321" }`
   - `admins/{tu-uid-de-firebase}`: `{ role: "superadmin" }`

## 2. Seguridad del PIN y acceso de colaboradores
- Nunca se guarda un PIN en texto plano: `PinHasher.kt` usa **PBKDF2WithHmacSHA256** (100,000 iteraciones + sal aleatoria de 16 bytes) y comparación en tiempo constante (`MessageDigest.isEqual`).
- `firestore.rules` rechaza cualquier escritura que contenga campos `pin`, `rawPin`, `plainPin` o `password` y valida el formato `pbkdf2$iter$salt$hash`.
- **Nota de producción para colaboradores:** En esta base los colaboradores se validan dentro de un dispositivo de tienda ya autenticado (o vía código de tienda). Para un despliegue multi-dispositivo estricto donde el celular del colaborador no comparte sesión Google con el dueño, agrega una **Cloud Function HTTPS callable** (`verifyEmployeePin`) que valide el hash en servidor y emita un **Custom Token** con claim `{ storeId, employeeId, role: "employee" }`, evitando exponer `pinHash` al cliente.

## 3. Compilar APK en GitHub Actions
Sube este proyecto a GitHub y ejecuta la acción **Compilar APK Debug (Android)**. No necesitas keystore local; el artefacto `vozcaja-pos-debug-apk` se descarga directo desde la pestaña **Actions**.
