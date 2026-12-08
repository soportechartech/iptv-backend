package com.astraltv.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.astraltv.app.Api
import com.astraltv.app.ApiException
import com.astraltv.app.BuildConfig
import com.astraltv.app.Category
import com.astraltv.app.Device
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
        Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp, start = 4.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(title, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = AstralColors.Text, modifier = Modifier.weight(1f))
        if (actionLabel != null && onAction != null) {
            Focusable(onClick = onAction, shape = RoundedCornerShape(999.dp), focusScale = 1.05f) {
                Text(
                    actionLabel,
                    color = AstralColors.Accent,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.background(AstralColors.Panel).padding(horizontal = 12.dp, vertical = 6.dp),
                )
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

    PullToRefreshBox(
        isRefreshing = Store.refreshing,
        onRefresh = { scope.launch { runCatching { Store.refreshAll() } } },
        modifier = Modifier.fillMaxSize(),
    ) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        items(home.announcements) { a ->
            Box(
                Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(RoundedCornerShape(12.dp))
                    .background(AstralColors.Accent.copy(alpha = 0.25f)).padding(14.dp),
            ) { Text("📣 $a", color = AstralColors.Text, fontSize = 15.sp) }
        }
        if (!hasAny) item {
            Message("¡Bienvenido a ${Store.brand}!", "Todavía no hay contenido cargado. Probá actualizar en unos minutos.", Modifier.height(320.dp)) {
                AButton("Actualizar", onRetry, primary = false)
            }
        }
        if (home.continueWatching.isNotEmpty()) {
            item(key = "continueWatching") {
                HomeRowHeader("Seguir viendo")
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)) {
                    items(home.continueWatching, key = { "cw_" + it.id }) { it ->
                        PosterCard(it.title, it.logo, { open(it, home.continueWatching) }, progress = progressOf(it.id))
                    }
                }
            }
        }
        if (favs.isNotEmpty()) {
            item(key = "favorites") {
                HomeRowHeader("Mis favoritos")
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)) {
                    items(favs, key = { "fav_" + it.id }) { it ->
                        if (it.type == "live") ChannelCard(it.title, it.logo, { open(it, favs) })
                        else PosterCard(it.title, it.logo, { open(it, favs) }, progress = progressOf(it.id))
                    }
                }
            }
        }
        // Orden exacto solicitado: 1. TV en vivo -> 2. Películas -> 3. Series
        if (home.liveChannels.isNotEmpty()) {
            item(key = "home_live") {
                HomeRowHeader("TV en vivo", "Ver categorías ›") { onGoSection(Section.Live) }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)) {
                    items(home.liveChannels, key = { "live_" + it.id }) { ch ->
                        ChannelCard(ch.title, ch.logo, { open(ch, home.liveChannels) })
                    }
                }
            }
        }
        if (home.movies.isNotEmpty()) {
            item(key = "home_movies") {
                HomeRowHeader("Películas", "Ver categorías ›") { onGoSection(Section.Movies) }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)) {
                    items(home.movies, key = { "mov_" + it.id }) { mv ->
                        PosterCard(mv.title, mv.logo, { open(mv, home.movies) }, progress = progressOf(mv.id))
                    }
                }
            }
        }
        if (home.series.isNotEmpty()) {
            item(key = "home_series") {
                HomeRowHeader("Series", "Ver categorías ›") { onGoSection(Section.Series) }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp)) {
                    items(home.series, key = { "ser_" + it.title }) { s ->
                        PosterCard(s.title, s.logo, { openSeries(s) })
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
    if (error != null) return Message("No se pudo cargar", error) {
        AButton("Reintentar", { scope.launch { runCatching { Store.refreshAll("live") } } }, primary = false)
    }
    if (cats == null) return Loading()
    if (cats.isEmpty()) return PullToRefreshBox(
        isRefreshing = Store.refreshing,
        onRefresh = { scope.launch { runCatching { Store.refreshAll("live") } } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            Message("Todavía no hay canales", "Deslizá hacia abajo o tocá Actualizar para recargar.", Modifier.height(320.dp)) {
                AButton("Actualizar", { scope.launch { runCatching { Store.refreshAll("live") } } }, primary = false)
            }
        }
    }
    var sel by remember { mutableIntStateOf(0) }
    val cat = cats[sel.coerceIn(0, cats.size - 1)]
    val wide = isWide()

    val channels: @Composable (Modifier) -> Unit = { m ->
        PullToRefreshBox(
            isRefreshing = Store.refreshing,
            onRefresh = { scope.launch { runCatching { Store.refreshAll("live") } } },
            modifier = m,
        ) {
            LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(4.dp), contentPadding = PaddingValues(6.dp)) {
                itemsIndexed(cat.items, key = { _, it -> it.id }) { i, it ->
                    ListRow({ open(it, cat.items) }) { focused ->
                        Text("${i + 1}".padStart(3), color = AstralColors.Muted, fontSize = 15.sp, modifier = Modifier.width(36.dp))
                        Box(Modifier.size(width = 64.dp, height = 36.dp).clip(RoundedCornerShape(6.dp)).background(AstralColors.Panel2)) {
                            Logo(it.logo, it.title, Modifier.fillMaxSize().padding(3.dp), ContentScale.Fit)
                        }
                        Text(it.title, color = AstralColors.Text, fontWeight = if (focused) FontWeight.SemiBold else FontWeight.Normal, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        if (Store.favorites[it.id] == true) Text("♥", color = AstralColors.Accent)
                    }
                }
            }
        }
    }

    if (wide) {
        Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            LazyColumn(Modifier.width(230.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(4.dp), contentPadding = PaddingValues(6.dp)) {
                itemsIndexed(cats, key = { _, c -> c.id }) { i, c ->
                    ListRow({ sel = i }, selected = i == sel, onFocus = { sel = i }) { focused ->
                        Text(c.name, color = AstralColors.Text, fontWeight = if (focused || i == sel) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text("${c.items.size}", color = AstralColors.Muted, fontSize = 13.sp)
                    }
                }
            }
            channels(Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Column(Modifier.fillMaxSize()) {
            CategoryChips(cats.map { it.name }, sel) { sel = it }
            channels(Modifier.weight(1f).fillMaxWidth())
        }
    }
}

@Composable
private fun CategoryChips(names: List<String>, selected: Int, onSelect: (Int) -> Unit) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(vertical = 6.dp, horizontal = 4.dp)) {
        itemsIndexed(names) { i, n ->
            Focusable({ onSelect(i) }, selected = i == selected, shape = RoundedCornerShape(20.dp), focusScale = 1.04f) {
                Text(
                    n,
                    color = if (i == selected) Color.White else AstralColors.Text,
                    fontSize = 14.sp,
                    modifier = Modifier.background(if (i == selected) AstralColors.Accent else AstralColors.Panel).padding(horizontal = 14.dp, vertical = 8.dp),
                )
            }
        }
    }
}

// ---------------- Películas y Series ----------------

private data class Tile(val title: String, val logo: String?, val item: Item?, val series: Series?)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VodSection(type: String, open: (Item, List<Item>) -> Unit, openSeries: (Series) -> Unit) {
    val (cats, error) = rememberCatalog(type)
    val scope = rememberCoroutineScope()
    if (error != null) return Message("No se pudo cargar", error) {
        AButton("Reintentar", { scope.launch { runCatching { Store.refreshAll(type) } } }, primary = false)
    }
    if (cats == null) return Loading()
    if (cats.isEmpty()) return PullToRefreshBox(
        isRefreshing = Store.refreshing,
        onRefresh = { scope.launch { runCatching { Store.refreshAll(type) } } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            Message(
                if (type == "movie") "Todavía no hay películas" else "Todavía no hay series",
                "Deslizá hacia abajo o tocá Actualizar para recargar.",
                Modifier.height(320.dp),
            ) {
                AButton("Actualizar", { scope.launch { runCatching { Store.refreshAll(type) } } }, primary = false)
            }
        }
    }

    var sel by remember(type) { mutableIntStateOf(0) }
    var query by remember(type) { mutableStateOf("") }
    var searching by remember(type) { mutableStateOf(false) }
    val searchFocus = remember { FocusRequester() }
    val wide = isWide()

    fun tilesOf(c: Category): List<Tile> =
        if (type == "series") c.series.map { Tile(it.title, it.logo, null, it) }
        else c.items.map { Tile(it.title, it.logo, it, null) }

    val tiles = if (query.isNotBlank()) {
        val q = query.trim().lowercase()
        cats.flatMap { tilesOf(it) }.filter { it.title.lowercase().contains(q) }.distinctBy { it.title + (it.item?.id ?: "") }
    } else tilesOf(cats[sel.coerceIn(0, cats.size - 1)])

    val grid: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(4.dp)) {
                if (searching) {
                    OutlinedTextField(
                        value = query, onValueChange = { query = it }, singleLine = true, placeholder = { Text("Buscar por título") },
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        modifier = Modifier.weight(1f).focusRequester(searchFocus),
                    )
                    LaunchedEffect(Unit) { runCatching { searchFocus.requestFocus() } }
                    AButton("Cerrar", { query = ""; searching = false }, primary = false)
                } else {
                    AButton("🔍 Buscar", { searching = true }, primary = false)
                    Text(if (type == "movie") "${tiles.size} películas" else "${tiles.size} series", color = AstralColors.Muted, fontSize = 14.sp)
                }
            }
            PullToRefreshBox(
                isRefreshing = Store.refreshing,
                onRefresh = { scope.launch { runCatching { Store.refreshAll(type) } } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                if (tiles.isEmpty()) Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { Message("Sin resultados", modifier = Modifier.height(260.dp)) }
                else LazyVerticalGrid(
                    GridCells.Adaptive(140.dp), Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(tiles, key = { (it.item?.id ?: "") + it.title }) { t ->
                        PosterCard(t.title, t.logo, {
                            if (t.series != null) openSeries(t.series) else t.item?.let { open(it, emptyList()) }
                        }, progress = t.item?.let { progressOf(it.id) } ?: 0f)
                    }
                }
            }
        }
    }

    if (wide) {
        Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            LazyColumn(Modifier.width(220.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(4.dp), contentPadding = PaddingValues(6.dp)) {
                itemsIndexed(cats, key = { _, c -> c.id }) { i, c ->
                    ListRow({ sel = i; query = "" }, selected = i == sel && query.isBlank(), onFocus = { if (query.isBlank()) sel = i }) { focused ->
                        Text(c.name, color = AstralColors.Text, fontWeight = if (focused || (i == sel && query.isBlank())) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    }
                }
            }
            grid(Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Column(Modifier.fillMaxSize()) {
            CategoryChips(cats.map { it.name }, sel) { sel = it; query = "" }
            grid(Modifier.weight(1f))
        }
    }
}

// ---------------- Fichas ----------------

@Composable
private fun VodMetaBlock(year: String?, rating: String?, genres: List<String>, overview: String?, cast: List<String>, compact: Boolean = false) {
    val metaLine = buildList {
        if (!year.isNullOrBlank()) add(year)
        if (!rating.isNullOrBlank()) add("★ $rating")
        if (genres.isNotEmpty()) add(genres.joinToString(" · "))
    }.joinToString("  •  ")
    if (metaLine.isNotBlank()) {
        Text(metaLine, color = AstralColors.Accent, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
    if (!overview.isNullOrBlank()) {
        Text(
            overview,
            color = AstralColors.Text,
            fontSize = 15.sp,
            lineHeight = 22.sp,
            maxLines = if (compact) 4 else 12,
            overflow = TextOverflow.Ellipsis,
        )
    }
    if (cast.isNotEmpty()) {
        Text(
            "Reparto: ${cast.joinToString(", ")}",
            color = AstralColors.Muted,
            fontSize = 13.sp,
            maxLines = if (compact) 2 else 4,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MovieDetail(item: Item, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val pos = Store.progress[item.id]?.first ?: 0
    val fav = Store.favorites[item.id] == true
    LaunchedEffect(item.id) { runCatching { first.requestFocus() } }

    DetailLayout(item.title, item.logo) {
        VodMetaBlock(item.year, item.rating, item.genres, item.overview, item.cast)
        if (pos > 30) Text("Viste hasta ${fmtTime(pos)}", color = AstralColors.Muted, fontSize = 15.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            AButton(if (pos > 30) "▶ Continuar" else "▶ Reproducir", {
                Playback.start(ctx, listOf(item), 0, live = false, startAtS = if (pos > 30) pos else 0)
            }, Modifier.focusRequester(first))
            if (pos > 30) AButton("Desde el principio", { Playback.start(ctx, listOf(item), 0, live = false) }, primary = false)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            AButton(if (fav) "♥ En favoritos" else "♡ Agregar a favoritos", {
                Store.favorites[item.id] = !fav
                scope.launch { runCatching { Api.setFavorite(item.id, !fav); Store.loadHome() } }
            }, primary = false)
            AButton("Volver", onBack, primary = false)
        }
    }
}

@Composable
fun SeriesDetail(series: Series, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val all = remember(series) { Playback.episodesOf(series) }
    var season by remember(series) { mutableIntStateOf(0) }
    val first = remember { FocusRequester() }
    val lastSeen = Store.home?.continueWatching?.firstOrNull { cw -> all.any { it.id == cw.id } }
    LaunchedEffect(series.title) { runCatching { first.requestFocus() } }

    fun play(ep: Item) {
        val idx = all.indexOfFirst { it.id == ep.id }.coerceAtLeast(0)
        Playback.start(ctx, all, idx, live = false, startAtS = Store.progress[ep.id]?.first ?: 0, title = series.title)
    }

    DetailLayout(series.title, series.logo, scroll = false) {
        VodMetaBlock(series.year, series.rating, series.genres, series.overview, series.cast, compact = true)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (lastSeen != null) AButton("▶ Seguir viendo", { play(lastSeen) }, Modifier.focusRequester(first))
            else AButton("▶ Ver desde el principio", { all.firstOrNull()?.let { play(it) } }, Modifier.focusRequester(first))
            AButton("Volver", onBack, primary = false)
        }
        if (series.seasons.size > 1) CategoryChips(series.seasons.map { "Temporada ${it.season}" }, season) { season = it }
        val eps = series.seasons.getOrNull(season)?.episodes.orEmpty()
        LazyColumn(Modifier.fillMaxWidth().weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp), contentPadding = PaddingValues(vertical = 6.dp)) {
            items(eps, key = { it.id }) { ep ->
                val p = progressOf(ep.id)
                ListRow({ play(ep) }) { focused ->
                    Text(ep.episode?.let { "E$it" } ?: "•", color = AstralColors.Accent, fontWeight = FontWeight.Bold, modifier = Modifier.width(44.dp))
                    Text(ep.title, color = AstralColors.Text, fontWeight = if (focused) FontWeight.SemiBold else FontWeight.Normal, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    if (p > 0.9f) Text("✓ visto", color = AstralColors.Ok, fontSize = 13.sp)
                    else if (p > 0.01f) Text("${(p * 100).toInt()}%", color = AstralColors.Muted, fontSize = 13.sp)
                }
            }
        }
    }
}

@Composable
private fun DetailLayout(title: String, logo: String?, scroll: Boolean = true, body: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    val wide = isWide()
    val info: @Composable (Modifier) -> Unit = { m ->
        Column(
            if (scroll) m.verticalScroll(rememberScrollState()) else m,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(title, fontSize = 28.sp, fontWeight = FontWeight.Bold, color = AstralColors.Text)
            body()
        }
    }
    if (wide) {
        Row(Modifier.fillMaxSize().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(28.dp)) {
            Box(Modifier.width(220.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(14.dp))) { Logo(logo, title, Modifier.fillMaxSize()) }
            info(Modifier.weight(1f).fillMaxHeight())
        }
    } else {
        Column(Modifier.fillMaxSize().padding(8.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.width(150.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(14.dp))) { Logo(logo, title, Modifier.fillMaxSize()) }
            info(Modifier.weight(1f).fillMaxWidth())
        }
    }
}

// ---------------- Mi cuenta ----------------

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
    val expText = exp?.let { SimpleDateFormat("dd/MM/yyyy HH:mm", Locale("es", "AR")).format(java.util.Date(it)) } ?: "—"
    val daysLeft = exp?.let { ((it - System.currentTimeMillis()) / 86_400_000L).toInt() }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Mi cuenta", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = AstralColors.Text)
        InfoRow("Usuario", me.username)
        InfoRow("Plan", if (me.isDemo) "Prueba de ${me.demoHours} h" else "Suscripción")
        InfoRow("Pantallas a la vez", "${me.maxScreens}")
        InfoRow("Vence", expText + (daysLeft?.let { if (it >= 0) "  (faltan $it días)" else "  (vencido)" } ?: ""))
        InfoRow("Este equipo", (if (Device.isTv) "TV · " else "") + android.os.Build.MODEL)
        InfoRow("Versión de la app", BuildConfig.VERSION_NAME)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 8.dp)) {
            AButton(
                if (Store.darkMode) "☀️ Modo claro" else "🌙 Modo oscuro",
                { Store.toggleDarkMode() },
                primary = false,
            )
            AButton("Buscar actualización", {
                updateMsg = "Buscando…"
                scope.launch { updateMsg = Updater.check(force = true) }
            }, primary = false)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            AButton("Cerrar sesión", {
                Prefs.token = null
                onLogout()
            }, primary = false)
        }
        updateMsg?.let { Text(it, color = AstralColors.Muted) }
        Text("Para renovar o sumar pantallas escribinos por WhatsApp.", color = AstralColors.Muted, fontSize = 14.sp)
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(AstralColors.Panel).padding(14.dp)) {
        Text(label, color = AstralColors.Muted, modifier = Modifier.width(190.dp))
        Text(value, color = AstralColors.Text, fontWeight = FontWeight.SemiBold)
    }
}
