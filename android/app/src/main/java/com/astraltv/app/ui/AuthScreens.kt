package com.astraltv.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.astraltv.app.Api
import com.astraltv.app.ApiException
import com.astraltv.app.Device
import com.astraltv.app.Store
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
private fun StepLine(num: String, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(24.dp).clip(CircleShape).background(AstralBrushes.primaryGradient),
            contentAlignment = Alignment.Center,
        ) {
            Text(num, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.ExtraBold)
        }
        Text(text, color = AstralColors.Muted, fontSize = 14.sp, lineHeight = 19.sp)
    }
}

@Composable
private fun PairCodeTiles(display: String?) {
    val digits = (display ?: "······").filter { it.isDigit() || it == '·' }.padEnd(6, '·').take(6)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        digits.forEachIndexed { i, ch ->
            if (i == 3) {
                Text("–", color = AstralColors.Muted, fontSize = 24.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 2.dp))
            }
            Box(
                Modifier
                    .width(44.dp)
                    .height(58.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(AstralBrushes.primaryGradient),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    ch.toString(),
                    color = Color.White,
                    fontSize = 28.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Black,
                )
            }
        }
    }
}

/** Pantalla de la TV: muestra un código de 6 dígitos en casillas iluminadas y espera activación desde el celular. */
@Composable
fun PairScreen(onToken: (String) -> Unit, onUsePassword: () -> Unit) {
    var display by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var remaining by remember { mutableStateOf(0) }
    val focus = remember { FocusRequester() }
    val wide = Device.isTv || LocalConfiguration.current.screenWidthDp >= 640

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

    val host = Api.base.removePrefix("https://").removePrefix("http://")
    val cardShape = RoundedCornerShape(24.dp)

    val infoBlock: @Composable (Modifier) -> Unit = { m ->
        Column(m, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            BrandMark(Store.brand, 30)
            Text("Vinculá tu TV en segundos", fontSize = 22.sp, color = AstralColors.Text, fontWeight = FontWeight.ExtraBold)
            StepLine("1", "Desde tu celular entrá a $host/activar")
            StepLine("2", "Escribí el código de 6 dígitos y tus datos")
            StepLine("3", "La pantalla ingresa sola automáticamente")
            Box(Modifier.padding(top = 6.dp)) {
                AButton("Ingresar con usuario y clave", onUsePassword, Modifier.focusRequester(focus), primary = false)
            }
        }
    }

    val codeBlock: @Composable (Modifier) -> Unit = { m ->
        Column(
            m
                .clip(RoundedCornerShape(18.dp))
                .background(AstralColors.Bg)
                .border(1.dp, AstralColors.Border, RoundedCornerShape(18.dp))
                .padding(horizontal = 20.dp, vertical = 22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                "CÓDIGO DE ACTIVACIÓN",
                color = AstralColors.Muted,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.2.sp,
            )
            PairCodeTiles(display)
            when {
                error != null -> Text("$error · reintentando…", color = AstralColors.Danger, fontSize = 13.sp, textAlign = TextAlign.Center)
                display != null -> PillBadge("Se renueva solo · vence en ${remaining / 60}:${"%02d".format(remaining % 60)}")
            }
        }
    }

    Box(
        Modifier.fillMaxSize().background(AstralBrushes.authBackdrop()).systemBarsPadding().padding(20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .widthIn(max = if (wide) 820.dp else 440.dp)
                .fillMaxWidth()
                .clip(cardShape)
                .background(AstralColors.Panel)
                .border(1.dp, AstralColors.Border, cardShape)
                .verticalScroll(rememberScrollState())
                .padding(if (wide) 28.dp else 20.dp),
        ) {
            if (wide) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(24.dp),
                ) {
                    infoBlock(Modifier.weight(1f))
                    codeBlock(Modifier.weight(1f))
                }
            } else {
                Column(
                    Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(18.dp),
                ) {
                    infoBlock(Modifier.fillMaxWidth())
                    codeBlock(Modifier.fillMaxWidth())
                }
            }
        }
    }
}

/** Ingreso con usuario y clave (ideal para celular). */
@Composable
fun LoginScreen(onToken: (String) -> Unit, onUseCode: () -> Unit) {
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var showPass by remember { mutableStateOf(false) }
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

    val cardShape = RoundedCornerShape(24.dp)
    val fieldShape = RoundedCornerShape(14.dp)
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = AstralColors.Accent,
        unfocusedBorderColor = AstralColors.Border,
        focusedContainerColor = AstralColors.Bg,
        unfocusedContainerColor = AstralColors.Bg,
        focusedTextColor = AstralColors.Text,
        unfocusedTextColor = AstralColors.Text,
        focusedLabelColor = AstralColors.Accent,
        unfocusedLabelColor = AstralColors.Muted,
        cursorColor = AstralColors.Accent,
    )

    Box(
        Modifier.fillMaxSize().background(AstralBrushes.authBackdrop()).systemBarsPadding().padding(20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier
                .widthIn(max = 420.dp)
                .fillMaxWidth()
                .clip(cardShape)
                .background(AstralColors.Panel)
                .border(1.dp, AstralColors.Border, cardShape)
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            BrandMark(Store.brand, 32)
            Text(
                "Ingresá con los datos que te pasamos por WhatsApp",
                color = AstralColors.Muted,
                fontSize = 14.sp,
                textAlign = TextAlign.Center,
            )
            OutlinedTextField(
                value = user,
                onValueChange = { user = it },
                label = { Text("Usuario") },
                singleLine = true,
                shape = fieldShape,
                colors = fieldColors,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = pass,
                onValueChange = { pass = it },
                label = { Text("Clave") },
                singleLine = true,
                shape = fieldShape,
                colors = fieldColors,
                visualTransformation = if (showPass) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = {
                    TextButton(onClick = { showPass = !showPass }) {
                        Text(if (showPass) "Ocultar" else "Ver", color = AstralColors.Accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { submit() }),
                modifier = Modifier.fillMaxWidth(),
            )
            if (error != null) {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(AstralColors.Danger.copy(alpha = 0.14f))
                        .border(1.dp, AstralColors.Danger.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                        .padding(10.dp),
                ) {
                    Text(error!!, color = AstralColors.Danger, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
            }
            AButton(if (busy) "Ingresando…" else "Ingresar", { submit() }, Modifier.fillMaxWidth())
            AButton("Vincular con código (TV)", onUseCode, Modifier.fillMaxWidth(), primary = false)
        }
    }
}
