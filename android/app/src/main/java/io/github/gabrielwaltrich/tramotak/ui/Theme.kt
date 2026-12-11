package io.github.gabrielwaltrich.tramotak.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Mesmas cores de destaque do desktop (src/shared/appearance.ts): azul no escuro, azul mais fundo no claro.
private val Dark = darkColorScheme(
    primary = Color(0xFF6B9EFF),
    onPrimary = Color(0xFF0B1B3A),
    background = Color(0xFF171717),
    surface = Color(0xFF1F1F1F),
    surfaceVariant = Color(0xFF2A2A2A),
    onBackground = Color(0xFFEDEDED),
    onSurface = Color(0xFFEDEDED),
    onSurfaceVariant = Color(0xFFB5B5B5),
)
private val Light = lightColorScheme(primary = Color(0xFF1A54C5))

@Composable
fun TramotakTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (dark) Dark else Light, content = content)
}

/** Paleta das capas coloridas dos cursos (a mesma ideia do desktop: cor estável a partir do título). */
val CoverColors = listOf(0xFF3B6FE0, 0xFF8A4FD6, 0xFFD6558A, 0xFFE0703B, 0xFF2E9E6B, 0xFF1E9BB0, 0xFFB08A1E, 0xFF6B7A8F).map { Color(it) }
fun coverColor(key: String): Color = CoverColors[Math.floorMod(key.hashCode(), CoverColors.size)]
