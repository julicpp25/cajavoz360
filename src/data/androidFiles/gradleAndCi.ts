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
            "\\"\${System.getenv("GOOGLE_WEB_CLIENT_ID") ?: "REEMPLAZAR_WEB_CLIENT_ID.apps.googleusercontent.com"}\\""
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
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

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
    summary: 'Reglas endurecidas: prohíben PIN en texto plano, validan formato pinHash, controlan trialCap=100, rol superadmin y licencia activa al vender.',
    content: `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ------------------------------------------------------------------
    // Primitivas de identidad y validación
    // ------------------------------------------------------------------
    function isSignedIn() {
      return request.auth != null;
    }

    function isSuperAdmin() {
      return isSignedIn() && (
        (
          exists(/databases/$(database)/documents/admins/$(request.auth.uid))
          && get(/databases/$(database)/documents/admins/$(request.auth.uid)).data.role == "superadmin"
        )
        || (
          request.auth.token.email == "juliocporrasp1985@gmail.com"
          && request.auth.token.email_verified == true
        )
      );
    }

    function isStoreOwner(storeId) {
      return isSignedIn()
        && exists(/databases/$(database)/documents/stores/$(storeId))
        && get(/databases/$(database)/documents/stores/$(storeId)).data.ownerUid == request.auth.uid;
    }

    function storeHasActiveLicense(storeId) {
      let s = get(/databases/$(database)/documents/stores/$(storeId)).data;
      return s.licenseStatus == "active" && s.isAdminBlocked == false;
    }

    // Formato obligatorio: pbkdf2$<iteraciones>$<saltHex16B>$<hashHex32B>
    function isValidPinHash(value) {
      return value is string
        && value.matches('^pbkdf2\\\\$[0-9]{5,7}\\\\$[0-9a-f]{32}\\\\$[0-9a-f]{64}$');
    }

    // Garantiza que nunca se persista un PIN en texto plano
    function hasNoPlaintextPin(data) {
      return !('pin' in data.keys())
        && !('rawPin' in data.keys())
        && !('password' in data.keys())
        && !('plainPin' in data.keys());
    }

    function isValidLicenseStatus(status) {
      return status in ["active", "suspended", "expired"];
    }

    function isValidLicensePlan(plan) {
      return plan in ["free_trial", "free"];
    }

    // ------------------------------------------------------------------
    // Colección de administradores: solo lectura propia, gestión consola/admin
    // ------------------------------------------------------------------
    match /admins/{uid} {
      allow get: if isSignedIn() && request.auth.uid == uid;
      allow list, create, update, delete: if false;
    }

    // ------------------------------------------------------------------
    // Límite global de tiendas de prueba (trialCap = 100)
    // ------------------------------------------------------------------
    match /config/trial {
      allow get: if isSignedIn();
      allow update: if isSuperAdmin()
        || (
          // Incremento atómico exactamente +1 durante el alta de tienda free_trial
          isSignedIn()
          && request.resource.data.diff(resource.data).affectedKeys()
               .hasOnly(['registeredTrialCount', 'updatedAt'])
          && request.resource.data.registeredTrialCount == resource.data.registeredTrialCount + 1
          && request.resource.data.registeredTrialCount <= resource.data.trialCap
        );
      allow create, delete: if isSuperAdmin();
    }

    // ------------------------------------------------------------------
    // Índice único de código de tienda (evita códigos duplicados)
    // storeCodes/{code} -> { storeId, active }
    // ------------------------------------------------------------------
    match /storeCodes/{code} {
      // Permite resolver el codigoTienda antes de vincular turno de colaborador
      allow get: if true;
      allow list: if isSuperAdmin();
      allow create: if isSignedIn()
        && request.resource.data.keys().hasAll(['storeId', 'active'])
        && request.resource.data.storeId is string
        && code.matches('^[A-Z]{3}-[A-Z0-9]{4}$');
      allow update, delete: if isSuperAdmin()
        || isStoreOwner(resource.data.storeId);
    }

    // ------------------------------------------------------------------
    // Tiendas: stores/{storeId}
    // ------------------------------------------------------------------
    match /stores/{storeId} {
      // El dueño ve su tienda; el superadmin lista y gestiona todas.
      // Nota: para login de colaborador por codigoTienda, resuelve storeId vía storeCodes/{code}.
      allow get: if isSuperAdmin() || (isSignedIn() && resource.data.ownerUid == request.auth.uid);
      allow list: if isSuperAdmin()
        || (isSignedIn() && resource.data.ownerUid == request.auth.uid);

      allow create: if isSignedIn()
        && hasNoPlaintextPin(request.resource.data)
        && request.resource.data.ownerUid == request.auth.uid
        && request.resource.data.ownerEmail == request.auth.token.email
        && request.resource.data.code is string
        && request.resource.data.code.matches('^[A-Z]{3}-[A-Z0-9]{4}$')
        && request.resource.data.name is string
        && request.resource.data.name.size() >= 2
        && request.resource.data.name.size() <= 80
        && request.resource.data.whatsapp is string
        && isValidPinHash(request.resource.data.pinHash)
        && request.resource.data.licenseStatus == "active"
        && request.resource.data.licensePlan == "free_trial"
        && request.resource.data.isAdminBlocked == false
        // Verifica atomicidad contra config/trial (máximo 100 tiendas free_trial)
        && getAfter(/databases/$(database)/documents/config/trial).data.registeredTrialCount
           <= get(/databases/$(database)/documents/config/trial).data.trialCap
        && getAfter(/databases/$(database)/documents/config/trial).data.registeredTrialCount
           == get(/databases/$(database)/documents/config/trial).data.registeredTrialCount + 1;

      allow update: if isSuperAdmin()
        || (
          isSignedIn()
          && resource.data.ownerUid == request.auth.uid
          && hasNoPlaintextPin(request.resource.data)
          // El dueño NO puede alterar campos de licencia ni bloqueo administrativo
          && !request.resource.data.diff(resource.data).affectedKeys()
                .hasAny(['licenseStatus', 'licensePlan', 'isAdminBlocked', 'ownerUid', 'ownerEmail', 'code'])
          && isValidPinHash(request.resource.data.pinHash)
        );

      allow delete: if isSuperAdmin();

      // ----------------------------------------------------------------
      // Colaboradores: stores/{storeId}/employees/{empId}
      // ----------------------------------------------------------------
      match /employees/{empId} {
        allow read: if isSuperAdmin() || isStoreOwner(storeId);
        allow create: if (isSuperAdmin() || isStoreOwner(storeId))
          && hasNoPlaintextPin(request.resource.data)
          && request.resource.data.name is string
          && request.resource.data.name.size() >= 2
          && isValidPinHash(request.resource.data.pinHash)
          && request.resource.data.active is bool;
        allow update: if (isSuperAdmin() || isStoreOwner(storeId))
          && hasNoPlaintextPin(request.resource.data)
          && isValidPinHash(request.resource.data.pinHash);
        allow delete: if isSuperAdmin() || isStoreOwner(storeId);
      }

      // ----------------------------------------------------------------
      // Turnos: stores/{storeId}/shifts/{shiftId}
      // ----------------------------------------------------------------
      match /shifts/{shiftId} {
        allow read: if isSuperAdmin() || isStoreOwner(storeId);
        allow create: if (isSuperAdmin() || isStoreOwner(storeId))
          && storeHasActiveLicense(storeId)
          && request.resource.data.employeeId is string
          && request.resource.data.employeeName is string
          && request.resource.data.totalSales == 0
          && request.resource.data.sentWhatsapp == false;
        allow update: if (isSuperAdmin() || isStoreOwner(storeId))
          && storeHasActiveLicense(storeId);
        allow delete: if isSuperAdmin();
      }

      // ----------------------------------------------------------------
      // Ventas por voz: stores/{storeId}/sales/{saleId}
      // ----------------------------------------------------------------
      match /sales/{saleId} {
        allow read: if isSuperAdmin() || isStoreOwner(storeId);
        // Bloquea registro de ventas si la licencia está suspended, expired o bloqueada
        allow create: if (isSuperAdmin() || isStoreOwner(storeId))
          && storeHasActiveLicense(storeId)
          && request.resource.data.amount is number
          && request.resource.data.amount > 0
          && request.resource.data.amount < 100000
          && request.resource.data.rawVoiceText is string
          && request.resource.data.itemName is string
          && request.resource.data.shiftId is string;
        // Permite asignar código de barras/QR en Fase 2
        allow update: if (isSuperAdmin() || isStoreOwner(storeId))
          && request.resource.data.diff(resource.data).affectedKeys()
               .hasOnly(['barcode', 'itemName']);
        allow delete: if isSuperAdmin();
      }

      // ----------------------------------------------------------------
      // Catálogo estructurado (Fase 2: orden asíncrono)
      // ----------------------------------------------------------------
      match /catalog/{itemId} {
        allow read: if isSuperAdmin() || isStoreOwner(storeId);
        allow create, update: if isSuperAdmin() || isStoreOwner(storeId);
        allow delete: if isSuperAdmin() || isStoreOwner(storeId);
      }
    }

    // Denegación por defecto
    match /{document=**} {
      allow read, write: if false;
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
