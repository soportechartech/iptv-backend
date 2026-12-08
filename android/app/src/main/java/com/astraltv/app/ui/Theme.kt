package com.astraltv.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.astraltv.app.Store

object AstralColors {
    val Accent = Color(0xFF8A2BFF)   // Violeta principal
    val Accent2 = Color(0xFF5A00CC)  // Violeta oscuro

    val Bg: Color get() = if (Store.darkMode) Color(0xFF000000) else Color(0xFFFFFFFF)
    val Panel: Color get() = if (Store.darkMode) Color(0xFF110B1A) else Color(0xFFF5EEFF)
    val Panel2: Color get() = if (Store.darkMode) Color(0xFF1C122B) else Color(0xFFE9DBFF)
    val Focus: Color get() = if (Store.darkMode) Accent else Accent2
    val Text: Color get() = if (Store.darkMode) Color(0xFFFFFFFF) else Color(0xFF000000)
    val Muted: Color get() = if (Store.darkMode) Color(0xFFB8A8D4) else Color(0xFF4B3A66)
    val Danger: Color get() = if (Store.darkMode) Color(0xFFFF5C7A) else Color(0xFFC92A2A)
    val Ok: Color get() = if (Store.darkMode) Color(0xFF3DDC97) else Color(0xFF1B8A4B)
}

@Composable
fun AstralTheme(content: @Composable () -> Unit) {
    val scheme = if (Store.darkMode) {
        darkColorScheme(
            primary = AstralColors.Accent,
            onPrimary = Color.White,
            secondary = AstralColors.Accent2,
            onSecondary = Color.White,
            background = AstralColors.Bg,
            onBackground = AstralColors.Text,
            surface = AstralColors.Panel,
            onSurface = AstralColors.Text,
            surfaceVariant = AstralColors.Panel2,
            onSurfaceVariant = AstralColors.Muted,
            error = AstralColors.Danger,
        )
    } else {
        lightColorScheme(
            primary = AstralColors.Accent,
            onPrimary = Color.White,
            secondary = AstralColors.Accent2,
            onSecondary = Color.White,
            background = AstralColors.Bg,
            onBackground = AstralColors.Text,
            surface = AstralColors.Panel,
            onSurface = AstralColors.Text,
            surfaceVariant = AstralColors.Panel2,
            onSurfaceVariant = AstralColors.Muted,
            error = AstralColors.Danger,
        )
    }
    MaterialTheme(colorScheme = scheme, content = content)
}
