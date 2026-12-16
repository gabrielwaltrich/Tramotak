package io.github.gabrielwaltrich.tramotak.ui

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Aparência completa (porta de `src/shared/appearance.ts`):
 * 5 temas (Grafite, Meia-noite, Azul-marinho, Claro, Papel + Sistema), 8 cores de destaque,
 * 5 estilos prontos, Material You (Android 12+), tamanho da fonte, serifa e animações reduzidas.
 */
@Serializable
data class Appearance(
    val theme: String = "system", // system, dark, midnight, navy, light, paper
    val accent: String = "blue",  // blue, purple, cyan, green, amber, orange, pink, graphite
    val density: String = "normal", // compact, normal, large
    val font: String = "sans",    // sans, serif
    val dynamicColor: Boolean = false,
    val reduceMotion: Boolean = false,
)

data class ThemeDef(val id: String, val label: String, val dark: Boolean, val bg: Long, val surface: Long, val surfaceVar: Long)
data class AccentDef(val id: String, val label: String, val darkHex: Long, val lightHex: Long)
data class AppearancePreset(val id: String, val label: String, val values: Appearance)

object AppearanceCatalog {
    val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    val THEMES = listOf(
        ThemeDef("system", "Sistema", true, 0xFF171717, 0xFF1F1F1F, 0xFF2A2A2A),
        ThemeDef("dark", "Grafite", true, 0xFF0B0B0F, 0xFF1B1B24, 0xFF272734),
        ThemeDef("midnight", "Meia-noite", true, 0xFF000000, 0xFF141418, 0xFF1E1E24),
        ThemeDef("navy", "Azul-marinho", true, 0xFF0A1020, 0xFF16213A, 0xFF1F2D4D),
        ThemeDef("light", "Claro", false, 0xFFF7F7FA, 0xFFFFFFFF, 0xFFEBEBF2),
        ThemeDef("paper", "Papel", false, 0xFFF4EFE4, 0xFFFBF8F1, 0xFFEAE2D0),
    )

    val ACCENTS = listOf(
        AccentDef("blue", "Azul", 0xFF6B9EFF, 0xFF1A54C5),
        AccentDef("purple", "Roxo", 0xFFAE8DF9, 0xFF6E34D3),
        AccentDef("cyan", "Ciano", 0xFF22C3EE, 0xFF0C647C),
        AccentDef("green", "Verde", 0xFF34D399, 0xFF03684C),
        AccentDef("amber", "Âmbar", 0xFFFBBF24, 0xFF954507),
        AccentDef("orange", "Laranja", 0xFFFB923C, 0xFFA3370A),
        AccentDef("pink", "Rosa", 0xFFF472B6, 0xFFAF1656),
        AccentDef("graphite", "Grafite", 0xFFD4D4D8, 0xFF3F3F46),
    )

    val PRESETS = listOf(
        AppearancePreset("tramotak", "Tramotak", Appearance("dark", "blue", "normal", "sans")),
        AppearancePreset("focus", "Foco", Appearance("midnight", "graphite", "compact", "sans", reduceMotion = true)),
        AppearancePreset("night", "Noturno azul", Appearance("navy", "cyan", "normal", "sans")),
        AppearancePreset("reading", "Leitura", Appearance("paper", "amber", "large", "serif")),
        AppearancePreset("light", "Claro", Appearance("light", "blue", "normal", "sans")),
    )

    fun isDark(a: Appearance, systemDark: Boolean): Boolean {
        val id = if (a.theme == "system") (if (systemDark) "dark" else "light") else a.theme
        return (THEMES.firstOrNull { it.id == id } ?: THEMES[1]).dark
    }

    fun parse(raw: String?): Appearance =
        raw?.let { runCatching { json.decodeFromString<Appearance>(it) }.getOrNull() } ?: Appearance()

    fun encode(a: Appearance): String = json.encodeToString(a)
}

@Composable
fun TramotakTheme(appearance: Appearance = Appearance(), content: @Composable () -> Unit) {
    val systemDark = isSystemInDarkTheme()
    val effectiveThemeId = if (appearance.theme == "system") (if (systemDark) "dark" else "light") else appearance.theme
    val themeDef = AppearanceCatalog.THEMES.firstOrNull { it.id == effectiveThemeId } ?: AppearanceCatalog.THEMES[1]
    val accentDef = AppearanceCatalog.ACCENTS.firstOrNull { it.id == appearance.accent } ?: AppearanceCatalog.ACCENTS[0]
    val context = LocalContext.current

    val colors = if (appearance.dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        if (themeDef.dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    } else if (themeDef.dark) {
        darkColorScheme(
            primary = Color(accentDef.darkHex),
            onPrimary = Color(0xFF0B1B3A),
            background = Color(themeDef.bg),
            surface = Color(themeDef.surface),
            surfaceVariant = Color(themeDef.surfaceVar),
            onBackground = Color(0xFFEDEDED),
            onSurface = Color(0xFFEDEDED),
            onSurfaceVariant = Color(0xFFB5B5B5),
        )
    } else {
        lightColorScheme(
            primary = Color(accentDef.lightHex),
            onPrimary = Color.White,
            background = Color(themeDef.bg),
            surface = Color(themeDef.surface),
            surfaceVariant = Color(themeDef.surfaceVar),
            onBackground = Color(0xFF1A1A1F),
            onSurface = Color(0xFF1A1A1F),
            onSurfaceVariant = Color(0xFF52525B),
        )
    }

    val scale = when (appearance.density) { "compact" -> 0.92f; "large" -> 1.12f; else -> 1f }
    val family = if (appearance.font == "serif") FontFamily.Serif else FontFamily.SansSerif
    val base = Typography()
    val typography = Typography(
        displayLarge = base.displayLarge.copy(fontFamily = family, fontSize = base.displayLarge.fontSize * scale),
        headlineMedium = base.headlineMedium.copy(fontFamily = family, fontSize = base.headlineMedium.fontSize * scale),
        headlineSmall = base.headlineSmall.copy(fontFamily = family, fontSize = base.headlineSmall.fontSize * scale),
        titleLarge = base.titleLarge.copy(fontFamily = family, fontSize = base.titleLarge.fontSize * scale),
        titleMedium = base.titleMedium.copy(fontFamily = family, fontSize = base.titleMedium.fontSize * scale),
        titleSmall = base.titleSmall.copy(fontFamily = family, fontSize = base.titleSmall.fontSize * scale),
        bodyLarge = base.bodyLarge.copy(fontFamily = family, fontSize = base.bodyLarge.fontSize * scale),
        bodyMedium = base.bodyMedium.copy(fontFamily = family, fontSize = base.bodyMedium.fontSize * scale),
        bodySmall = base.bodySmall.copy(fontFamily = family, fontSize = base.bodySmall.fontSize * scale),
        labelLarge = base.labelLarge.copy(fontFamily = family, fontSize = base.labelLarge.fontSize * scale),
        labelMedium = base.labelMedium.copy(fontFamily = family, fontSize = base.labelMedium.fontSize * scale),
        labelSmall = base.labelSmall.copy(fontFamily = family, fontSize = base.labelSmall.fontSize * scale),
    )

    MaterialTheme(colorScheme = colors, typography = typography, content = content)
}

/** Paleta das capas coloridas dos cursos (cor estável a partir do título/id). */
val CoverColors = listOf(0xFF3B6FE0, 0xFF8A4FD6, 0xFFD6558A, 0xFFE0703B, 0xFF2E9E6B, 0xFF1E9BB0, 0xFFB08A1E, 0xFF6B7A8F).map { Color(it) }
fun coverColor(key: String): Color = CoverColors[Math.floorMod(key.hashCode(), CoverColors.size)]
