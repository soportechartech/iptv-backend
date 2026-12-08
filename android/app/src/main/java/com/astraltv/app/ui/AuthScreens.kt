package com.astraltv.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.astraltv.app.Api
import com.astraltv.app.ApiException
import com.astraltv.app.Store
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
private fun authBgBrush() = Brush.verticalGradient(listOf(AstralColors.Panel2, AstralColors.Bg))

/** Pantalla de la TV: muestra un código de 6 dígitos y espera a que el cliente lo active desde el celular. */
@Composable
fun PairScreen(onToken: (String) -> Unit, onUsePassword: () -> Unit) {
    var display by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var remaining by remember { mutableStateOf(0) }
    val focus = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        while (true) {
            try {
                error = null
                val p = Api.pairStart()
                display = p.display
                remaining = p.expiresIn
                var elapsed = 0
                var result: String? = null
                while (elapsed < p.expiresIn && result == null) {
                    delay(3000); elapsed += 3; remaining = (p.expiresIn - elapsed).coerceAtLeast(0)
                    result = try { Api.pairPoll(p) } catch (e: ApiException) { if (e.status == 0) null else throw e }
                }
                if (result != null && result != "expired") { onToken(result); return@LaunchedEffect }
            } catch (e: ApiException) {
                display = null
                error = e.message
                delay(5000)
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    Box(Modifier.fillMaxSize().background(authBgBrush()).padding(24.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
            BrandMark(Store.brand, 34)
            Text("Vinculá este equipo", fontSize = 22.sp, color = AstralColors.Text, fontWeight = FontWeight.SemiBold)
            Text(
                "Desde tu celular entrá a\n${Api.base.removePrefix("https://")}/activar\ny escribí este código:",
                fontSize = 17.sp, color = AstralColors.Muted, textAlign = TextAlign.Center,
            )
            Box(
                Modifier.background(AstralColors.Panel, RoundedCornerShape(16.dp)).padding(horizontal = 36.dp, vertical = 18.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    display ?: "··· ···", fontSize = 56.sp, fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold, color = AstralColors.Accent, letterSpacing = 6.sp,
                )
            }
            when {
                error != null -> Text(error!! + " · reintentando…", color = AstralColors.Danger, fontSize = 15.sp)
                display != null -> Text("El código se renueva solo · vence en ${remaining / 60}:${"%02d".format(remaining % 60)}", color = AstralColors.Muted, fontSize = 14.sp)
            }
            AButton("Ingresar con usuario y clave", onUsePassword, Modifier.focusRequester(focus), primary = false)
        }
    }
}

/** Ingreso con usuario y clave (más cómodo en celular). */
@Composable
fun LoginScreen(onToken: (String) -> Unit, onUseCode: () -> Unit) {
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun submit() {
        if (busy || user.isBlank() || pass.isBlank()) { error = "Completá usuario y clave"; return }
        busy = true; error = null
        scope.launch {
            try { onToken(Api.login(user, pass)) }
            catch (e: ApiException) { error = e.message }
            finally { busy = false }
        }
    }

    Box(Modifier.fillMaxSize().background(authBgBrush()).padding(24.dp), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            BrandMark(Store.brand, 34)
            Text("Ingresá con los datos que te pasamos por WhatsApp", color = AstralColors.Muted, fontSize = 15.sp, textAlign = TextAlign.Center)
            OutlinedTextField(
                value = user, onValueChange = { user = it }, label = { Text("Usuario") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = pass, onValueChange = { pass = it }, label = { Text("Clave") }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { submit() }),
                modifier = Modifier.fillMaxWidth(),
            )
            if (error != null) Text(error!!, color = AstralColors.Danger, fontSize = 15.sp)
            AButton(if (busy) "Ingresando…" else "Ingresar", { submit() }, Modifier.fillMaxWidth())
            Row { AButton("Vincular con código (TV)", onUseCode, primary = false) }
        }
    }
}
