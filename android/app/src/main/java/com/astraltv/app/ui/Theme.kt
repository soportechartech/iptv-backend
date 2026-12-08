package com.astraltv.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object AstralColors {
    val Bg = Color(0xFF070816)
    val Panel = Color(0xFF12142B)
    val Panel2 = Color(0xFF1B1E3D)
    val Accent = Color(0xFF6D5DFC)
    val Accent2 = Color(0xFF2BB3FF)
    val Text = Color(0xFFF1F3FF)
    val Muted = Color(0xFF9AA3CF)
    val Danger = Color(0xFFFF5C7A)
    val Ok = Color(0xFF3DDC97)
}

@Composable
fun AstralTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = AstralColors.Accent2,
            onPrimary = Color.Black,
            secondary = AstralColors.Accent,
            background = AstralColors.Bg,
            onBackground = AstralColors.Text,
            surface = AstralColors.Panel,
            onSurface = AstralColors.Text,
            surfaceVariant = AstralColors.Panel2,
            onSurfaceVariant = AstralColors.Muted,
            error = AstralColors.Danger,
        ),
        content = content,
    )
}
