package com.astraltv.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.astraltv.app.Api
import com.astraltv.app.ApiException
import com.astraltv.app.BuildConfig
import com.astraltv.app.Category
import com.astraltv.app.Device
import com.astraltv.app.Home
import com.astraltv.app.Item
import com.astraltv.app.Playback
import com.astraltv.app.Prefs
import com.astraltv.app.Series
import com.astraltv.app.Store
import com.astraltv.app.Updater
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

private fun progressOf(id: String): Float {
    val p = Store.progress[id] ?: return 0f
    return if (p.second > 0) p.first.toFloat() / p.second else 0f
}

@Composable
private fun isWide() = Device.isTv || LocalConfiguration.current.screenWidthDp >= 600

/**
 * En celular habilita deslizar hacia abajo para actualizar con indicador propio de AstralTV.
 * En Android TV / pantallas anchas NO usa deslizado: se actualiza únicamente desde el botón de la barra lateral.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RefreshableBox(
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    if (isWide()) {
        Box(modifier, content = content)
    } else {
        val state = rememberPullToRefreshState()
        PullToRefreshBox(
            isRefreshing = Store.refreshing,
            onRefresh = onRefresh,
            state = state,
            indicator = {
                PullToRefreshDefaults.Indicator(
                    state = state,
                    isRefreshing = Store.refreshing,
                    containerColor = AstralColors.Panel2,
                    color = AstralColors.Accent,
                    modifier = Modifier.align(Alignment.TopCenter),
                )
            },
            modifier = modifier,
            content = content,
        )
    }
}

/** Carga un catálogo (reactivo al mapa Store.catalogs para reflejar pull-to-refresh al instante). */
@Composable
private fun rememberCatalog(type: String): Pair<List<Category>?, String?> {
    val cats = Store.catalogs[type]
    var error by remember(type) { mutableStateOf<String?>(null) }
    LaunchedEffect(type, cats == null) {
        if (cats == null) {
            error = null
            try { Store.catalog(type) } catch (e: ApiException) { error = e.message }
        }
    }
    return cats to error
}

// ---------------- Inicio ----------------

@Composable
private fun HomeRowHeader(title: String, actionLabel: String? = null, onAction: (() -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 6.dp, start = 4.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.weight(1f),
        ) {
            Box(Modifier.width(4.dp).height(18.dp).clip(RoundedCornerShape(999.dp)).background(AstralBrushes.primaryGradient))
            Text(title, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = AstralColors.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (actionLabel != null && onAction != null) {
            Focusable(onClick = onAction, shape = RoundedCornerShape(999.dp), focusScale = 1.05f, showBorder = true) {
                Text(
                    actionLabel,
                    color = AstralColors.Accent,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.background(AstralColors.Panel).padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
    }
}

private sealed interface HeroContent {
    data class VodItem(val item: Item) : HeroContent
    data class Show(val series: Series) : HeroContent
    data class Live(val item: Item, val siblings: List<Item>) : HeroContent
}

private fun pickHero(home: Home): HeroContent? {
    val featMovie = home.featured.firstOrNull { it.type == "movie" }
    if (featMovie != null) return HeroContent.VodItem(featMovie)
    val featLive = home.featured.firstOrNull { it.type == "live" }
    val firstMovie = home.movies.firstOrNull()
    if (firstMovie != null) return HeroContent.VodItem(firstMovie)
    val firstSeries = home.series.firstOrNull()
    if (firstSeries != null) return HeroContent.Show(firstSeries)
    if (featLive != null) return HeroContent.Live(featLive, home.liveChannels.ifEmpty { listOf(featLive) })
    val firstLive = home.liveChannels.firstOrNull()
    if (firstLive != null) return HeroContent.Live(firstLive, home.liveChannels)
    return null
}

@Composable
private fun HomeHeroBanner(
    hero: HeroContent,
    open: (Item, List<Item>) -> Unit,
    openSeries: (Series) -> Unit,
) {
    val ctx = LocalContext.current
    val wide = isWide()
    val title: String
    val logo: String?
    val overview: String?
    val metaLine: String
    val badgeText: String
    when (hero) {
        is HeroContent.VodItem -> {
            title = hero.item.title
            logo = hero.item.logo
            overview = hero.item.overview
            badgeText = "★ DESTACADO"
            metaLine = buildList {
                if (!hero.item.year.isNullOrBlank()) add(hero.item.year)
                if (!hero.item.rating.isNullOrBlank()) add("★ ${hero.item.rating}")
                if (hero.item.genres.isNotEmpty()) add(hero.item.genres.take(2).joinToString(" · "))
            }.joinToString("  •  ")
        }
        is HeroContent.Show -> {
            title = hero.series.title
            logo = hero.series.logo
            overview = hero.series.overview
            badgeText = "★ SERIE DESTACADA"
            metaLine = buildList {
                if (!hero.series.year.isNullOrBlank()) add(hero.series.year)
                if (!hero.series.rating.isNullOrBlank()) add("★ ${hero.series.rating}")
                if (hero.series.seasons.isNotEmpty()) add("${hero.series.seasons.size} temp.")
            }.joinToString("  •  ")
        }
        is HeroContent.Live -> {
            title = hero.item.title
            logo = hero.item.logo
            overview = "Transmisión en directo lista para ver ahora en AstralTV."
            badgeText = "● EN VIVO AHORA"
            metaLine = "TV EN VIVO"
        }
    }

    val shape = RoundedCornerShape(20.dp)
    Box(
        Modifier
            .fillMaxWidth()
            .padding(top = 8.dp, bottom = 4.dp)
            .clip(shape)
            .background(AstralBrushes.heroBackdrop())
            .border(1.dp, AstralColors.Border, shape),
    ) {
        // Sutil imagen de fondo difuminada en la esquina derecha para profundidad visual
        if (!logo.isNullOrBlank()) {
            Box(
                Modifier
                    .align(Alignment.CenterEnd)
                    .width(if (wide) 280.dp else 180.dp)
                    .height(if (wide) 220.dp else 190.dp)
                    .alpha(if (Store.darkMode) 0.24f else 0.16f),
            ) {
                Logo(logo, title, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(if (wide) 22.dp else 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                PillBadge(badgeText, accent = true)
                if (metaLine.isNotBlank()) {
                    Text(metaLine, color = AstralColors.Accent, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    title,
                    color = AstralColors.Text,
                    fontSize = if (wide) 26.sp else 21.sp,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!overview.isNullOrBlank()) {
                    Text(
                        overview,
                        color = AstralColors.Muted,
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        maxLines = if (wide) 3 else 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = 520.dp),
                    )
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.padding(top = 6.dp),
                ) {
                    when (hero) {
                        is HeroContent.VodItem -> {
                            val pos = Store.progress[hero.item.id]?.first ?: 0
                            AButton(
                                if (pos > 30) "▶ Continuar" else "▶ Reproducir",
                                { Playback.start(ctx, listOf(hero.item), 0, live = false, startAtS = if (pos > 30) pos else 0) },
                                compact = !wide,
                            )
                            AButton("ⓘ Ver ficha", { open(hero.item, emptyList()) }, primary = false, compact = !wide)
                        }
                        is HeroContent.Show -> {
                            val eps = remember(hero.series) { Playback.episodesOf(hero.series) }
                            AButton(
                                "▶ Reproducir",
                                { eps.firstOrNull()?.let { Playback.start(ctx, eps, 0, live = false, title = hero.series.title) } },
                                compact = !wide,
                            )
                            AButton("ⓘ Ver ficha", { openSeries(hero.series) }, primary = false, compact = !wide)
                        }
                        is HeroContent.Live -> {
                            AButton("▶ Ver en vivo", { open(hero.item, hero.siblings) }, compact = !wide)
                        }
                    }
                }
            }
            if (wide && hero !is HeroContent.Live && !logo.isNullOrBlank()) {
                Box(
                    Modifier
                        .width(116.dp)
                        .aspectRatio(2f / 3f)
                        .clip(RoundedCornerShape(14.dp))
                        .border(1.5.dp, AstralColors.Accent.copy(alpha = 0.5f), RoundedCornerShape(14.dp)),
                ) {
                    Logo(logo, title, Modifier.fillMaxSize())
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeSection(
    open: (Item, List<Item>) -> Unit,
    openSeries: (Series) -> Unit,
    onGoSection: (Section) -> Unit,
    onRetry: () -> Unit,
) {
    val home = Store.home ?: return Loading()
    val scope = rememberCoroutineScope()
    val favs = home.favorites.filter { Store.favorites[it.id] == true }
    val hasAny = home.continueWatching.isNotEmpty() || favs.isNotEmpty() ||
        home.liveChannels.isNotEmpty() || home.movies.isNotEmpty() || home.series.isNotEmpty()
    val hero = remember(home) { pickHero(home) }

    val wide = isWide()

    RefreshableBox(
        onRefresh = { scope.launch { Store.refreshAll() } },
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 26.dp)) {
            items(home.announcements) { a ->
                Box(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 6.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(AstralColors.Accent.copy(alpha = 0.18f))
                        .border(1.dp, AstralColors.Accent.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                        .padding(14.dp),
                ) { Text("📣 $a", color = AstralColors.Text, fontSize = 14.sp, fontWeight = FontWeight.Medium) }
            }
            if (!hasAny) {
                item {
                    Message(
                        "¡Bienvenido a ${Store.brand}!",
                        if (wide) "Todavía no hay contenido cargado. Abrí la barra lateral y tocá Actualizar."
                        else "Todavía no hay contenido cargado. Deslizá hacia abajo para actualizar.",
                        Modifier.height(320.dp),
                    ) {
                        if (!wide) AButton("Actualizar", onRetry, primary = false)
                    }
                }
            } else if (hero != null) {
                item(key = "hero") {
                    HomeHeroBanner(hero, open = open, openSeries = openSeries)
                }
            }
            if (home.continueWatching.isNotEmpty()) {
                item(key = "continueWatching") {
                    HomeRowHeader("Seguir viendo")
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)) {
                        items(home.continueWatching, key = { "cw_" + it.id }) { it ->
                            PosterCard(
                                it.title, it.logo, { open(it, home.continueWatching) },
                                year = it.year, rating = it.rating, progress = progressOf(it.id),
                            )
                        }
                    }
                }
            }
            if (favs.isNotEmpty()) {
                item(key = "favorites") {
                    HomeRowHeader("Mis favoritos")
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)) {
                        items(favs, key = { "fav_" + it.id }) { it ->
                            if (it.type == "live") ChannelCard(it.title, it.logo, { open(it, favs) })
                            else PosterCard(it.title, it.logo, { open(it, favs) }, year = it.year, rating = it.rating, progress = progressOf(it.id))
                        }
                    }
                }
            }
            // Orden exacto solicitado: 1. TV en vivo -> 2. Películas -> 3. Series
            if (home.liveChannels.isNotEmpty()) {
                item(key = "home_live") {
                    HomeRowHeader("TV en vivo", "Ver categorías ›") { onGoSection(Section.Live) }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)) {
                        items(home.liveChannels, key = { "live_" + it.id }) { ch ->
                            ChannelCard(ch.title, ch.logo, { open(ch, home.liveChannels) })
                        }
                    }
                }
            }
            if (home.movies.isNotEmpty()) {
                item(key = "home_movies") {
                    HomeRowHeader("Películas", "Ver categorías ›") { onGoSection(Section.Movies) }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)) {
                        items(home.movies, key = { "mov_" + it.id }) { mv ->
                            PosterCard(mv.title, mv.logo, { open(mv, home.movies) }, year = mv.year, rating = mv.rating, progress = progressOf(mv.id))
                        }
                    }
                }
            }
            if (home.series.isNotEmpty()) {
                item(key = "home_series") {
                    HomeRowHeader("Series", "Ver categorías ›") { onGoSection(Section.Series) }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)) {
                        items(home.series, key = { "ser_" + it.title }) { s ->
                            val sBadge = if (s.seasons.isNotEmpty()) "${s.seasons.size} Temp." else null
                            PosterCard(s.title, s.logo, { openSeries(s) }, year = s.year, rating = s.rating, badge = sBadge)
                        }
                    }
                }
            }
        }
    }
}

// ---------------- TV en vivo ----------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LiveSection(open: (Item, List<Item>) -> Unit) {
    val (cats, error) = rememberCatalog("live")
    val scope = rememberCoroutineScope()
    val wide = isWide()
    if (error != null) return Message("No se pudo cargar", error) {
        AButton("Reintentar", { scope.launch { Store.refreshAll("live") } }, primary = false)
    }
    if (cats == null) return Loading()
    if (cats.isEmpty()) return RefreshableBox(
        onRefresh = { scope.launch { Store.refreshAll("live") } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            Message(
                "Todavía no hay canales",
                if (wide) "Abrí la barra lateral y tocá Actualizar para recargar."
                else "Deslizá hacia abajo para actualizar.",
                Modifier.height(320.dp),
            ) {
                if (!wide) AButton("Actualizar", { scope.launch { Store.refreshAll("live") } }, primary = false)
            }
        }
    }
    var sel by remember { mutableIntStateOf(0) }
    var query by remember { mutableStateOf("") }
    val cat = cats[sel.coerceIn(0, cats.size - 1)]

    val shownChannels = if (query.isNotBlank()) {
        val q = query.trim().lowercase()
        cats.flatMap { it.items }.filter { it.title.lowercase().contains(q) }.distinctBy { it.id }
    } else cat.items

    val toggleFav: (Item) -> Unit = { ch ->
        val next = Store.favorites[ch.id] != true
        Store.favorites[ch.id] = next
        scope.launch { runCatching { Api.setFavorite(ch.id, next); Store.loadHome() } }
    }

    val channels: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            SearchPill(
                value = query,
                onValueChange = { query = it },
                placeholder = "Buscar canal en vivo…",
                countText = "${shownChannels.size} canales",
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp),
            )
            RefreshableBox(
                onRefresh = { scope.launch { Store.refreshAll("live") } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                if (shownChannels.isEmpty()) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                        Message("Sin canales para \"$query\"", modifier = Modifier.height(260.dp))
                    }
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 6.dp),
                    ) {
                        itemsIndexed(shownChannels, key = { _, it -> it.id }) { i, it ->
                            val isFav = Store.favorites[it.id] == true
                            ListRow({ open(it, shownChannels) }) { focused ->
                                Text(
                                    "%03d".format(i + 1),
                                    color = AstralColors.Muted,
                                    fontSize = 12.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.width(34.dp),
                                )
                                Box(
                                    Modifier
                                        .size(width = 62.dp, height = 38.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(AstralColors.Panel2)
                                        .border(1.dp, AstralColors.Border, RoundedCornerShape(8.dp)),
                                ) {
                                    Logo(it.logo, it.title, Modifier.fillMaxSize().padding(4.dp), ContentScale.Fit)
                                }
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Text(
                                        it.title,
                                        color = AstralColors.Text,
                                        fontWeight = if (focused) FontWeight.ExtraBold else FontWeight.Bold,
                                        fontSize = 15.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    LiveBadge()
                                }
                                Focusable(
                                    onClick = { toggleFav(it) },
                                    shape = CircleShape,
                                    focusScale = 1.12f,
                                ) {
                                    Box(Modifier.size(34.dp), contentAlignment = Alignment.Center) {
                                        Icon(
                                            if (isFav) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
                                            contentDescription = if (isFav) "Quitar de favoritos" else "Agregar a favoritos",
                                            tint = if (isFav) AstralColors.Accent else AstralColors.Muted,
                                            modifier = Modifier.size(19.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (wide) {
        Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            LazyColumn(Modifier.width(236.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(6.dp)) {
                item {
                    Text(
                        "CATEGORÍAS TV",
                        color = AstralColors.Muted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
                itemsIndexed(cats, key = { _, c -> c.id }) { i, c ->
                    val on = i == sel && query.isBlank()
                    ListRow({ sel = i; query = "" }, selected = on, onFocus = { if (query.isBlank()) sel = i }) { focused ->
                        Text(
                            c.name,
                            color = if (focused || on) AstralColors.Text else AstralColors.Muted,
                            fontWeight = if (focused || on) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text("${c.items.size}", color = if (on) AstralColors.Accent else AstralColors.Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
            channels(Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Column(Modifier.fillMaxSize()) {
            CategoryChips(cats.map { "${it.name} · ${it.items.size}" }, if (query.isBlank()) sel else -1) { sel = it; query = "" }
            channels(Modifier.weight(1f).fillMaxWidth())
        }
    }
}

@Composable
private fun CategoryChips(names: List<String>, selected: Int, onSelect: (Int) -> Unit) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp, horizontal = 4.dp)) {
        itemsIndexed(names) { i, n ->
            val on = i == selected
            val shape = RoundedCornerShape(999.dp)
            Focusable({ onSelect(i) }, selected = on, shape = shape, focusScale = 1.04f, showBorder = !on) {
                Box(
                    if (on) Modifier.background(AstralBrushes.primaryGradient, shape)
                    else Modifier.background(AstralColors.Panel, shape),
                ) {
                    Text(
                        n,
                        color = if (on) Color.White else AstralColors.Text,
                        fontSize = 13.sp,
                        fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                    )
                }
            }
        }
    }
}

// ---------------- Películas y Series ----------------

private data class Tile(
    val title: String,
    val logo: String?,
    val year: String?,
    val rating: String?,
    val badge: String?,
    val item: Item?,
    val series: Series?,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VodSection(type: String, open: (Item, List<Item>) -> Unit, openSeries: (Series) -> Unit) {
    val (cats, error) = rememberCatalog(type)
    val scope = rememberCoroutineScope()
    val wide = isWide()
    if (error != null) return Message("No se pudo cargar", error) {
        AButton("Reintentar", { scope.launch { Store.refreshAll(type) } }, primary = false)
    }
    if (cats == null) return Loading()
    if (cats.isEmpty()) return RefreshableBox(
        onRefresh = { scope.launch { Store.refreshAll(type) } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            Message(
                if (type == "movie") "Todavía no hay películas" else "Todavía no hay series",
                if (wide) "Abrí la barra lateral y tocá Actualizar para recargar."
                else "Deslizá hacia abajo para actualizar.",
                Modifier.height(320.dp),
            ) {
                if (!wide) AButton("Actualizar", { scope.launch { Store.refreshAll(type) } }, primary = false)
            }
        }
    }

    var sel by remember(type) { mutableIntStateOf(0) }
    var query by remember(type) { mutableStateOf("") }

    fun tilesOf(c: Category): List<Tile> =
        if (type == "series") c.series.map {
            Tile(it.title, it.logo, it.year, it.rating, if (it.seasons.isNotEmpty()) "${it.seasons.size} Temp." else null, null, it)
        } else c.items.map {
            Tile(it.title, it.logo, it.year, it.rating, null, it, null)
        }

    val tiles = if (query.isNotBlank()) {
        val q = query.trim().lowercase()
        cats.flatMap { tilesOf(it) }.filter { it.title.lowercase().contains(q) }.distinctBy { it.title + (it.item?.id ?: "") }
    } else tilesOf(cats[sel.coerceIn(0, cats.size - 1)])

    val grid: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            SearchPill(
                value = query,
                onValueChange = { query = it },
                placeholder = if (type == "movie") "Buscar película por título…" else "Buscar serie por título…",
                countText = if (type == "movie") "${tiles.size} películas" else "${tiles.size} series",
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp),
            )
            RefreshableBox(
                onRefresh = { scope.launch { Store.refreshAll(type) } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                if (tiles.isEmpty()) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                        Message("Sin resultados", modifier = Modifier.height(260.dp))
                    }
                } else {
                    LazyVerticalGrid(
                        GridCells.Adaptive(if (wide) 144.dp else 112.dp),
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(tiles, key = { (it.item?.id ?: "") + it.title }) { t ->
                            PosterCard(
                                title = t.title,
                                logo = t.logo,
                                onClick = {
                                    if (t.series != null) openSeries(t.series) else t.item?.let { open(it, emptyList()) }
                                },
                                width = null,
                                year = t.year,
                                rating = t.rating,
                                badge = t.badge,
                                progress = t.item?.let { progressOf(it.id) } ?: 0f,
                            )
                        }
                    }
                }
            }
        }
    }

    if (wide) {
        Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            LazyColumn(Modifier.width(232.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(6.dp)) {
                item {
                    Text(
                        if (type == "movie") "CATEGORÍAS PELÍCULAS" else "CATEGORÍAS SERIES",
                        color = AstralColors.Muted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
                itemsIndexed(cats, key = { _, c -> c.id }) { i, c ->
                    val on = i == sel && query.isBlank()
                    val count = if (type == "series") c.series.size else c.items.size
                    ListRow({ sel = i; query = "" }, selected = on, onFocus = { if (query.isBlank()) sel = i }) { focused ->
                        Text(
                            c.name,
                            color = if (focused || on) AstralColors.Text else AstralColors.Muted,
                            fontWeight = if (focused || on) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text("$count", color = if (on) AstralColors.Accent else AstralColors.Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
            grid(Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Column(Modifier.fillMaxSize()) {
            CategoryChips(
                cats.map {
                    val count = if (type == "series") it.series.size else it.items.size
                    "${it.name} · $count"
                },
                if (query.isBlank()) sel else -1,
            ) { sel = it; query = "" }
            grid(Modifier.weight(1f))
        }
    }
}

// ---------------- Fichas cinemáticas (Película y Serie) ----------------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VodMetaPills(year: String?, rating: String?, genres: List<String>) {
    val tags = buildList {
        if (!year.isNullOrBlank()) add(year to false)
        if (!rating.isNullOrBlank()) add("★ $rating" to true)
        genres.take(4).forEach { add(it to false) }
    }
    if (tags.isNotEmpty()) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            tags.forEach { (label, accent) -> PillBadge(label, accent = accent) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SynopsisAndCastCard(overview: String?, cast: List<String>, compact: Boolean = false) {
    if (overview.isNullOrBlank() && cast.isEmpty()) return
    val shape = RoundedCornerShape(16.dp)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(AstralColors.Panel)
            .border(1.dp, AstralColors.Border, shape)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (!overview.isNullOrBlank()) {
            Text(
                overview,
                color = AstralColors.Text,
                fontSize = 14.sp,
                lineHeight = 21.sp,
                maxLines = if (compact) 4 else 14,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (cast.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("REPARTO", color = AstralColors.Muted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    cast.take(if (compact) 6 else 12).forEach { actor -> PillBadge(actor) }
                }
            }
        }
    }
}

@Composable
private fun CinematicHeader(
    title: String,
    logo: String?,
    year: String?,
    rating: String?,
    genres: List<String>,
    subtitle: String? = null,
    onBack: () -> Unit,
    actions: @Composable () -> Unit,
) {
    val wide = isWide()
    val shape = RoundedCornerShape(20.dp)
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            AButton("← Volver", onBack, primary = false, compact = true)
        }
        Box(
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(AstralBrushes.heroBackdrop())
                .border(1.dp, AstralColors.Border, shape),
        ) {
            if (!logo.isNullOrBlank()) {
                Box(Modifier.matchParentSize().alpha(if (Store.darkMode) 0.16f else 0.10f)) {
                    Logo(logo, title, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(if (wide) 20.dp else 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(if (wide) 22.dp else 14.dp),
            ) {
                Box(
                    Modifier
                        .width(if (wide) 142.dp else 108.dp)
                        .aspectRatio(2f / 3f)
                        .clip(RoundedCornerShape(14.dp))
                        .border(1.5.dp, AstralColors.Accent.copy(alpha = 0.45f), RoundedCornerShape(14.dp)),
                ) {
                    Logo(logo, title, Modifier.fillMaxSize())
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        title,
                        fontSize = if (wide) 26.sp else 21.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AstralColors.Text,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                    VodMetaPills(year, rating, genres)
                    if (!subtitle.isNullOrBlank()) {
                        Text(subtitle, color = AstralColors.Accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                    actions()
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MovieDetail(item: Item, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val pos = Store.progress[item.id]?.first ?: 0
    val fav = Store.favorites[item.id] == true
    val wide = isWide()
    LaunchedEffect(item.id) { runCatching { first.requestFocus() } }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 8.dp, horizontal = 4.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        CinematicHeader(
            title = item.title,
            logo = item.logo,
            year = item.year,
            rating = item.rating,
            genres = item.genres,
            subtitle = if (pos > 30) "Viste hasta ${fmtTime(pos)}" else null,
            onBack = onBack,
        ) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(top = 4.dp),
            ) {
                AButton(
                    if (pos > 30) "▶ Continuar" else "▶ Reproducir",
                    { Playback.start(ctx, listOf(item), 0, live = false, startAtS = if (pos > 30) pos else 0) },
                    Modifier.focusRequester(first),
                    compact = !wide,
                )
                if (pos > 30) {
                    AButton("↻ Desde el inicio", { Playback.start(ctx, listOf(item), 0, live = false) }, primary = false, compact = !wide)
                }
                AButton(
                    if (fav) "♥ En favoritos" else "♡ Favorito",
                    {
                        Store.favorites[item.id] = !fav
                        scope.launch { runCatching { Api.setFavorite(item.id, !fav); Store.loadHome() } }
                    },
                    primary = false,
                    compact = !wide,
                )
            }
        }
        SynopsisAndCastCard(item.overview, item.cast, compact = false)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SeriesDetail(series: Series, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val all = remember(series) { Playback.episodesOf(series) }
    var season by remember(series) { mutableIntStateOf(0) }
    val first = remember { FocusRequester() }
    val lastSeen = Store.home?.continueWatching?.firstOrNull { cw -> all.any { it.id == cw.id } }
    val wide = isWide()
    LaunchedEffect(series.title) { runCatching { first.requestFocus() } }

    fun play(ep: Item) {
        val idx = all.indexOfFirst { it.id == ep.id }.coerceAtLeast(0)
        Playback.start(ctx, all, idx, live = false, startAtS = Store.progress[ep.id]?.first ?: 0, title = series.title)
    }

    val eps = series.seasons.getOrNull(season)?.episodes.orEmpty()

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp, start = 4.dp, end = 4.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item(key = "header") {
            CinematicHeader(
                title = series.title,
                logo = series.logo,
                year = series.year,
                rating = series.rating,
                genres = series.genres,
                subtitle = if (series.seasons.isNotEmpty()) "${series.seasons.size} ${if (series.seasons.size == 1) "temporada" else "temporadas"} · ${all.size} episodios" else null,
                onBack = onBack,
            ) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.padding(top = 4.dp),
                ) {
                    if (lastSeen != null) {
                        AButton("▶ Seguir viendo", { play(lastSeen) }, Modifier.focusRequester(first), compact = !wide)
                    } else {
                        AButton("▶ Ver desde el inicio", { all.firstOrNull()?.let { play(it) } }, Modifier.focusRequester(first), compact = !wide)
                    }
                }
            }
        }
        if (!series.overview.isNullOrBlank() || series.cast.isNotEmpty()) {
            item(key = "meta") {
                SynopsisAndCastCard(series.overview, series.cast, compact = true)
            }
        }
        if (series.seasons.size > 1) {
            item(key = "seasons") {
                CategoryChips(series.seasons.map { "Temporada ${it.season}" }, season) { season = it }
            }
        }
        item(key = "ep_title") {
            SectionTitle("Episodios (${eps.size})")
        }
        items(eps, key = { it.id }) { ep ->
            val p = progressOf(ep.id)
            ListRow({ play(ep) }) { focused ->
                Box(
                    Modifier
                        .clip(RoundedCornerShape(9.dp))
                        .background(AstralBrushes.primaryGradient)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        ep.episode?.let { "E%02d".format(it) } ?: "▶",
                        color = Color.White,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 12.sp,
                    )
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        ep.title,
                        color = AstralColors.Text,
                        fontWeight = if (focused) FontWeight.Bold else FontWeight.SemiBold,
                        fontSize = 14.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (p > 0.01f && p < 0.9f) {
                        Box(Modifier.fillMaxWidth(0.6f).height(5.dp).clip(RoundedCornerShape(999.dp)).background(AstralColors.Panel3)) {
                            Box(Modifier.fillMaxWidth(p.coerceIn(0f, 1f)).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(AstralColors.Accent))
                        }
                    }
                }
                when {
                    p >= 0.9f -> PillBadge("✓ Visto", ok = true)
                    p > 0.01f -> Text("${(p * 100).toInt()}%", color = AstralColors.Accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    else -> Text("▶", color = AstralColors.Muted, fontSize = 14.sp)
                }
            }
        }
    }
}

// ---------------- Mi cuenta (sin mostrar servidor) ----------------

fun parseIso(s: String?): Long? {
    if (s.isNullOrBlank()) return null
    return runCatching {
        val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
        f.parse(s.take(19))!!.time
    }.getOrNull()
}

@Composable
fun AccountSection(onLogout: () -> Unit) {
    val me = Store.me ?: return Loading()
    val scope = rememberCoroutineScope()
    var updateMsg by remember { mutableStateOf<String?>(null) }
    val exp = parseIso(me.expiresAt)
    val expText = exp?.let { SimpleDateFormat("dd/MM/yyyy · HH:mm", Locale("es", "AR")).format(java.util.Date(it)) } ?: "—"
    val daysLeft = exp?.let { ((it - System.currentTimeMillis()) / 86_400_000L).toInt() }
    val active = me.accessOk && (daysLeft == null || daysLeft >= 0)
    val progress = when {
        daysLeft == null -> 1f
        daysLeft <= 0 -> 0.04f
        me.isDemo -> 0.5f
        else -> (daysLeft / 30f).coerceIn(0.08f, 1f)
    }
    val initial = me.username.firstOrNull()?.uppercaseChar()?.toString() ?: "A"
    val deviceLabel = (if (Device.isTv) "TV · " else "") + android.os.Build.MODEL

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 6.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column(Modifier.widthIn(max = 680.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            // Tarjeta de membresía VIP
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .background(AstralBrushes.primaryGradient)
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            Modifier
                                .size(48.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(Color(0x4D000000))
                                .border(1.dp, Color(0x40FFFFFF), RoundedCornerShape(16.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(initial, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Black)
                        }
                        Column {
                            Text(me.username, color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                            Text(
                                if (me.isDemo) "Prueba de ${me.demoHours} h" else "Suscripción mensual",
                                color = Color(0xD9FFFFFF),
                                fontSize = 13.sp,
                            )
                        }
                    }
                    Row(
                        Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(Color(0x4D000000))
                            .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(999.dp))
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(Modifier.size(7.dp).clip(CircleShape).background(if (active) Color(0xFF3DDC97) else Color(0xFFFF5C7A)))
                        Text(if (active) "ACTIVA" else "VENCIDA", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold)
                    }
                }
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Vence: $expText", color = Color(0xE6FFFFFF), fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        daysLeft?.let { d ->
                            Text(
                                if (d >= 0) "$d días restantes" else "Vencido",
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold,
                            )
                        }
                    }
                    Box(Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(999.dp)).background(Color(0x4D000000))) {
                        Box(Modifier.fillMaxWidth(progress).fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(Color.White))
                    }
                }
            }

            // 2 tarjetas rápidas: Pantallas + Este equipo
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatCard(
                    label = "Pantallas a la vez",
                    value = "${me.maxScreens} ${if (me.maxScreens == 1) "pantalla" else "pantallas"}",
                    accent = true,
                    modifier = Modifier.weight(1f),
                )
                StatCard(
                    label = "Este equipo",
                    value = deviceLabel,
                    accent = false,
                    modifier = Modifier.weight(1f),
                )
            }

            // Ajustes agrupados (Apariencia + Actualizaciones)
            val cardShape = RoundedCornerShape(16.dp)
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(AstralColors.Panel)
                    .border(1.dp, AstralColors.Border, cardShape),
            ) {
                Focusable(onClick = { Store.toggleDarkMode() }, shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp), focusScale = 1.01f) {
                    Row(
                        Modifier.fillMaxWidth().padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text("Apariencia de la app", color = AstralColors.Text, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                            Text(
                                if (Store.darkMode) "Modo oscuro activo" else "Modo claro activo",
                                color = AstralColors.Muted,
                                fontSize = 12.sp,
                            )
                        }
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(AstralBrushes.primaryGradient)
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                        ) {
                            Text(
                                if (Store.darkMode) "🌙 Oscuro" else "☀️ Claro",
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
                HorizontalDivider(thickness = 1.dp, color = AstralColors.Border)
                Focusable(
                    onClick = {
                        updateMsg = "Buscando actualización…"
                        scope.launch { updateMsg = Updater.check(force = true) }
                    },
                    shape = RoundedCornerShape(bottomStart = 16.dp, bottomEnd = 16.dp),
                    focusScale = 1.01f,
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text("Versión de la app", color = AstralColors.Text, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                            Text(
                                updateMsg ?: "AstralTV v${BuildConfig.VERSION_NAME}",
                                color = AstralColors.Muted,
                                fontSize = 12.sp,
                            )
                        }
                        PillBadge("↻ Actualizar", accent = true)
                    }
                }
            }

            AButton(
                "Cerrar sesión",
                {
                    Prefs.token = null
                    onLogout()
                },
                modifier = Modifier.fillMaxWidth(),
                primary = false,
                danger = true,
            )
            Text(
                "Para renovar o sumar pantallas escribinos por WhatsApp.",
                color = AstralColors.Muted,
                fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
            )
        }
    }
}

@Composable
private fun StatCard(label: String, value: String, accent: Boolean, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(14.dp)
    Column(
        modifier
            .clip(shape)
            .background(AstralColors.Panel)
            .border(1.dp, AstralColors.Border, shape)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(label, color = AstralColors.Muted, fontSize = 12.sp)
        Text(
            value,
            color = if (accent) AstralColors.Accent else AstralColors.Text,
            fontSize = 16.sp,
            fontWeight = FontWeight.ExtraBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
