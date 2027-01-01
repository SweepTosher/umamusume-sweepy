import java.io.File
import java.io.IOException

plugins {
    id("com.android.application")
}

val rawRepoVersion = providers.fileContents(
    rootProject.layout.projectDirectory.file("../VERSION")
).asText.get().trim()

fun computeVersionCode(ver: String): Int {
    val m = Regex("""^[vV]?(\d{1,4})(?:\.(\d{1,4}))?(?:\.(\d{1,4}))?$""").matchEntire(ver.trim())
        ?: error("Invalid VERSION '$ver'")
    val major = m.groupValues[1].toInt()
    val minor = m.groupValues[2].ifEmpty { "0" }.toInt()
    val patch = m.groupValues[3].ifEmpty { "0" }.toInt()
    require(minor in 0..99 && patch in 0..99) { "minor/patch must be 0..99 in '$ver'" }
    return major * 10000 + minor * 100 + patch
}

val webAssets = layout.buildDirectory.dir("generated/sweepyAssets")
val prepareWebAssets = tasks.register<Exec>("prepareWebAssets") {
    val script = rootDir.resolve("pack_assets.py")
    inputs.file(script)
    inputs.files(fileTree(rootDir.resolve("../public")) { exclude("styles.css") })
    outputs.dir(webAssets)
    doFirst { delete(webAssets.get().asFile) }
    commandLine("uv", "run", "--no-project")
    if (gradle.startParameter.isOffline) args("--offline")
    args("--with", "Pillow==12.1.1", script.absolutePath, webAssets.get().asFile)
}

val webStyles = layout.buildDirectory.dir("generated/sweepyStyles")
val compileStyles = tasks.register<Exec>("compileStyles") {
    val source = rootDir.resolve("../public/styles.css")
    val output = webStyles.get().file("styles.css").asFile
    val cli = "postcss-cli@12.0.0"
    val layers = "@csstools/postcss-cascade-layers@6.0.2"
    inputs.file(source)
    inputs.property("compiler", "$cli $layers")
    outputs.file(output)
    commandLine(if (File.separatorChar == '\\') "npm.cmd" else "npm", "exec", "--yes", "--ignore-scripts")
    if (gradle.startParameter.isOffline) args("--offline")
    args("--package=$cli", "--package=$layers", "--", "postcss", source.absolutePath,
        "--use", "@csstools/postcss-cascade-layers", "--no-map", "-o", output.absolutePath)
}

tasks.named("preBuild") { dependsOn(prepareWebAssets, compileStyles) }

android {
    namespace = "top.mayano.sweepy"
    compileSdk = 35

    defaultConfig {
        applicationId = "top.mayano.sweepy"
        minSdk = 26
        targetSdk = 35
        val normalizedRawVer = rawRepoVersion.removePrefix("v").removePrefix("V")
        val resolvedVersionName = providers.gradleProperty("versionName").orNull?.trim()
            ?.takeIf { it.isNotEmpty() } ?: "v$normalizedRawVer"
        versionName = resolvedVersionName
        versionCode = providers.gradleProperty("versionCode").orNull?.toIntOrNull()
            ?: computeVersionCode(resolvedVersionName)
    }

    signingConfigs {
        val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
        if (!ksPath.isNullOrBlank() && File(ksPath).isFile) {
            create("release") {
                storeFile = File(ksPath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASS") ?: ""
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("ANDROID_KEY_PASS") ?: ""
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.findByName("release")
                ?: if (providers.gradleProperty("fallbackDebugSign").orNull == "true") {
                    signingConfigs.getByName("debug")
                } else {
                    null
                }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets {
        getByName("main") {
            assets.directories.addAll(listOf(webAssets.get().asFile.absolutePath, webStyles.get().asFile.absolutePath, "../../sweepy/data"))
        }
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/INDEX.LIST",
                "META-INF/*.kotlin_module",
                "META-INF/LICENSE*",
                "META-INF/NOTICE*",
            )
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(project(":core"))
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.squareup.okhttp3:okhttp:5.3.2")
}

val syncPortraits = providers.gradleProperty("syncPortraits").orNull == "true"

val syncOfficialPortraits = tasks.register("syncOfficialPortraits") {
    val script = rootDir.resolve("../scripts/prepare_portraits.py")
    val offline = gradle.startParameter.isOffline
    onlyIf { !offline }
    doLast {
        val python = if (File.separatorChar == '\\') "python" else "python3"
        try {
            val sync = ProcessBuilder(python, script.absolutePath, "--official")
                .redirectErrorStream(true).start()
            sync.inputStream.bufferedReader().useLines { lines -> lines.forEach { logger.lifecycle(it) } }
            if (sync.waitFor() != 0) logger.warn("Portrait sync incomplete. Using available portraits.")
        } catch (e: IOException) {
            logger.warn("Using bundled portraits. Could not run portrait sync: ${e.message}")
        }
    }
}

if (syncPortraits) {
    prepareWebAssets.configure { dependsOn(syncOfficialPortraits) }
}
