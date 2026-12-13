package com.astraltv.app

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay

/** Estado compartido de la app (cuenta, inicio, catálogos ya descargados, progreso, favoritos). */
object Store {
    var brand by mutableStateOf("AstralTV")
    var darkMode by mutableStateOf(true)
    var refreshing by mutableStateOf(false)
    var refreshNotice by mutableStateOf<String?>(null)
    var me by mutableStateOf<Me?>(null)
    var home by mutableStateOf<Home?>(null)
    val catalogs = mutableStateMapOf<String, List<Category>>()
    val favorites = mutableStateMapOf<String, Boolean>()
    /** segundos vistos / duración, para "Seguir viendo" y la barra de progreso */
    val progress = mutableStateMapOf<String, Pair<Int, Int>>()

    fun toggleDarkMode() {
        darkMode = !darkMode
        Prefs.darkMode = darkMode
    }

    fun clear() {
        me = null; home = null; refreshNotice = null
        catalogs.clear(); favorites.clear(); progress.clear()
    }

    suspend fun loadHome() {
        val h = Api.home()
        home = h
        favorites.clear()
        h.favorites.forEach { favorites[it.id] = true }
        h.continueWatching.forEach { progress[it.id] = it.positionS to it.durationS }
    }

    suspend fun catalog(type: String, force: Boolean = false): List<Category> {
        if (!force) catalogs[type]?.let { return it }
        return Api.catalog(type).also { catalogs[type] = it }
    }

    /**
     * Recarga cuenta, inicio y catálogo activo sin desmontar la pantalla ni reiniciar la app.
     * En celular se invoca al deslizar hacia abajo; en Android TV desde el botón de la barra lateral.
     */
    suspend fun refreshAll(activeType: String? = null) {
        if (refreshing) return
        refreshing = true
        val started = System.currentTimeMillis()
        var msg: String? = null
        try {
            brand = Api.brand()
            val freshMe = Api.me()
            me = freshMe
            if (freshMe.accessOk) {
                loadHome()
                val freshActive = activeType?.let { Api.catalog(it) }
                // Actualizar primero el catálogo visible y luego invalidar los demás para evitar parpadeo/desmontaje
                if (activeType != null && freshActive != null) {
                    catalogs[activeType] = freshActive
                }
                catalogs.keys.toList().forEach { k ->
                    if (k != activeType) catalogs.remove(k)
                }
            }
            msg = "✓ Catálogo actualizado"
        } catch (e: ApiException) {
            msg = e.message ?: "No se pudo actualizar"
        } catch (_: Exception) {
            msg = "No se pudo actualizar"
        } finally {
            // Duración mínima para que el indicador de PullToRefresh en Material3 se cierre siempre sin trabarse
            val elapsed = System.currentTimeMillis() - started
            if (elapsed < 380L) delay(380L - elapsed)
            refreshing = false
            refreshNotice = msg
        }
    }

    /** Busca la serie de un episodio (para armar la cola y pasar al capítulo siguiente). */
    suspend fun seriesOf(episodeId: String): Series? =
        catalog("series").asSequence().flatMap { it.series.asSequence() }
            .firstOrNull { s -> s.seasons.any { se -> se.episodes.any { it.id == episodeId } } }
}

/** Cola de reproducción que se le pasa al reproductor. */
object Playback {
    var queue: List<Item> = emptyList()
    var index = 0
    var live = false
    var startAtS = 0
    var title: String? = null

    fun start(ctx: Context, queue: List<Item>, index: Int, live: Boolean, startAtS: Int = 0, title: String? = null) {
        if (queue.isEmpty()) return
        this.queue = queue
        this.index = index.coerceIn(0, queue.size - 1)
        this.live = live
        this.startAtS = startAtS
        this.title = title
        ctx.startActivity(Intent(ctx, PlayerActivity::class.java))
    }

    fun episodesOf(s: Series): List<Item> = s.seasons.flatMap { se ->
        se.episodes.map { e -> e.copy(title = "T${se.season}" + (e.episode?.let { " E$it" } ?: "") + " · " + e.title) }
    }
}
