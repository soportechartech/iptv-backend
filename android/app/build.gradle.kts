plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Versión: en GitHub Actions usa el número de ejecución, así cada APK nuevo tiene versionCode mayor (OTA)
val runNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
val apiUrl = (project.findProperty("astralApiUrl") as String?)?.trimEnd('/') ?: "https://chartech.jaglion-caiman.ts.net:8443"

// Firma estable (necesaria para que las actualizaciones se instalen encima de la versión anterior)
val ksFile = System.getenv("ASTRAL_KEYSTORE_FILE")
val hasKeystore = !ksFile.isNullOrBlank() && file(ksFile).exists()

android {
    namespace = "com.astraltv.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.astraltv.app"
        minSdk = 21
        targetSdk = 35
        versionCode = runNumber
        versionName = "1.0.$runNumber"
        buildConfigField("String", "API_BASE_URL", "\"$apiUrl\"")
        vectorDrawables.useSupportLibrary = true
    }

    signingConfigs {
        if (hasKeystore) {
            create("release") {
                storeFile = file(ksFile!!)
                storePassword = System.getenv("ASTRAL_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ASTRAL_KEY_ALIAS") ?: "astraltv"
                keyPassword = System.getenv("ASTRAL_KEY_PASSWORD") ?: System.getenv("ASTRAL_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasKeystore) signingConfig = signingConfigs.getByName("release")
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.media3:media3-ui:1.5.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("io.coil-kt:coil-compose:2.7.0")
}
