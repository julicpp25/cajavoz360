import type { AndroidFile } from '../../types/pos';
import { COMPOSE_SCREEN_FILES } from './composeScreens';
import { CORE_AND_DATA_FILES } from './coreAndData';
import { GRADLE_AND_CI_FILES } from './gradleAndCi';

export const ALL_ANDROID_FILES: AndroidFile[] = [
  ...GRADLE_AND_CI_FILES,
  ...CORE_AND_DATA_FILES,
  ...COMPOSE_SCREEN_FILES,
];

export const PROJECT_TREE_SUMMARY = `vozcaja-pos-android/
├── .github/workflows/
│   └── android-debug-apk.yml
├── gradle/
│   └── libs.versions.toml
├── app/
│   ├── build.gradle.kts
│   ├── proguard-rules.pro
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── res/values/
│       │   ├── strings.xml
│       │   └── themes.xml
│       └── java/pe/vozcaja/pos/
│           ├── VozCajaApp.kt
│           ├── MainActivity.kt
│           ├── core/
│           │   ├── barcode/QrBarcodeHelper.kt
│           │   ├── export/ReportExportHelper.kt
│           │   ├── security/PinHasher.kt
│           │   ├── voice/VoiceSaleParser.kt
│           │   └── whatsapp/WhatsappShareHelper.kt
│           ├── data/
│           │   ├── model/PosModels.kt
│           │   └── repository/
│           │       ├── FirestoreRepository.kt
│           │       └── GoogleAccountPicker.kt
│           └── ui/
│               ├── theme/Theme.kt
│               ├── navigation/AppNavHost.kt
│               ├── auth/
│               │   ├── AuthViewModel.kt
│               │   ├── RoleSelectorScreen.kt
│               │   ├── OwnerAuthScreen.kt
│               │   └── EmployeeAuthScreen.kt
│               ├── license/LicenseBlockedScreen.kt
│               ├── home/MainHomeScreen.kt
│               ├── store/MyStoreScreen.kt
│               ├── pos/ShiftPosScreen.kt
│               ├── catalog/CatalogCleanupScreen.kt
│               └── admin/AdminDashboardScreen.kt
├── build.gradle.kts
├── settings.gradle.kts
├── gradle.properties
├── firestore.rules
├── firestore.indexes.json
└── README.md`;
