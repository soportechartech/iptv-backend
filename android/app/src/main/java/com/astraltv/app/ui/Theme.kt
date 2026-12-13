package com.astraltv.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.astraltv.app.Store

object AstralColors {
    val Accent = Color(0xFF8A2BFF)   // Violeta principal
    val Accent2 = Color(0xFF5A00CC)  // Violeta oscuro

    val Bg: Color get() = if (Store.darkMode) Color(0xFF000000) else Color(0xFFFFFFFF)
    val Panel: Color get() = if (Store.darkMode) Color(0xFF0E0917) else Color(0xFFF6F0FF)
    val Panel2: Color get() = if (Store.darkMode) Color(0xFF181028) else Color(0xFFECE0FF)
    val Panel3: Color get() = if (Store.darkMode) Color(0xFF221638) else Color(0xFFDFCCFF)
    val NavBg: Color get() = if (Store.darkMode) Color(0xF20E0917) else Color(0xF5FFFFFF)
    val Border: Color get() = if (Store.darkMode) Accent.copy(alpha = 0.28f) else Accent2.copy(alpha = 0.20f)
    val Focus: Color get() = if (Store.darkMode) Accent else Accent2
    val Text: Color get() = if (Store.darkMode) Color(0xFFFFFFFF) else Color(0xFF000000)
    val Muted: Color get() = if (Store.darkMode) Color(0xFFB8A8D4) else Color(0xFF4B3A66)
    val Danger: Color get() = if (Store.darkMode) Color(0xFFFF5C7A) else Color(0xFFC92A2A)
    val Live: Color get() = if (Store.darkMode) Color(0xFFFF3B6B) else Color(0xFFE11D48)
    val Ok: Color get() = if (Store.darkMode) Color(0xFF3DDC97) else Color(0xFF15803D)
}

object AstralBrushes {
    val primaryGradient: Brush
        get() = Brush.horizontalGradient(listOf(AstralColors.Accent, AstralColors.Accent2))

    val cardScrim: Brush = Brush.verticalGradient(
        0.0f to Color(0x14000000),
        0.52f to Color(0x38000000),
        1.0f to Color(0xE8000000),
    )

    fun heroBackdrop(): Brush = if (Store.darkMode) {
        Brush.linearGradient(
            listOf(
                Color(0xFF2B0E54),
                Color(0xFF140924),
                Color(0xFF06030C),
            ),
        )
    } else {
        Brush.linearGradient(
            listOf(
                Color(0xFFE5D2FF),
                Color(0xFFF3EAFF),
                Color(0xFFFAF7FF),
            ),
        )
    }

    fun authBackdrop(): Brush = if (Store.darkMode) {
        Brush.verticalGradient(listOf(Color(0xFF240A47), Color(0xFF0B0514), Color(0xFF000000)))
    } else {
        Brush.verticalGradient(listOf(Color(0xFFE6D4FF), Color(0xFFF7F2FF), Color(0xFFFFFFFF)))
    }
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
            outline = AstralColors.Border,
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
            outline = AstralColors.Border,
            error = AstralColors.Danger,
        )
    }
    MaterialTheme(colorScheme = scheme, content = content)
}
