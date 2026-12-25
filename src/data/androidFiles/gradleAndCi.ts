import type { AndroidFile } from '../../types/pos';

export const GRADLE_AND_CI_FILES: AndroidFile[] = [
  {
    path: '.github/workflows/android-debug-apk.yml',
    name: 'android-debug-apk.yml',
    language: 'yaml',
    category: 'gradle',
    summary: 'Pipeline CI/CD en GitHub Actions que compila el APK debug sin firmas locales.',
    content: `name: Compilar APK Debug (Android)

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main ]
  workflow_dispatch:

jobs:
  build-debug:
    runs-on: ubuntu-latest
    timeout-minutes: 25

    steps:
      - name: Clonar repositorio
        uses: actions/checkout@v4

      - name: Configurar JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Preparar Android SDK preinstalado (API 35)
        run: |
          SDK_ROOT="\${ANDROID_HOME:-/usr/local/lib/android/sdk}"
          echo "ANDROID_HOME=$SDK_ROOT" >> "$GITHUB_ENV"
          echo "ANDROID_SDK_ROOT=$SDK_ROOT" >> "$GITHUB_ENV"
          SDKMANAGER="$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
          yes | "$SDKMANAGER" --licenses > /dev/null || true
          "$SDKMANAGER" --install "platforms;android-35" "build-tools;35.0.0" "platform-tools"

      - name: Configurar Gradle 8.11.1
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.11.1'

      # Opcional: si guardas google-services.json como secreto en base64 en GitHub Secrets
      - name: Inyectar google-services.json (si existe secreto)
        env:
          GOOGLE_SERVICES_B64: \${{ secrets.GOOGLE_SERVICES_JSON_BASE64 }}
        run: |
          if [ -n "$GOOGLE_SERVICES_B64" ]; then
            echo "$GOOGLE_SERVICES_B64" | base64 --decode > app/google-services.json
            echo "google-services.json inyectado correctamente."
          elif [ ! -f app/google-services.json ]; then
            echo "::warning::No se encontró app/google-services.json; se creará placeholder para validar compilación."
            cat <<'EOF' > app/google-services.json
          {
            "project_info": {
              "project_number": "000000000000",
              "project_id": "vozcaja-pos-demo"
            },
            "client": [
              {
                "client_info": {
                  "mobilesdk_app_id": "1:000000000000:android:0000000000000000000000",
                  "android_client_info": { "package_name": "pe.vozcaja.pos" }
                },
                "api_key": [{ "current_key": "AIzaSyDemoPlaceholderKey000000000000000" }],
                "services": { "appinvite_service": { "other_platform_oauth_client": [] } }
              },
              {
                "client_info": {
                  "mobilesdk_app_id": "1:000000000000:android:0000000000000000000001",
                  "android_client_info": { "package_name": "pe.vozcaja.pos.debug" }
                },
                "api_key": [{ "current_key": "AIzaSyDemoPlaceholderKey000000000000000" }],
                "services": { "appinvite_service": { "other_platform_oauth_client": [] } }
              }
            ],
            "configuration_version": "1"
          }
          EOF
          fi

      - name: Compilar APK Debug
        run: |
          if [ -f ./gradlew ]; then
            chmod +x ./gradlew
            ./gradlew assembleDebug --stacktrace
          else
            gradle assembleDebug --stacktrace
          fi

      - name: Subir APK Debug como artefacto
        uses: actions/upload-artifact@v4
        with:
          name: vozcaja-pos-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          retention-days: 14
`,
  },
  {
    path: 'settings.gradle.kts',
    name: 'settings.gradle.kts',
    language: 'gradle',
    category: 'gradle',
    summary: 'Declaración de repositorios y módulo principal :app.',
    content: `pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\\\.android.*")
                includeGroupByRegex("com\\\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "VozCajaPOS"
include(":app")
`,
  },
  {
    path: 'build.gradle.kts',
    name: 'build.gradle.kts',
    language: 'gradle',
    category: 'gradle',
    summary: 'Plugins raíz compatibles con Kotlin 2.0 y Google Services.',
    content: `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.google.services) apply false
}
`,
  },
  {
    path: 'gradle/libs.versions.toml',
    name: 'libs.versions.toml',
    language: 'toml',
    category: 'gradle',
    summary: 'Catálogo centralizado de versiones (Compose BOM, Firebase BOM, Credential Manager).',
    content: `[versions]
agp = "8.7.3"
kotlin = "2.0.21"
googleServices = "4.4.2"
coreKtx = "1.15.0"
lifecycleRuntime = "2.8.7"
activityCompose = "1.9.3"
composeBom = "2024.12.01"
navigationCompose = "2.8.5"
coroutines = "1.9.0"
firebaseBom = "33.7.0"
credentials = "1.3.0"
googleId = "1.1.1"
zxingEmbedded = "4.3.0"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-lifecycle-runtime-ktx = { group = "androidx.lifecycle", name = "lifecycle-runtime-ktx", version.ref = "lifecycleRuntime" }
androidx-lifecycle-viewmodel-compose = { group = "androidx.lifecycle", name = "lifecycle-viewmodel-compose", version.ref = "lifecycleRuntime" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
androidx-ui = { group = "androidx.compose.ui", name = "ui" }
androidx-ui-graphics = { group = "androidx.compose.ui", name = "ui-graphics" }
androidx-ui-tooling-preview = { group = "androidx.compose.ui", name = "ui-tooling-preview" }
androidx-material3 = { group = "androidx.compose.material3", name = "material3" }
androidx-material-icons-extended = { group = "androidx.compose.material", name = "material-icons-extended" }
androidx-navigation-compose = { group = "androidx.navigation", name = "navigation-compose", version.ref = "navigationCompose" }
kotlinx-coroutines-play-services = { group = "org.jetbrains.kotlinx", name = "kotlinx-coroutines-play-services", version.ref = "coroutines" }

# Firebase (versiones gobernadas por BOM)
firebase-bom = { group = "com.google.firebase", name = "firebase-bom", version.ref = "firebaseBom" }
firebase-auth = { group = "com.google.firebase", name = "firebase-auth" }
firebase-firestore = { group = "com.google.firebase", name = "firebase-firestore" }

# Credential Manager + Google Identity para selector nativo de cuentas Google
androidx-credentials = { group = "androidx.credentials", name = "credentials", version.ref = "credentials" }
androidx-credentials-play-services = { group = "androidx.credentials", name = "credentials-play-services-auth", version.ref = "credentials" }
google-identity-googleid = { group = "com.google.android.libraries.identity.googleid", name = "googleid", version.ref = "googleId" }

# Escaneo / generación opcional de códigos de barra / QR en Fase 2
zxing-android-embedded = { group = "com.journeyapps", name = "zxing-android-embedded", version.ref = "zxingEmbedded" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
google-services = { id = "com.google.gms.google-services", version.ref = "googleServices" }
`,
  },
  {
    path: 'gradle.properties',
    name: 'gradle.properties',
    language: 'properties',
    category: 'gradle',
    summary: 'Ajustes de memoria JVM y AndroidX para runners de GitHub Actions.',
    content: `org.gradle.jvmargs=-Xmx3g -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
  },
  {
    path: 'app/build.gradle.kts',
    name: 'app/build.gradle.kts',
    language: 'gradle',
    category: 'gradle',
    summary: 'Configuración del módulo :app sin firmas locales requeridas para assembleDebug.',
    content: `plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.google.services)
}

android {
    namespace = "pe.vozcaja.pos"
    compileSdk = 35

    defaultConfig {
        applicationId = "pe.vozcaja.pos"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Reemplaza por tu Web Client ID de Firebase Console -> Authentication -> Google
        buildConfigField(
            "String",
            "GOOGLE_WEB_CLIENT_ID",
            "\\"\${System.getenv("GOOGLE_WEB_CLIENT_ID") ?: "41449749934-pb3k0nuuoh2m0uule37bi4di8jdtf9as.apps.googleusercontent.com"}\\""
        )
        buildConfigField(
            "String",
            "FIRESTORE_DATABASE_ID",
            "\\"\${System.getenv("FIRESTORE_DATABASE_ID") ?: "ai-studio-vozcajaposstudio-78b6fef7-6ed2-48ba-bbca-a6d94fc4ae85"}\\""
        )
        buildConfigField(
            "String",
            "SUPPORT_WHATSAPP",
            "\\"\${System.getenv("SUPPORT_WHATSAPP") ?: "51987654321"}\\""
        )
    }

    buildTypes {
        debug {
            // Compila sin keystore externo para GitHub Actions: ./gradlew assembleDebug
            isMinifyEnabled = false
            applicationIdSuffix = ".debug"
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.kotlinx.coroutines.play.services)

    // Firebase Firestore offline + Auth
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.auth)
    implementation(libs.firebase.firestore)

    // Selector de cuenta Google del dispositivo (Credential Manager)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services)
    implementation(libs.google.identity.googleid)

    // Códigos de barras / QR (Fase 2)
    implementation(libs.zxing.android.embedded)
}
`,
  },
  {
    path: 'app/proguard-rules.pro',
    name: 'proguard-rules.pro',
    language: 'properties',
    category: 'gradle',
    summary: 'Reglas mínimas para preservar modelos Firestore en builds release.',
    content: `# Preserva los modelos serializables de Firestore
-keep class pe.vozcaja.pos.data.model.** { *; }
-keepclassmembers class pe.vozcaja.pos.data.model.** { *; }
`,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    name: 'AndroidManifest.xml',
    language: 'xml',
    category: 'gradle',
    summary: 'Permisos de internet, micrófono y visibilidad de WhatsApp para cierres de turno.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <uses-feature android:name="android.hardware.camera" android:required="false" />

    <!-- Android 11+: permite abrir WhatsApp o el navegador con wa.me -->
    <queries>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
        <intent>
            <action android:name="android.intent.action.SEND" />
            <data android:mimeType="text/plain" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="https" android:host="wa.me" />
        </intent>
    </queries>

    <application
        android:name=".VozCajaApp"
        android:allowBackup="false"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.VozCajaPOS">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/res/xml/file_paths.xml',
    name: 'file_paths.xml',
    language: 'xml',
    category: 'gradle',
    summary: 'Rutas seguras para compartir reportes Excel (CSV) y PDF vía FileProvider.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="reports" path="reports/" />
</paths>
`,
  },
  {
    path: 'app/src/main/res/values/strings.xml',
    name: 'strings.xml',
    language: 'xml',
    category: 'gradle',
    summary: 'Textos base de la aplicación.',
    content: `<resources>
    <string name="app_name">VozCaja POS</string>
</resources>
`,
  },
  {
    path: 'app/src/main/res/values/themes.xml',
    name: 'themes.xml',
    language: 'xml',
    category: 'gradle',
    summary: 'Tema base XML antes de montar Jetpack Compose.',
    content: `<resources>
    <style name="Theme.VozCajaPOS" parent="android:Theme.Material.Light.NoActionBar" />
</resources>
`,
  },
  {
    path: 'firestore.rules',
    name: 'firestore.rules',
    language: 'rules',
    category: 'security',
    summary: 'Reglas endurecidas: prohíben PIN en texto plano, validan pinHash PBKDF2, habilitan acceso real de colaboradores vía staff/{uid} y conservan ventas al borrar personal.',
    content: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Default-deny safety net
    match /{document=**} {
      allow read, write: if false;
    }

    // ------------------------------------------------------------------
    // Global hardened primitives
    // ------------------------------------------------------------------
    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isSignedIn() {
      return request.auth != null;
    }

    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+\$');
    }

    function isValidLookupId(id) {
      return id is string && id.size() == 64 && id.matches('^[a-f0-9]{64}\$');
    }

    function isValidOptionalString(data, field, maxLen) {
      return !(field in data.keys())
        || data[field] == null
        || (data[field] is string && data[field].size() <= maxLen);
    }

    function isSuperAdmin() {
      return isSignedIn() && (
        (
          exists(/databases/\$(database)/documents/admins/\$(request.auth.uid))
          && get(/databases/\$(database)/documents/admins/\$(request.auth.uid)).data.role == "superadmin"
        )
        || (
          request.auth.token.email == "juliocporrasp1985@gmail.com"
          && request.auth.token.email_verified == true
        )
      );
    }

    function isStoreOwner(storeId) {
      return isSignedIn()
        && exists(/databases/\$(database)/documents/stores/\$(storeId))
        && get(/databases/\$(database)/documents/stores/\$(storeId)).data.ownerUid == request.auth.uid;
    }

    function isActiveStaff(storeId) {
      return isSignedIn()
        && exists(/databases/\$(database)/documents/stores/\$(storeId)/staff/\$(request.auth.uid))
        && get(/databases/\$(database)/documents/stores/\$(storeId)/staff/\$(request.auth.uid)).data.active == true;
    }

    function isActiveStaffForEmployee(storeId, empId) {
      return isActiveStaff(storeId)
        && get(/databases/\$(database)/documents/stores/\$(storeId)/staff/\$(request.auth.uid)).data.employeeId == empId;
    }

    function storeHasActiveLicense(storeId) {
      let s = get(/databases/\$(database)/documents/stores/\$(storeId)).data;
      return s.licenseStatus == "active" && s.isAdminBlocked == false;
    }

    function isValidPinHash(value) {
      return value is string
        && value.size() <= 160
        && value.matches('^pbkdf2\\\\\$[0-9]{5,7}\\\\\$[0-9a-f]{32}\\\\\$[0-9a-f]{64}\$');
    }

    function hasNoPlaintextPin(data) {
      return !('pin' in data.keys())
        && !('rawPin' in data.keys())
        && !('password' in data.keys())
        && !('plainPin' in data.keys());
    }

    // ------------------------------------------------------------------
    // Entity validation blueprints
    // ------------------------------------------------------------------
    function isValidStoreData(data) {
      return hasNoPlaintextPin(data)
        && data.code is string && data.code.size() <= 16 && data.code.matches('^[A-Z]{3}-[A-Z0-9]{4}\$')
        && data.name is string && data.name.size() >= 2 && data.name.size() <= 80
        && data.ownerUid is string && data.ownerUid.size() >= 1 && data.ownerUid.size() <= 128
        && data.ownerEmail is string && data.ownerEmail.size() >= 3 && data.ownerEmail.size() <= 160
        && data.whatsapp is string && data.whatsapp.size() <= 24
        && isValidPinHash(data.pinHash)
        && data.licenseStatus in ["active", "suspended", "expired"]
        && data.licensePlan in ["free_trial", "free"]
        && data.isAdminBlocked is bool
        && isValidOptionalString(data, 'category', 80)
        && isValidOptionalString(data, 'subCategory', 80)
        && isValidOptionalString(data, 'rubricId', 64)
        && isValidOptionalString(data, 'accentColor', 16)
        && data.createdAt is timestamp
        && data.updatedAt is timestamp;
    }

    function isValidEmployeeData(data) {
      return hasNoPlaintextPin(data)
        && data.name is string && data.name.size() >= 2 && data.name.size() <= 80
        && isValidPinHash(data.pinHash)
        && data.active is bool
        && isValidOptionalString(data, 'role', 40)
        && isValidOptionalString(data, 'staffUid', 128)
        && isValidOptionalString(data, 'staffEmail', 160)
        && (!('updatedAt' in data.keys()) || data.updatedAt == null || data.updatedAt is timestamp)
        && data.createdAt is timestamp;
    }

    function isValidShiftData(data) {
      return data.employeeId is string && data.employeeId.size() >= 1 && data.employeeId.size() <= 128
        && data.employeeName is string && data.employeeName.size() >= 1 && data.employeeName.size() <= 80
        && data.openedAt is timestamp
        && (!('closedAt' in data.keys()) || data.closedAt == null || data.closedAt is timestamp)
        && data.totalSales is number && data.totalSales >= 0 && data.totalSales < 10000000
        && data.saleCount is int && data.saleCount >= 0 && data.saleCount < 1000000
        && (!('totalExpenses' in data.keys()) || (data.totalExpenses is number && data.totalExpenses >= 0 && data.totalExpenses < 10000000))
        && (!('expenseCount' in data.keys()) || (data.expenseCount is int && data.expenseCount >= 0 && data.expenseCount < 1000000))
        && data.sentWhatsapp is bool
        && (!('closedWithoutWhatsapp' in data.keys()) || data.closedWithoutWhatsapp is bool);
    }

    function isValidSaleData(data) {
      return data.rawVoiceText is string && data.rawVoiceText.size() <= 240
        && data.itemName is string && data.itemName.size() >= 1 && data.itemName.size() <= 120
        && data.amount is number && data.amount > 0 && data.amount < 100000
        && data.employeeId is string && data.employeeId.size() >= 1 && data.employeeId.size() <= 128
        && data.employeeName is string && data.employeeName.size() >= 1 && data.employeeName.size() <= 80
        && data.shiftId is string && data.shiftId.size() >= 1 && data.shiftId.size() <= 128
        && isValidOptionalString(data, 'barcode', 64)
        && isValidOptionalString(data, 'note', 160)
        && data.createdAt is timestamp;
    }

    function isValidCatalogData(data) {
      return data.name is string && data.name.size() >= 1 && data.name.size() <= 120
        && data.normalizedKey is string && data.normalizedKey.size() >= 1 && data.normalizedKey.size() <= 120
        && data.referencePrice is number && data.referencePrice > 0 && data.referencePrice < 100000
        && isValidOptionalString(data, 'barcode', 64)
        && isValidOptionalString(data, 'note', 160)
        && (!('trackStock' in data.keys()) || data.trackStock is bool)
        && (!('stock' in data.keys()) || data.stock == null || (data.stock is int && data.stock >= 0 && data.stock < 1000000))
        && (!('lowStockThreshold' in data.keys()) || (data.lowStockThreshold is int && data.lowStockThreshold >= 0 && data.lowStockThreshold <= 10000))
        && isValidOptionalString(data, 'photoBase64', 120000)
        && isValidOptionalString(data, 'photoUrl', 120000)
        && (!('salesCount' in data.keys()) || (data.salesCount is int && data.salesCount >= 0))
        && (!('totalRevenue' in data.keys()) || (data.totalRevenue is number && data.totalRevenue >= 0))
        && data.updatedAt is timestamp;
    }

    function isValidExpenseData(data) {
      return data.description is string && data.description.size() >= 1 && data.description.size() <= 160
        && data.amount is number && data.amount > 0 && data.amount < 1000000
        && data.category in ["Mercadería", "Personal", "Servicios", "Otros"]
        && data.paymentSource in ["caja", "externo"]
        && data.employeeId is string && data.employeeId.size() >= 1 && data.employeeId.size() <= 128
        && data.employeeName is string && data.employeeName.size() >= 1 && data.employeeName.size() <= 80
        && data.shiftId is string && data.shiftId.size() >= 1 && data.shiftId.size() <= 128
        && isValidOptionalString(data, 'note', 160)
        && isValidOptionalString(data, 'rawVoiceText', 240)
        && data.createdAt is timestamp;
    }

    // ------------------------------------------------------------------
    // Coleccion admins (solo lectura propia)
    // ------------------------------------------------------------------
    match /admins/{uid} {
      allow get: if isSignedIn() && isValidId(uid) && request.auth.uid == uid;
      allow list, create, update, delete: if false;
    }

    // ------------------------------------------------------------------
    // Configuracion global de cupo gratuito
    // ------------------------------------------------------------------
    match /config/trial {
      allow get: if isSignedIn();
      allow create, delete: if isSuperAdmin();
      allow update: if isSignedIn() && (
        isSuperAdmin()
        || (
          incoming().diff(existing()).affectedKeys().hasOnly(['registeredTrialCount', 'updatedAt'])
          && incoming().registeredTrialCount is int
          && incoming().registeredTrialCount == existing().registeredTrialCount + 1
          && incoming().registeredTrialCount <= existing().trialCap
          && incoming().updatedAt == request.time
        )
      );
    }

    // ------------------------------------------------------------------
    // Indice unico de codigo de tienda (sin PII)
    // ------------------------------------------------------------------
    match /storeCodes/{code} {
      allow get: if isValidId(code) && code.matches('^[A-Z]{3}-[A-Z0-9]{4}\$');
      allow list: if isSuperAdmin();
      allow create: if isSignedIn()
        && isValidId(code)
        && code.matches('^[A-Z]{3}-[A-Z0-9]{4}\$')
        && incoming().keys().hasAll(['storeId', 'active'])
        && incoming().keys().hasOnly(['storeId', 'active'])
        && incoming().storeId is string
        && isValidId(incoming().storeId)
        && incoming().active == true;
      allow update: if isSignedIn()
        && isValidId(code)
        && incoming().keys().hasAll(['storeId', 'active'])
        && incoming().keys().hasOnly(['storeId', 'active'])
        && incoming().storeId == existing().storeId
        && incoming().active is bool
        && (isSuperAdmin() || isStoreOwner(existing().storeId));
      allow delete: if isSignedIn() && isValidId(code) && (isSuperAdmin() || isStoreOwner(existing().storeId));
    }

    // ------------------------------------------------------------------
    // Indice SHA-256 para acceso de colaboradores sin exponer PII ni lista
    // ------------------------------------------------------------------
    match /staffLookup/{lookupId} {
      allow get: if isValidLookupId(lookupId);
      allow list: if false;
      allow create: if isSignedIn()
        && isValidLookupId(lookupId)
        && incoming().keys().hasAll(['storeId', 'employeeId', 'staffEmail', 'active'])
        && incoming().keys().hasOnly(['storeId', 'employeeId', 'staffEmail', 'active'])
        && incoming().storeId is string && isValidId(incoming().storeId)
        && incoming().employeeId is string && isValidId(incoming().employeeId)
        && incoming().staffEmail is string && incoming().staffEmail.size() <= 160
        && incoming().active is bool
        && (isSuperAdmin() || isStoreOwner(incoming().storeId));
      allow update: if isSignedIn()
        && isValidLookupId(lookupId)
        && incoming().keys().hasAll(['storeId', 'employeeId', 'staffEmail', 'active'])
        && incoming().keys().hasOnly(['storeId', 'employeeId', 'staffEmail', 'active'])
        && incoming().storeId == existing().storeId
        && incoming().employeeId == existing().employeeId
        && incoming().staffEmail is string && incoming().staffEmail.size() <= 160
        && incoming().active is bool
        && (isSuperAdmin() || isStoreOwner(existing().storeId));
      allow delete: if isSignedIn()
        && isValidLookupId(lookupId)
        && (isSuperAdmin() || isStoreOwner(existing().storeId));
    }

    // ------------------------------------------------------------------
    // Tiendas: stores/{storeId}
    // ------------------------------------------------------------------
    match /stores/{storeId} {
      allow get: if isSignedIn() && isValidId(storeId) && (
        isSuperAdmin()
        || existing().ownerUid == request.auth.uid
        || isActiveStaff(storeId)
      );
      allow list: if isSuperAdmin()
        || (isSignedIn() && resource.data.ownerUid == request.auth.uid);

      allow create: if isSignedIn()
        && isValidId(storeId)
        && incoming().keys().hasAll(['code', 'name', 'ownerUid', 'ownerEmail', 'whatsapp', 'pinHash', 'licenseStatus', 'licensePlan', 'isAdminBlocked', 'createdAt', 'updatedAt'])
        && incoming().keys().hasOnly(['code', 'name', 'category', 'subCategory', 'rubricId', 'accentColor', 'ownerUid', 'ownerEmail', 'whatsapp', 'pinHash', 'licenseStatus', 'licensePlan', 'isAdminBlocked', 'createdAt', 'updatedAt'])
        && isValidStoreData(incoming())
        && incoming().ownerUid == request.auth.uid
        && incoming().ownerEmail == request.auth.token.email
        && incoming().licenseStatus == "active"
        && incoming().licensePlan == "free_trial"
        && incoming().isAdminBlocked == false
        && incoming().createdAt == request.time
        && incoming().updatedAt == request.time
        && (
          !exists(/databases/\$(database)/documents/config/trial)
          || (
            getAfter(/databases/\$(database)/documents/config/trial).data.registeredTrialCount
              <= get(/databases/\$(database)/documents/config/trial).data.trialCap
            && getAfter(/databases/\$(database)/documents/config/trial).data.registeredTrialCount
              == get(/databases/\$(database)/documents/config/trial).data.registeredTrialCount + 1
          )
        );

      allow update: if isSignedIn()
        && isValidId(storeId)
        && isValidStoreData(incoming())
        && incoming().createdAt == existing().createdAt
        && incoming().updatedAt == request.time
        && (
          incoming().ownerUid == existing().ownerUid
          || (
            (isSuperAdmin() || (request.auth.token.email_verified == true && existing().ownerEmail == request.auth.token.email))
            && incoming().ownerUid == request.auth.uid
          )
        )
        && incoming().ownerEmail == existing().ownerEmail
        && incoming().code == existing().code
        && (
          (isSuperAdmin() && incoming().diff(existing()).affectedKeys().hasOnly(['name', 'whatsapp', 'category', 'subCategory', 'rubricId', 'accentColor', 'ownerUid', 'pinHash', 'licenseStatus', 'licensePlan', 'isAdminBlocked', 'updatedAt']))
          || (
            (existing().ownerUid == request.auth.uid || (request.auth.token.email_verified == true && existing().ownerEmail == request.auth.token.email))
            && incoming().diff(existing()).affectedKeys().hasOnly(['name', 'whatsapp', 'category', 'subCategory', 'rubricId', 'accentColor', 'ownerUid', 'pinHash', 'updatedAt'])
          )
        );

      allow delete: if isSignedIn() && isValidId(storeId) && isSuperAdmin();

      // ----------------------------------------------------------------
      // Membresia de colaboradores (UID Auth -> employeeId revocable)
      // ----------------------------------------------------------------
      match /staff/{staffUid} {
        allow get: if isSignedIn() && isValidId(storeId) && isValidId(staffUid) && (
          isSuperAdmin()
          || isStoreOwner(storeId)
          || request.auth.uid == staffUid
        );
        allow list: if isSignedIn() && isValidId(storeId) && (isSuperAdmin() || isStoreOwner(storeId));
        allow create: if isSignedIn()
          && isValidId(storeId) && isValidId(staffUid)
          && incoming().keys().hasAll(['employeeId', 'active', 'updatedAt'])
          && incoming().keys().hasOnly(['employeeId', 'active', 'updatedAt'])
          && incoming().employeeId is string && isValidId(incoming().employeeId)
          && incoming().active is bool
          && incoming().updatedAt == request.time
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow update: if isSignedIn()
          && isValidId(storeId) && isValidId(staffUid)
          && incoming().employeeId is string && isValidId(incoming().employeeId)
          && incoming().active is bool
          && incoming().updatedAt == request.time
          && incoming().diff(existing()).affectedKeys().hasOnly(['employeeId', 'active', 'updatedAt'])
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow delete: if isSignedIn() && isValidId(storeId) && isValidId(staffUid) && (isSuperAdmin() || isStoreOwner(storeId));
      }

      // ----------------------------------------------------------------
      // Colaboradores: stores/{storeId}/employees/{empId}
      // ----------------------------------------------------------------
      match /employees/{empId} {
        allow get: if isSignedIn() && isValidId(storeId) && isValidId(empId) && (
          isSuperAdmin()
          || isStoreOwner(storeId)
          || isActiveStaffForEmployee(storeId, empId)
        );
        allow list: if isSuperAdmin() || isStoreOwner(storeId);
        allow create: if isSignedIn()
          && isValidId(storeId) && isValidId(empId)
          && incoming().keys().hasAll(['name', 'pinHash', 'active', 'createdAt'])
          && incoming().keys().hasOnly(['name', 'role', 'pinHash', 'active', 'staffUid', 'staffEmail', 'createdAt', 'updatedAt'])
          && isValidEmployeeData(incoming())
          && incoming().createdAt == request.time
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow update: if isSignedIn()
          && isValidId(storeId) && isValidId(empId)
          && isValidEmployeeData(incoming())
          && incoming().createdAt == existing().createdAt
          && incoming().diff(existing()).affectedKeys().hasOnly(['name', 'role', 'pinHash', 'active', 'staffUid', 'staffEmail', 'updatedAt'])
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow delete: if isSignedIn() && isValidId(storeId) && isValidId(empId) && (isSuperAdmin() || isStoreOwner(storeId));
      }

      // ----------------------------------------------------------------
      // Turnos: stores/{storeId}/shifts/{shiftId}
      // ----------------------------------------------------------------
      match /shifts/{shiftId} {
        allow get: if isSignedIn() && isValidId(storeId) && isValidId(shiftId) && (
          isSuperAdmin()
          || isStoreOwner(storeId)
          || isActiveStaff(storeId)
        );
        allow list: if isSuperAdmin() || isStoreOwner(storeId) || isActiveStaff(storeId);
        allow create: if isSignedIn()
          && isValidId(storeId) && isValidId(shiftId)
          && incoming().keys().hasAll(['employeeId', 'employeeName', 'openedAt', 'totalSales', 'saleCount', 'sentWhatsapp'])
          && incoming().keys().hasOnly(['employeeId', 'employeeName', 'openedAt', 'closedAt', 'totalSales', 'saleCount', 'totalExpenses', 'expenseCount', 'sentWhatsapp', 'closedWithoutWhatsapp'])
          && isValidShiftData(incoming())
          && incoming().openedAt == request.time
          && incoming().totalSales == 0
          && incoming().saleCount == 0
          && (!('totalExpenses' in incoming().keys()) || incoming().totalExpenses == 0)
          && (!('expenseCount' in incoming().keys()) || incoming().expenseCount == 0)
          && incoming().sentWhatsapp == false
          && (
            isSuperAdmin()
            || ((isStoreOwner(storeId) || isActiveStaffForEmployee(storeId, incoming().employeeId)) && storeHasActiveLicense(storeId))
          );
        allow update: if isSignedIn()
          && isValidId(storeId) && isValidId(shiftId)
          && isValidShiftData(incoming())
          && incoming().openedAt == existing().openedAt
          && incoming().employeeId == existing().employeeId
          && incoming().diff(existing()).affectedKeys().hasOnly(['closedAt', 'totalSales', 'saleCount', 'totalExpenses', 'expenseCount', 'sentWhatsapp', 'closedWithoutWhatsapp'])
          && (
            isSuperAdmin()
            || ((isStoreOwner(storeId) || isActiveStaffForEmployee(storeId, existing().employeeId)) && storeHasActiveLicense(storeId))
          );
        allow delete: if isSignedIn() && isValidId(storeId) && isValidId(shiftId) && isSuperAdmin();
      }

      // ----------------------------------------------------------------
      // Ventas: stores/{storeId}/sales/{saleId} (no se borran al eliminar colaborador)
      // ----------------------------------------------------------------
      match /sales/{saleId} {
        allow get: if isSignedIn() && isValidId(storeId) && isValidId(saleId) && (
          isSuperAdmin()
          || isStoreOwner(storeId)
          || isActiveStaff(storeId)
        );
        allow list: if isSuperAdmin() || isStoreOwner(storeId) || isActiveStaff(storeId);
        allow create: if isSignedIn()
          && isValidId(storeId) && isValidId(saleId)
          && incoming().keys().hasAll(['rawVoiceText', 'itemName', 'amount', 'employeeId', 'employeeName', 'shiftId', 'createdAt'])
          && incoming().keys().hasOnly(['rawVoiceText', 'itemName', 'amount', 'employeeId', 'employeeName', 'shiftId', 'barcode', 'note', 'createdAt'])
          && isValidSaleData(incoming())
          && incoming().createdAt == request.time
          && (
            isSuperAdmin()
            || ((isStoreOwner(storeId) || isActiveStaffForEmployee(storeId, incoming().employeeId)) && storeHasActiveLicense(storeId))
          );
        allow update: if isSignedIn()
          && isValidId(storeId) && isValidId(saleId)
          && isValidSaleData(incoming())
          && incoming().createdAt == existing().createdAt
          && incoming().employeeId == existing().employeeId
          && incoming().employeeName == existing().employeeName
          && incoming().shiftId == existing().shiftId
          && incoming().rawVoiceText == existing().rawVoiceText
          && incoming().diff(existing()).affectedKeys().hasOnly(['itemName', 'amount', 'barcode', 'note'])
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow delete: if isSignedIn() && isValidId(storeId) && isValidId(saleId) && (isSuperAdmin() || isStoreOwner(storeId));
      }

      // ----------------------------------------------------------------
      // Egresos: stores/{storeId}/expenses/{expenseId}
      // ----------------------------------------------------------------
      match /expenses/{expenseId} {
        allow get: if isSignedIn() && isValidId(storeId) && isValidId(expenseId) && (
          isSuperAdmin()
          || isStoreOwner(storeId)
          || (isActiveStaffForEmployee(storeId, existing().employeeId) && existing().category in ["Mercadería", "Servicios", "Otros"])
        );
        allow list: if isSuperAdmin()
          || isStoreOwner(storeId)
          || (
            isActiveStaff(storeId)
            && isActiveStaffForEmployee(storeId, resource.data.employeeId)
            && resource.data.category in ["Mercadería", "Servicios", "Otros"]
          );
        allow create: if isSignedIn()
          && isValidId(storeId) && isValidId(expenseId)
          && incoming().keys().hasAll(['description', 'amount', 'category', 'paymentSource', 'employeeId', 'employeeName', 'shiftId', 'createdAt'])
          && incoming().keys().hasOnly(['description', 'amount', 'category', 'paymentSource', 'employeeId', 'employeeName', 'shiftId', 'note', 'rawVoiceText', 'createdAt'])
          && isValidExpenseData(incoming())
          && incoming().createdAt == request.time
          && (
            isSuperAdmin()
            || (
              (
                isStoreOwner(storeId)
                || (isActiveStaffForEmployee(storeId, incoming().employeeId) && incoming().category in ["Mercadería", "Servicios", "Otros"])
              )
              && storeHasActiveLicense(storeId)
            )
          );
        allow update: if isSignedIn()
          && isValidId(storeId) && isValidId(expenseId)
          && isValidExpenseData(incoming())
          && incoming().createdAt == existing().createdAt
          && incoming().employeeId == existing().employeeId
          && incoming().shiftId == existing().shiftId
          && incoming().diff(existing()).affectedKeys().hasOnly(['description', 'amount', 'category', 'paymentSource', 'note'])
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow delete: if isSignedIn() && isValidId(storeId) && isValidId(expenseId) && (isSuperAdmin() || isStoreOwner(storeId));
      }

      // ----------------------------------------------------------------
      // Catalogo / Productos: stores/{storeId}/catalog/{itemId}
      // ----------------------------------------------------------------
      match /catalog/{itemId} {
        allow get: if isSignedIn() && isValidId(storeId) && isValidId(itemId) && (
          isSuperAdmin()
          || isStoreOwner(storeId)
          || isActiveStaff(storeId)
        );
        allow list: if isSuperAdmin() || isStoreOwner(storeId) || isActiveStaff(storeId);
        allow create: if isSignedIn()
          && isValidId(storeId) && isValidId(itemId)
          && incoming().keys().hasAll(['name', 'normalizedKey', 'referencePrice', 'updatedAt'])
          && incoming().keys().hasOnly(['name', 'normalizedKey', 'barcode', 'referencePrice', 'note', 'trackStock', 'stock', 'lowStockThreshold', 'photoBase64', 'photoUrl', 'salesCount', 'totalRevenue', 'updatedAt'])
          && isValidCatalogData(incoming())
          && incoming().updatedAt == request.time
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow update: if isSignedIn()
          && isValidId(storeId) && isValidId(itemId)
          && isValidCatalogData(incoming())
          && incoming().updatedAt == request.time
          && incoming().diff(existing()).affectedKeys().hasOnly(['name', 'normalizedKey', 'barcode', 'referencePrice', 'note', 'trackStock', 'stock', 'lowStockThreshold', 'photoBase64', 'photoUrl', 'salesCount', 'totalRevenue', 'updatedAt'])
          && (isSuperAdmin() || isStoreOwner(storeId));
        allow delete: if isSignedIn() && isValidId(storeId) && isValidId(itemId) && (isSuperAdmin() || isStoreOwner(storeId));
      }
    }
  }
}
`,
  },
  {
    path: 'firestore.indexes.json',
    name: 'firestore.indexes.json',
    language: 'json',
    category: 'security',
    summary: 'Índices compuestos para filtrar tiendas free_trial y ordenar ventas/turnos.',
    content: `{
  "indexes": [
    {
      "collectionGroup": "stores",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "licensePlan", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "stores",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "licenseStatus", "order": "ASCENDING" },
        { "fieldPath": "updatedAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "sales",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "shiftId", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "shifts",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "employeeId", "order": "ASCENDING" },
        { "fieldPath": "openedAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "expenses",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "shiftId", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "DESCENDING" }
      ]
    }
  ],
  "fieldOverrides": []
}
`,
  },
  {
    path: 'README.md',
    name: 'README.md',
    language: 'markdown',
    category: 'gradle',
    summary: 'Guía rápida para configurar Firebase, subir a GitHub y descargar el APK debug.',
    content: `# VozCaja POS (Android + Firebase Firestore)

Base completa en **Kotlin + Jetpack Compose (Material 3)** para bodegas y tiendas de ropa, lista para compilar en APK debug mediante GitHub Actions (\`./gradlew assembleDebug\`).

## 1. Configuración en Firebase Console
1. Crea un proyecto en Firebase Console y agrega una app Android con package \`pe.vozcaja.pos\` (y \`pe.vozcaja.pos.debug\` para builds debug).
2. Descarga \`google-services.json\` y colócalo en \`app/google-services.json\` (o guárdalo en base64 como secreto \`GOOGLE_SERVICES_JSON_BASE64\` en GitHub Actions).
3. Habilita **Authentication > Google Sign-In** y copia el **Web Client ID** en \`GOOGLE_WEB_CLIENT_ID\`.
4. Crea la base **Firestore** y despliega \`firestore.rules\` e \`firestore.indexes.json\`.
5. Crea manualmente dos documentos iniciales:
   - \`config/trial\`: \`{ trialCap: 100, registeredTrialCount: 0, supportWhatsapp: "51987654321" }\`
   - \`admins/{tu-uid-de-firebase}\`: \`{ role: "superadmin" }\`

## 2. Seguridad del PIN y acceso de colaboradores
- Nunca se guarda un PIN en texto plano: \`PinHasher.kt\` usa **PBKDF2WithHmacSHA256** (100,000 iteraciones + sal aleatoria de 16 bytes) y comparación en tiempo constante (\`MessageDigest.isEqual\`).
- \`firestore.rules\` rechaza cualquier escritura que contenga campos \`pin\`, \`rawPin\`, \`plainPin\` o \`password\` y valida el formato \`pbkdf2$iter$salt$hash\`.
- **Nota de producción para colaboradores:** En esta base los colaboradores se validan dentro de un dispositivo de tienda ya autenticado (o vía código de tienda). Para un despliegue multi-dispositivo estricto donde el celular del colaborador no comparte sesión Google con el dueño, agrega una **Cloud Function HTTPS callable** (\`verifyEmployeePin\`) que valide el hash en servidor y emita un **Custom Token** con claim \`{ storeId, employeeId, role: "employee" }\`, evitando exponer \`pinHash\` al cliente.

## 3. Compilar APK en GitHub Actions
Sube este proyecto a GitHub y ejecuta la acción **Compilar APK Debug (Android)**. No necesitas keystore local; el artefacto \`vozcaja-pos-debug-apk\` se descarga directo desde la pestaña **Actions**.
`,
  },
];
