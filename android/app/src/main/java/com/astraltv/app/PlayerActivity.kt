package com.astraltv.app

import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Reproductor ExoPlayer (Media3).
 * - Pide un enlace temporal a /api/play (valida vencimiento y tope de pantallas).
 * - Manda latidos a /api/heartbeat mientras reproduce y guarda el progreso.
 * - En vivo: ▲▼ / CH+ CH− / números cambian de canal. Películas: ◀▶ adelanta/atrasa 10 s.
 * - Series: al terminar pasa solo al capítulo siguiente.
 * - Al salir libera la pantalla con /api/stop.
 */
@OptIn(UnstableApi::class)
class PlayerActivity : ComponentActivity() {
    private lateinit var exo: ExoPlayer
    private lateinit var view: PlayerView
    private lateinit var banner: TextView
    private lateinit var overlay: TextView

    private var item: Item? = null
    private var format = "unknown"
    private var streamUrl = ""
    private var triedHls = false
    private var liveRetries = 0
    private var resumeMs = 0L

    private var playJob: Job? = null
    private var hbJob: Job? = null
    private var nextJob: Job? = null
    private var bannerJob: Job? = null
    private var numberJob: Job? = null
    private var numberBuf = ""

    private val live get() = Playback.live

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Playback.queue.isEmpty()) { finish(); return }
        immersive()

        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(Api.userAgent)
            .setAllowCrossProtocolRedirects(true) // /s/<ticket> (https) redirige a orígenes http
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
        exo = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(this).setDataSourceFactory(http))
            .build()
        exo.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
        exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon().setPreferredAudioLanguage("es").build()
        exo.addListener(listener)

        view = PlayerView(this).apply {
            player = NavPlayer(exo)
            keepScreenOn = true
            setShowSubtitleButton(true)
            setShowNextButton(true)
            setShowPreviousButton(true)
            controllerShowTimeoutMs = 4000
            setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
        }
        banner = label(20f).apply { visibility = View.GONE }
        overlay = label(19f).apply { visibility = View.GONE; gravity = Gravity.CENTER }

        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(banner, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START).apply { setMargins(dp(32), dp(24), dp(32), 0) })
        root.addView(overlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER).apply { setMargins(dp(40), 0, dp(40), 0) })
        setContentView(root)

        load(Playback.startAtS)
    }

    // ---------- carga y reproducción ----------

    private fun load(startAtS: Int = 0) {
        nextJob?.cancel(); hbJob?.cancel(); playJob?.cancel()
        val it = Playback.queue[Playback.index]
        item = it
        hideOverlay()
        showBanner()
        exo.stop()
        exo.clearMediaItems()
        liveRetries = 0
        playJob = lifecycleScope.launch {
            try {
                val info = Api.play(it.id)
                format = info.format
                streamUrl = info.streamUrl
                triedHls = false
                resumeMs = if (live) 0 else startAtS * 1000L
                start(format)
                startHeartbeat(info.heartbeatEvery)
            } catch (e: ApiException) {
                showOverlay(
                    when (e.code) {
                        "screens_limit", "screen_limit" -> e.message + "\n\nCerrá la reproducción en otro equipo y volvé a intentar."
                        else -> e.message ?: "No se pudo reproducir"
                    } + if (live && Playback.queue.size > 1) "\n\n▲▼ cambiar de canal · Atrás para salir" else "\n\nAtrás para salir",
                )
                if (e.status == 401) finish()
            }
        }
    }

    private fun start(fmt: String) {
        val b = MediaItem.Builder().setUri(streamUrl)
        when (fmt) {
            "hls" -> b.setMimeType(MimeTypes.APPLICATION_M3U8)
            "mpegts" -> b.setMimeType(MimeTypes.VIDEO_MP2T)
        }
        if (live) b.setLiveConfiguration(MediaItem.LiveConfiguration.Builder().setTargetOffsetMs(8_000).build())
        exo.setMediaItem(b.build(), resumeMs)
        exo.prepare()
        exo.playWhenReady = true
    }

    private val listener = object : Player.Listener {
        override fun onPlayerError(error: PlaybackException) {
            // Formato desconocido (enlace sin extensión): se reintenta como HLS
            if (!triedHls && format != "hls") {
                triedHls = true
                resumeMs = if (live) 0 else exo.currentPosition.coerceAtLeast(resumeMs)
                start("hls")
                return
            }
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                exo.seekToDefaultPosition(); exo.prepare(); return
            }
            if (live && liveRetries < 3 && error.errorCode in 2000..2999) { // errores de red: reintenta
                liveRetries++
                lifecycleScope.launch { delay(3000L * liveRetries); start(if (triedHls) "hls" else format) }
                return
            }
            showOverlay(
                "No se pudo reproducir este contenido." +
                    (if (live && Playback.queue.size > 1) "\n\n▲▼ probá otro canal · Atrás para salir" else "\n\nAtrás para salir"),
            )
        }

        override fun onPlaybackStateChanged(state: Int) {
            if (state == Player.STATE_READY) { hideOverlay(); liveRetries = 0 }
            if (state == Player.STATE_ENDED && !live) onEnded()
        }
    }

    private fun startHeartbeat(everyS: Int) {
        hbJob = lifecycleScope.launch {
            while (isActive) {
                delay(everyS * 1000L)
                sendHeartbeat()
            }
        }
    }

    private suspend fun sendHeartbeat() {
        val it = item ?: return
        val pos = if (live) null else exo.currentPosition / 1000
        val dur = if (live || exo.duration == C.TIME_UNSET) null else exo.duration / 1000
        try {
            val r = Api.heartbeat(it.id, pos, dur)
            if (pos != null) Store.progress[it.id] = pos.toInt() to (dur ?: 0L).toInt()
            if (!r.ok) {
                hbJob?.cancel()
                exo.stop()
                showOverlay((r.message ?: "Se cortó la reproducción") + "\n\nAtrás para salir")
            }
        } catch (_: ApiException) { /* sin conexión: se reintenta en el próximo latido */ }
    }

    private fun onEnded() {
        val it = item ?: return
        val durS = (exo.duration / 1000).coerceAtLeast(0)
        Store.progress[it.id] = durS.toInt() to durS.toInt()
        lifecycleScope.launch { runCatching { Api.heartbeat(it.id, durS, durS) } }
        if (Playback.index >= Playback.queue.size - 1) { finish(); return }
        val next = Playback.queue[Playback.index + 1]
        nextJob = lifecycleScope.launch {
            for (s in 10 downTo 1) {
                showOverlay("Siguiente capítulo en $s…\n${next.title}\n\nOK para verlo ya · Atrás para salir")
                delay(1000)
            }
            go(1)
        }
    }

    /** Cambia de canal / capítulo dentro de la cola. */
    private fun go(delta: Int) {
        if (Playback.queue.size < 2) return
        val n = Playback.queue.size
        val target = if (live) ((Playback.index + delta) % n + n) % n else (Playback.index + delta)
        if (target !in 0 until n) return
        lifecycleScope.launch { if (!live) sendHeartbeat() }
        Playback.index = target
        load(if (live) 0 else Store.progress[Playback.queue[target].id]?.first?.takeIf { p ->
            val d = Store.progress[Playback.queue[target].id]?.second ?: 0
            d == 0 || p < d * 0.95
        } ?: 0)
    }

    // ---------- control remoto ----------

    @SuppressLint("RestrictedApi") // falso positivo conocido de ComponentActivity
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)
        val code = event.keyCode
        val controls = view.isControllerFullyVisible

        if (nextJob?.isActive == true) {
            when (code) {
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> { nextJob?.cancel(); go(1); return true }
                KeyEvent.KEYCODE_BACK -> { nextJob?.cancel(); finish(); return true }
            }
        }
        if (code == KeyEvent.KEYCODE_BACK && controls) { view.hideController(); return true }

        if (live) {
            when (code) {
                KeyEvent.KEYCODE_CHANNEL_UP -> { go(1); return true }
                KeyEvent.KEYCODE_CHANNEL_DOWN -> { go(-1); return true }
                KeyEvent.KEYCODE_DPAD_UP -> if (!controls) { go(-1); return true }
                KeyEvent.KEYCODE_DPAD_DOWN -> if (!controls) { go(1); return true }
                KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_GUIDE -> { showBanner(); return true }
            }
            val digit = when (code) {
                in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> code - KeyEvent.KEYCODE_0
                in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> code - KeyEvent.KEYCODE_NUMPAD_0
                else -> -1
            }
            if (digit >= 0) { typeNumber(digit); return true }
        } else if (!controls) {
            when (code) {
                KeyEvent.KEYCODE_DPAD_LEFT -> { seekBy(-10_000); return true }
                KeyEvent.KEYCODE_DPAD_RIGHT -> { seekBy(10_000); return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun seekBy(ms: Long) {
        val d = exo.duration
        val target = (exo.currentPosition + ms).coerceAtLeast(0).let { if (d != C.TIME_UNSET) it.coerceAtMost(d - 1000) else it }
        exo.seekTo(target)
        view.showController()
    }

    private fun typeNumber(d: Int) {
        if (numberBuf.length >= 4) numberBuf = ""
        numberBuf += d
        showBanner("Canal ${numberBuf}_")
        numberJob?.cancel()
        numberJob = lifecycleScope.launch {
            delay(1500)
            val n = numberBuf.toIntOrNull() ?: 0
            numberBuf = ""
            if (n in 1..Playback.queue.size) { go(n - 1 - Playback.index) } else showBanner("No existe el canal $n")
        }
    }

    // ---------- textos en pantalla ----------

    private fun showBanner(text: String? = null) {
        val it = item ?: return
        banner.text = text ?: if (live) "● EN VIVO  ·  ${Playback.index + 1}  ${it.title}" else listOfNotNull(Playback.title, it.title).joinToString("\n")
        banner.visibility = View.VISIBLE
        bannerJob?.cancel()
        bannerJob = lifecycleScope.launch { delay(4000); banner.visibility = View.GONE }
    }

    private fun showOverlay(text: String) { overlay.text = text; overlay.visibility = View.VISIBLE }
    private fun hideOverlay() { overlay.visibility = View.GONE }

    private fun label(sizeSp: Float) = TextView(this).apply {
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        setPadding(dp(20), dp(12), dp(20), dp(12))
        background = GradientDrawable().apply {
            setColor(0xDC0E0917.toInt())
            setStroke(dp(2), 0xCC8A2BFF.toInt())
            cornerRadius = dp(14).toFloat()
        }
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun immersive() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    // ---------- ciclo de vida ----------

    override fun onStop() {
        super.onStop()
        // Si sale con Home o apaga la pantalla, se corta y se libera la pantalla para otro equipo
        if (!isChangingConfigurations) finish()
    }

    override fun onDestroy() {
        if (::exo.isInitialized) {
            val it = item
            val pos = if (live) null else exo.currentPosition / 1000
            val dur = if (live || exo.duration == C.TIME_UNSET) null else exo.duration / 1000
            if (it != null && pos != null) Store.progress[it.id] = pos.toInt() to (dur ?: 0L).toInt()
            exo.release()
            AstralApp.scope.launch {
                if (it != null && pos != null) runCatching { Api.heartbeat(it.id, pos, dur) }
                Api.stop()
                runCatching { Store.loadHome() }
            }
        }
        super.onDestroy()
    }

    /** Hace que los botones ⏮ ⏭ del reproductor cambien de canal o de capítulo. */
    private inner class NavPlayer(p: Player) : ForwardingPlayer(p) {
        override fun getAvailableCommands(): Player.Commands = Player.Commands.Builder().addAll(super.getAvailableCommands())
            .add(Player.COMMAND_SEEK_TO_NEXT).add(Player.COMMAND_SEEK_TO_PREVIOUS)
            .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM).add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .build()
        override fun isCommandAvailable(command: Int): Boolean = when (command) {
            Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> Playback.queue.size > 1 && (live || Playback.index < Playback.queue.size - 1)
            Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> live && Playback.queue.size > 1 || !live
            else -> super.isCommandAvailable(command)
        }
        override fun seekToNext() = go(1)
        override fun seekToNextMediaItem() = go(1)
        override fun seekToPrevious() {
            if (!live && (exo.currentPosition > 5000 || Playback.index == 0)) exo.seekTo(0) else go(-1)
        }
        override fun seekToPreviousMediaItem() = seekToPrevious()
    }
}
