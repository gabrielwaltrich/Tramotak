plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

android {
    namespace = "io.github.gabrielwaltrich.tramotak"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.gabrielwaltrich.tramotak"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"

        // ID do cliente OAuth do tipo Android (Google Cloud). Não é segredo; vem de -PgoogleAndroidClientId=... ou da
        // variável de ambiente (o CI usa uma variável do repositório). Sem ele o login fica desligado no app.
        val clientId = (project.findProperty("googleAndroidClientId") as String?)
            ?: System.getenv("TRAMOTAK_GOOGLE_ANDROID_CLIENT_ID")
            ?: ""
        buildConfigField("String", "GOOGLE_CLIENT_ID", "\"$clientId\"")
        // O Google redireciona para `com.googleusercontent.apps.<parte do id antes de .apps.googleusercontent.com>:/oauth2redirect`.
        val scheme = clientId.removeSuffix(".apps.googleusercontent.com").let { if (it.isEmpty()) "unset" else "com.googleusercontent.apps.$it" }
        manifestPlaceholders["appAuthRedirectScheme"] = scheme
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // A assinatura do APK de release vem do CI (segredos do GitHub); sem ela, o release sai sem assinar.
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

    testOptions { unitTests.isIncludeAndroidResources = true }

    sourceSets {
        // Os vetores de sincronização são compartilhados com o desktop (tests/sync-vectors).
        getByName("test").resources.srcDirs("../../tests/sync-vectors", "../../tests/scan-vectors", "../../tests/srs-vectors")
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.appauth)
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.ui)
    implementation(libs.androidx.work.runtime)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
}
