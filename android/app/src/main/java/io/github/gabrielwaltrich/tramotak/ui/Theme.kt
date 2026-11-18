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
    background = Color(0xFF171717),
    surface = Color(0xFF1F1F1F),
    onBackground = Color(0xFFEDEDED),
    onSurface = Color(0xFFEDEDED),
)
private val Light = lightColorScheme(primary = Color(0xFF1A54C5))

@Composable
fun TramotakTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (dark) Dark else Light, content = content)
}
