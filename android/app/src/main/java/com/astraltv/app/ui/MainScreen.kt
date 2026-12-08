package com.astraltv.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.astraltv.app.ApiException
import com.astraltv.app.Device
import com.astraltv.app.Item
import com.astraltv.app.Playback
import com.astraltv.app.Series
import com.astraltv.app.Store
import com.astraltv.app.Api
import kotlinx.coroutines.launch

enum class Section(val label: String, val icon: ImageVector) {
    Home("Inicio", Icons.Filled.Home),
    Live("TV en vivo", Icons.Filled.PlayArrow),
    Movies("Películas", Icons.Filled.Star),
    Series("Series", Icons.AutoMirrored.Filled.List),
    Account("Mi cuenta", Icons.Filled.Person),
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
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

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

    BackHandler(enabled = detail != null || section != Section.Home) {
        if (detail != null) detail = null else section = Section.Home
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
                AButton("Cerrar sesión", onLogout, primary = false)
            }
            return
        }
    }

    val wide = Device.isTv || LocalConfiguration.current.screenWidthDp >= 600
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
    val doRefresh: () -> Unit = { scope.launch { runCatching { Store.refreshAll(activeCatalogType) } } }

    if (wide) {
        Row(Modifier.fillMaxSize().background(AstralColors.Bg)) {
            NavRail(section, onSelect = { section = it; detail = null }, onRefresh = doRefresh)
            content(Modifier.fillMaxSize().padding(start = 8.dp, end = 16.dp, top = 12.dp))
        }
    } else {
        Column(Modifier.fillMaxSize().background(AstralColors.Bg)) {
            Box(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) { BrandMark(Store.brand, 22) }
            content(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 10.dp))
            NavigationBar(containerColor = AstralColors.Panel) {
                Section.entries.forEach { s ->
                    NavigationBarItem(
                        selected = section == s, onClick = { section = s; detail = null },
                        icon = { Icon(s.icon, contentDescription = s.label) },
                        label = { Text(s.label, fontSize = 11.sp, maxLines = 1) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = AstralColors.Accent,
                            selectedTextColor = AstralColors.Accent,
                            unselectedIconColor = AstralColors.Muted,
                            unselectedTextColor = AstralColors.Muted,
                            indicatorColor = AstralColors.Accent.copy(alpha = 0.22f),
                        ),
                    )
                }
            }
        }
    }
}

/** Menú lateral para TV y pantallas anchas (se recorre con flechas arriba/abajo). */
@Composable
private fun NavRail(current: Section, onSelect: (Section) -> Unit, onRefresh: () -> Unit) {
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
    Column(
        Modifier.fillMaxHeight().width(190.dp).background(AstralColors.Panel).padding(vertical = 18.dp, horizontal = 10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.padding(start = 8.dp, bottom = 18.dp)) { BrandMark(Store.brand, 22) }
        Section.entries.forEachIndexed { i, s ->
            ListRow(
                onClick = { onSelect(s) },
                selected = s == current,
                modifier = if (i == 0) Modifier.focusRequester(first) else Modifier,
            ) { focused ->
                Icon(s.icon, contentDescription = null, tint = if (focused || s == current) AstralColors.Accent else AstralColors.Muted, modifier = Modifier.size(22.dp))
                Text(s.label, color = if (focused || s == current) AstralColors.Text else AstralColors.Muted, fontWeight = if (s == current || focused) FontWeight.Bold else FontWeight.Normal, fontSize = 16.sp)
            }
        }
        Box(Modifier.weight(1f))
        ListRow(onClick = onRefresh) { focused ->
            Text("↻", color = if (focused || Store.refreshing) AstralColors.Accent else AstralColors.Muted, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            Text(if (Store.refreshing) "Actualizando…" else "Actualizar", color = if (focused) AstralColors.Text else AstralColors.Muted, fontSize = 14.sp)
        }
        Store.me?.let { me ->
            Text(me.username, color = AstralColors.Muted, fontSize = 13.sp, modifier = Modifier.padding(start = 10.dp, top = 4.dp))
        }
    }
}

