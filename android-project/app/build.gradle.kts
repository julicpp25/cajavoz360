plugins {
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
            "\"${System.getenv("GOOGLE_WEB_CLIENT_ID") ?: "41449749934-pb3k0nuuoh2m0uule37bi4di8jdtf9as.apps.googleusercontent.com"}\""
        )
        buildConfigField(
            "String",
            "FIRESTORE_DATABASE_ID",
            "\"${System.getenv("FIRESTORE_DATABASE_ID") ?: "ai-studio-vozcajaposstudio-78b6fef7-6ed2-48ba-bbca-a6d94fc4ae85"}\""
        )
        buildConfigField(
            "String",
            "SUPPORT_WHATSAPP",
            "\"${System.getenv("SUPPORT_WHATSAPP") ?: "51987654321"}\""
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
