package com.astraltv.app

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.astraltv.app.ui.AstralColors
import com.astraltv.app.ui.AstralTheme
import com.astraltv.app.ui.LoginScreen
import com.astraltv.app.ui.MainScreen
import com.astraltv.app.ui.PairScreen

private enum class Screen { Pair, Login, Main }

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val dark = Store.darkMode
            SideEffect {
                val style = if (dark) SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                else SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }
            AstralTheme { App(this) }
        }
    }
}

@Composable
private fun App(activity: ComponentActivity) {
    val signedOutScreen = if (Device.isTv) Screen.Pair else Screen.Login
    var screen by remember { mutableStateOf(if (Prefs.token != null) Screen.Main else signedOutScreen) }
    var notice by remember { mutableStateOf<String?>(null) }
    val lost by Api.sessionLost.collectAsState()

    fun signedIn(token: String) {
        Prefs.token = token
        Api.sessionLost.value = false
        Store.clear()
        screen = Screen.Main
    }

    fun signedOut() {
        Prefs.token = null
        Store.clear()
        screen = signedOutScreen
    }

    LaunchedEffect(lost) {
        if (lost && screen == Screen.Main) {
            notice = "Este equipo fue desvinculado. Volvé a ingresar."
            signedOut()
        }
    }
    LaunchedEffect(Unit) { Store.brand = Api.brand() }
    LaunchedEffect(screen) { if (screen == Screen.Main) Updater.check(force = false) }

    Box(Modifier.fillMaxSize().background(AstralColors.Bg)) {
        when (screen) {
            Screen.Pair -> PairScreen(onToken = ::signedIn, onUsePassword = { screen = Screen.Login })
            Screen.Login -> LoginScreen(onToken = ::signedIn, onUseCode = { screen = Screen.Pair })
            Screen.Main -> MainScreen(onLogout = ::signedOut)
        }
    }

    notice?.let { msg ->
        AlertDialog(
            onDismissRequest = { notice = null },
            confirmButton = { TextButton({ notice = null }) { Text("Entendido") } },
            title = { Text("Sesión cerrada") },
            text = { Text(msg) },
        )
    }

    Updater.offer?.let { v ->
        AlertDialog(
            onDismissRequest = { Updater.skip(v) },
            title = { Text("Nueva versión ${v.versionName}") },
            text = {
                Column {
                    Text(v.notes?.takeIf { it.isNotBlank() } ?: "Hay una actualización de AstralTV disponible.")
                    Updater.progress?.let { Text("\n$it", color = AstralColors.Accent) }
                }
            },
            confirmButton = { TextButton({ Updater.install(activity, v) }) { Text("Actualizar") } },
            dismissButton = if (v.mandatory) null else ({ TextButton({ Updater.skip(v) }) { Text("Después") } }),
        )
    }
}
