package com.astraltv.app.ui

import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.astraltv.app.Api
import com.astraltv.app.ApiException
import com.astraltv.app.Device
import com.astraltv.app.Item
import com.astraltv.app.Playback
import com.astraltv.app.Series
import com.astraltv.app.Store
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

enum class Section(val label: String, val shortLabel: String, val icon: ImageVector) {
    Home("Inicio", "Inicio", Icons.Filled.Home),
    Live("TV en vivo", "TV", Icons.Filled.PlayArrow),
    Movies("Películas", "Películas", Icons.Filled.Star),
    Series("Series", "Series", Icons.AutoMirrored.Filled.List),
    Account("Mi cuenta", "Cuenta", Icons.Filled.Person),
}

/** Lo que se abre encima de una sección (ficha de película o de serie). */
sealed interface Detail {
    data class Movie(val item: Item) : Detail
    data class Show(val series: Series) : Detail
}

@Composable
fun MainScreen(onLogout: () -> Unit) {
    var section by remember { mutableStateOf(Section.Home) }
    var detail by remember { mutableStateOf<Detail?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var railOpen by remember { mutableStateOf(false) }
    var lastRailCloseMs by remember { mutableLongStateOf(0L) }
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    fun closeRail() {
        lastRailCloseMs = SystemClock.uptimeMillis()
        railOpen = false
    }

    LaunchedEffect(reload) {
        loadError = null
        try {
            Store.brand = Api.brand()
            val me = Api.me()
            Store.me = me
            if (me.accessOk) Store.loadHome()
        } catch (e: ApiException) {
            loadError = e.message
        }
    }

    // Ocultar aviso flotante de actualización automáticamente
    val notice = Store.refreshNotice
    LaunchedEffect(notice) {
        if (notice != null) {
            delay(2400)
            if (Store.refreshNotice == notice) Store.refreshNotice = null
        }
    }

    // Abre lo que se eligió: canal en vivo → reproduce; película → ficha; serie → ficha o episodio.
    val open: (Item, List<Item>) -> Unit = { item, siblings ->
        when (item.type) {
            "live" -> {
                val live = siblings.filter { it.type == "live" }.ifEmpty { listOf(item) }
                Playback.start(ctx, live, live.indexOfFirst { it.id == item.id }.coerceAtLeast(0), live = true)
            }
            "movie" -> detail = Detail.Movie(item)
            else -> scope.launch {
                val s = runCatching { Store.seriesOf(item.id) }.getOrNull()
                if (s != null) {
                    val eps = Playback.episodesOf(s)
                    val idx = eps.indexOfFirst { it.id == item.id }.coerceAtLeast(0)
                    val resume = Store.progress[item.id]?.first ?: 0
                    Playback.start(ctx, eps, idx, live = false, startAtS = resume, title = s.title)
                } else {
                    Playback.start(ctx, listOf(item), 0, live = false, startAtS = Store.progress[item.id]?.first ?: 0)
                }
            }
        }
    }

    val wide = Device.isTv || LocalConfiguration.current.screenWidthDp >= 600

    // Atrás: en ficha cierra ficha; en TV abre barra lateral (y un segundo Atrás en Inicio sale de la app)
    val handleBack = when {
        detail != null -> true
        wide && !railOpen -> true
        wide && railOpen && section != Section.Home -> true
        !wide && section != Section.Home -> true
        else -> false
    }
    BackHandler(enabled = handleBack) {
        when {
            detail != null -> detail = null
            wide && !railOpen -> railOpen = true
            wide && railOpen -> closeRail()
            else -> section = Section.Home
        }
    }

    val me = Store.me
    when {
        loadError != null && me == null -> {
            Message("No se pudo conectar", loadError) {
                AButton("Reintentar", { reload++ })
            }
            return
        }
        me == null -> { Loading(); return }
        !me.accessOk -> {
            Message("Tu servicio está pausado", me.accessMessage ?: "Comunicate con nosotros por WhatsApp para renovar.") {
                AButton("Reintentar", { reload++ })
                AButton("Cerrar sesión", onLogout, primary = false, danger = true)
            }
            return
        }
    }

    val content: @Composable (Modifier) -> Unit = { m ->
        Box(m) {
            when (val d = detail) {
                is Detail.Movie -> MovieDetail(d.item, onBack = { detail = null })
                is Detail.Show -> SeriesDetail(d.series, onBack = { detail = null })
                null -> when (section) {
                    Section.Home -> HomeSection(
                        open = open,
                        openSeries = { detail = Detail.Show(it) },
                        onGoSection = { section = it; detail = null },
                        onRetry = { reload++ },
                    )
                    Section.Live -> LiveSection(open)
                    Section.Movies -> VodSection("movie", open = open, openSeries = {})
                    Section.Series -> VodSection("series", open = open, openSeries = { detail = Detail.Show(it) })
                    Section.Account -> AccountSection(onLogout)
                }
            }
        }
    }

    val activeCatalogType = when (section) {
        Section.Live -> "live"
        Section.Movies -> "movie"
        Section.Series -> "series"
        else -> null
    }
    val doRefresh: () -> Unit = {
        scope.launch {
            Store.refreshAll(activeCatalogType)
            if (wide) closeRail()
        }
    }

    Box(Modifier.fillMaxSize().background(AstralColors.Bg)) {
        if (wide) {
            // Android TV / pantalla ancha: contenido a pantalla completa y barra lateral ocultable
            Box(
                Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .onPreviewKeyEvent { ev ->
                        if (ev.type == KeyEventType.KeyDown && ev.nativeKeyEvent.keyCode == KeyEvent.KEYCODE_MENU) {
                            if (railOpen) closeRail() else railOpen = true
                            true
                        } else false
                    },
            ) {
                Row(Modifier.fillMaxSize()) {
                    // Sensor invisible en el borde izquierdo: presionar ◀ desde el contenido abre la barra lateral
                    if (!railOpen && detail == null) {
                        Box(
                            Modifier
                                .fillMaxHeight()
                                .width(6.dp)
                                .onFocusChanged { st ->
                                    if (st.isFocused && !railOpen && SystemClock.uptimeMillis() - lastRailCloseMs > 350L) {
                                        railOpen = true
                                    }
                                }
                                .focusable(),
                        )
                    }
                    Column(Modifier.weight(1f).fillMaxHeight()) {
                        if (detail == null) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(start = 10.dp, end = 16.dp, top = 10.dp, bottom = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Focusable(
                                    onClick = { railOpen = true },
                                    shape = RoundedCornerShape(999.dp),
                                    focusScale = 1.05f,
                                    showBorder = true,
                                ) { focused ->
                                    Row(
                                        Modifier
                                            .background(if (focused) AstralColors.Panel2 else AstralColors.Panel)
                                            .padding(horizontal = 12.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        Icon(Icons.Filled.Menu, contentDescription = "Menú", tint = AstralColors.Accent, modifier = Modifier.size(18.dp))
                                        BrandMark(Store.brand, 17)
                                    }
                                }
                                Text(
                                    section.label,
                                    color = AstralColors.Muted,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                        content(Modifier.weight(1f).fillMaxWidth().padding(start = 10.dp, end = 16.dp, top = 4.dp))
                    }
                }

                // Fondo atenuado al desplegar la barra lateral
                AnimatedVisibility(visible = railOpen, enter = fadeIn(), exit = fadeOut()) {
                    Box(
                        Modifier
                            .fillMaxSize()
                            .background(Color(0x99000000))
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = { closeRail() },
                            ),
                    )
                }

                // Barra lateral desplegable superpuesta (oculta al navegar por el contenido)
                AnimatedVisibility(
                    visible = railOpen,
                    enter = slideInHorizontally { -it } + fadeIn(),
                    exit = slideOutHorizontally { -it } + fadeOut(),
                ) {
                    Row(
                        Modifier
                            .fillMaxHeight()
                            .onPreviewKeyEvent { ev ->
                                if (ev.type == KeyEventType.KeyDown && ev.nativeKeyEvent.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) {
                                    closeRail()
                                    true
                                } else false
                            },
                    ) {
                        NavRail(
                            current = section,
                            onSelect = {
                                section = it
                                detail = null
                                closeRail()
                            },
                            onRefresh = doRefresh,
                        )
                        Box(Modifier.fillMaxHeight().width(1.dp).background(AstralColors.Border))
                    }
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                // Cabecera móvil con logo, cambio rápido de tema y avatar de cuenta
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(AstralColors.NavBg)
                        .statusBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    BrandMark(Store.brand, 21)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Focusable(onClick = { Store.toggleDarkMode() }, shape = CircleShape, focusScale = 1.08f) {
                            Box(
                                Modifier
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .background(AstralColors.Panel2)
                                    .border(1.dp, AstralColors.Border, CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(if (Store.darkMode) "☀️" else "🌙", fontSize = 14.sp)
                            }
                        }
                        val initial = me.username.firstOrNull()?.uppercaseChar()?.toString() ?: "A"
                        Focusable(onClick = { section = Section.Account; detail = null }, shape = CircleShape, focusScale = 1.08f) {
                            Box(
                                Modifier
                                    .size(34.dp)
                                    .clip(CircleShape)
                                    .background(AstralBrushes.primaryGradient),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(initial, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
                            }
                        }
                    }
                }
                HorizontalDivider(thickness = 1.dp, color = AstralColors.Border)
                content(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 10.dp))
                HorizontalDivider(thickness = 1.dp, color = AstralColors.Border)
                NavigationBar(
                    containerColor = AstralColors.NavBg,
                    tonalElevation = 0.dp,
                    modifier = Modifier.navigationBarsPadding(),
                ) {
                    Section.entries.forEach { s ->
                        NavigationBarItem(
                            selected = section == s,
                            onClick = { section = s; detail = null },
                            icon = { Icon(s.icon, contentDescription = s.label) },
                            label = { Text(s.shortLabel, fontSize = 11.sp, fontWeight = if (section == s) FontWeight.Bold else FontWeight.Medium, maxLines = 1) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = AstralColors.Accent,
                                selectedTextColor = AstralColors.Accent,
                                unselectedIconColor = AstralColors.Muted,
                                unselectedTextColor = AstralColors.Muted,
                                indicatorColor = AstralColors.Accent.copy(alpha = 0.24f),
                            ),
                        )
                    }
                }
            }
        }

        // Aviso breve de actualización (celular y Android TV)
        AnimatedVisibility(
            visible = notice != null,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(bottom = if (wide) 22.dp else 88.dp),
        ) {
            notice?.let { msg ->
                Box(
                    Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(AstralColors.Panel2)
                        .border(1.dp, AstralColors.Accent, RoundedCornerShape(999.dp))
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                ) {
                    Text(msg, color = AstralColors.Text, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

/** Menú lateral ocultable para Android TV y pantallas anchas (con botón Actualizar exclusivo en TV). */
@Composable
private fun NavRail(current: Section, onSelect: (Section) -> Unit, onRefresh: () -> Unit) {
    val activeFocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { activeFocus.requestFocus() } }
    Column(
        Modifier
            .fillMaxHeight()
            .width(220.dp)
            .background(AstralColors.Panel)
            .padding(vertical = 18.dp, horizontal = 12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.padding(start = 6.dp, bottom = 14.dp)) { BrandMark(Store.brand, 22) }
        Section.entries.forEach { s ->
            ListRow(
                onClick = { onSelect(s) },
                selected = s == current,
                surface = false,
                modifier = if (s == current) Modifier.focusRequester(activeFocus) else Modifier,
            ) { focused ->
                Icon(
                    s.icon,
                    contentDescription = null,
                    tint = if (focused || s == current) AstralColors.Accent else AstralColors.Muted,
                    modifier = Modifier.size(22.dp),
                )
                Text(
                    s.label,
                    color = if (focused || s == current) AstralColors.Text else AstralColors.Muted,
                    fontWeight = if (s == current || focused) FontWeight.Bold else FontWeight.Medium,
                    fontSize = 15.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Box(Modifier.weight(1f))
        HorizontalDivider(thickness = 1.dp, color = AstralColors.Border, modifier = Modifier.padding(vertical = 4.dp))
        ListRow(onClick = { Store.toggleDarkMode() }, surface = false) { focused ->
            Text(if (Store.darkMode) "☀️" else "🌙", fontSize = 15.sp)
            Text(
                if (Store.darkMode) "Modo claro" else "Modo oscuro",
                color = if (focused) AstralColors.Text else AstralColors.Muted,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
            )
        }
        ListRow(onClick = onRefresh, surface = false) { focused ->
            Icon(
                Icons.Filled.Refresh,
                contentDescription = null,
                tint = if (focused || Store.refreshing) AstralColors.Accent else AstralColors.Muted,
                modifier = Modifier.size(18.dp),
            )
            Text(
                if (Store.refreshing) "Actualizando…" else "Actualizar",
                color = if (focused || Store.refreshing) AstralColors.Text else AstralColors.Muted,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
        Store.me?.let { me ->
            Row(
                Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    Modifier.size(22.dp).clip(CircleShape).background(AstralBrushes.primaryGradient),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(me.username.firstOrNull()?.uppercaseChar()?.toString() ?: "A", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
                Text(me.username, color = AstralColors.Muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
