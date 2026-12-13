package com.astraltv.app

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class ApiException(val status: Int, val code: String?, message: String) : Exception(message)

data class Item(
    val id: String,
    val type: String,
    val title: String,
    val logo: String?,
    val positionS: Int = 0,
    val durationS: Int = 0,
    val episode: Int? = null,
    val overview: String? = null,
    val cast: List<String> = emptyList(),
    val year: String? = null,
    val rating: String? = null,
    val genres: List<String> = emptyList(),
)

data class Category(val id: String, val name: String, val items: List<Item>, val series: List<Series> = emptyList())
data class Season(val season: Int, val episodes: List<Item>)
data class Series(
    val title: String,
    val logo: String?,
    val seasons: List<Season>,
    val overview: String? = null,
    val cast: List<String> = emptyList(),
    val year: String? = null,
    val rating: String? = null,
    val genres: List<String> = emptyList(),
)

data class Me(
    val username: String,
    val isDemo: Boolean,
    val demoHours: Int,
    val maxScreens: Int,
    val expiresAt: String?,
    val accessOk: Boolean,
    val accessMessage: String?,
)

data class AppVersion(val versionCode: Int, val versionName: String, val apkUrl: String, val mandatory: Boolean, val notes: String?)

data class Home(
    val continueWatching: List<Item>,
    val featured: List<Item>,
    val favorites: List<Item>,
    val liveChannels: List<Item> = emptyList(),
    val movies: List<Item> = emptyList(),
    val series: List<Series> = emptyList(),
    val announcements: List<String>,
    val latestApp: AppVersion?,
)

data class PairStart(val code: String, val display: String, val pollSecret: String, val expiresIn: Int)
data class PlayInfo(val streamUrl: String, val format: String, val heartbeatEvery: Int)
data class Heartbeat(val ok: Boolean, val code: String?, val message: String?)

/** Cliente del backend AstralTV (las mismas rutas que usa la Web App /tv). */
object Api {
    val base: String = BuildConfig.API_BASE_URL.trimEnd('/')

    /** Se pone en true cuando el servidor rechaza el token (dispositivo dado de baja). */
    val sessionLost = MutableStateFlow(false)

    private val json = "application/json; charset=utf-8".toMediaType()
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    val userAgent = "AstralTV-Android/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})"

    private suspend fun call(method: String, path: String, body: JSONObject? = null, auth: Boolean = true): String =
        withContext(Dispatchers.IO) {
            val rb = when {
                body != null -> body.toString().toRequestBody(json)
                method == "POST" || method == "PUT" -> "{}".toRequestBody(json)
                else -> null
            }
            val req = Request.Builder()
                .url(base + path)
                .method(method, rb)
                .header("User-Agent", userAgent)
                .header("Cache-Control", "no-cache")
            val token = Prefs.token
            if (auth && token != null) req.header("Authorization", "Bearer $token")
            val resp = try {
                http.newCall(req.build()).execute()
            } catch (e: IOException) {
                throw ApiException(0, "network", "No hay conexión con el servidor")
            }
            resp.use { r ->
                val text = r.body?.string() ?: ""
                if (!r.isSuccessful) {
                    val err = runCatching { JSONObject(text) }.getOrNull()
                    val code = err?.optString("error")?.ifBlank { null }
                    val msg = err?.optString("message")?.ifBlank { null } ?: "Error ${r.code}"
                    if (r.code == 401 && auth && token != null) sessionLost.value = true
                    throw ApiException(r.code, code, msg)
                }
                text
            }
        }

    private fun deviceBody() = JSONObject()
        .put("fingerprint", Prefs.fingerprint)
        .put("name", listOf(Build.MANUFACTURER, Build.MODEL).joinToString(" ").trim().take(60))
        .put("platform", if (Device.isTv) "androidtv" else "android")

    // ---------- Ingreso ----------
    suspend fun pairStart(): PairStart {
        val o = JSONObject(call("POST", "/api/device/pair/start", deviceBody(), auth = false))
        return PairStart(o.getString("code"), o.optString("display", o.getString("code")), o.getString("pollSecret"), o.optInt("expiresIn", 600))
    }

    /** Devuelve el token cuando el código fue activado, "expired" si venció, o null si sigue pendiente. */
    suspend fun pairPoll(p: PairStart): String? {
        val q = "code=" + enc(p.code) + "&secret=" + enc(p.pollSecret)
        val o = JSONObject(call("GET", "/api/device/pair/poll?$q", auth = false))
        return when (o.optString("status")) {
            "activated" -> o.getString("token")
            "expired" -> "expired"
            else -> null
        }
    }

    suspend fun login(user: String, pass: String): String {
        val b = deviceBody().put("username", user.trim().lowercase()).put("password", pass)
        return JSONObject(call("POST", "/api/device/login", b, auth = false)).getString("token")
    }

    suspend fun brand(): String = runCatching { JSONObject(call("GET", "/api/brand", auth = false)).optString("name", "AstralTV") }.getOrDefault("AstralTV")

    // ---------- Cuenta y contenido ----------
    suspend fun me(): Me {
        val o = JSONObject(call("GET", "/api/me"))
        val s = o.optJSONObject("subscription") ?: JSONObject()
        val a = o.optJSONObject("access") ?: JSONObject()
        return Me(
            username = o.optString("username"),
            isDemo = s.optBoolean("isDemo"),
            demoHours = s.optInt("demoHours"),
            maxScreens = s.optInt("maxScreens", 1),
            expiresAt = s.optString("expiresAt").ifBlank { null }.takeIf { it != "null" },
            accessOk = a.optBoolean("ok", true),
            accessMessage = a.optString("message").ifBlank { null },
        )
    }

    suspend fun home(): Home {
        val o = JSONObject(call("GET", "/api/home"))
        return Home(
            continueWatching = items(o.optJSONArray("continueWatching")),
            featured = items(o.optJSONArray("featured")),
            favorites = items(o.optJSONArray("favorites")),
            liveChannels = items(o.optJSONArray("liveChannels")),
            movies = items(o.optJSONArray("movies")),
            series = seriesList(o.optJSONArray("series")),
            announcements = o.optJSONArray("announcements").objects().map { it.optString("message") }.filter { it.isNotBlank() },
            latestApp = o.optJSONObject("latestApp")?.let(::appVersion),
        )
    }

    suspend fun catalog(type: String): List<Category> {
        val arr = JSONArray(call("GET", "/api/catalog?type=$type"))
        return arr.objects().map { c ->
            Category(
                id = c.optString("id"),
                name = c.optString("name"),
                items = items(c.optJSONArray("items")),
                series = seriesList(c.optJSONArray("series")),
            )
        }
    }

    private fun seriesList(arr: JSONArray?): List<Series> = arr.objects().map { s ->
        Series(
            title = s.optString("title"),
            logo = s.str("logo"),
            seasons = s.optJSONArray("seasons").objects().map { se ->
                Season(se.optInt("season", 1), se.optJSONArray("episodes").objects().map { e ->
                    Item(e.getString("id"), "series", e.optString("title"), s.str("logo"), episode = if (e.isNull("episode")) null else e.optInt("episode"))
                })
            },
            overview = s.str("overview"),
            cast = s.optJSONArray("cast").strings(),
            year = s.str("year"),
            rating = s.str("rating"),
            genres = s.optJSONArray("genres").strings(),
        )
    }

    suspend fun setFavorite(id: String, fav: Boolean) {
        call(if (fav) "PUT" else "DELETE", "/api/favorites/" + enc(id))
    }

    suspend fun latestApp(): AppVersion? {
        val t = call("GET", "/api/app/latest", auth = false).trim()
        if (t.isEmpty() || t == "null") return null
        return appVersion(JSONObject(t))
    }

    // ---------- Reproducción ----------
    suspend fun play(itemId: String): PlayInfo {
        val o = JSONObject(call("POST", "/api/play", JSONObject().put("itemId", itemId)))
        return PlayInfo(o.getString("streamUrl"), o.optString("format", "unknown"), o.optInt("heartbeatEverySeconds", 30).coerceIn(10, 120))
    }

    suspend fun heartbeat(itemId: String, positionS: Long?, durationS: Long?): Heartbeat {
        val b = JSONObject().put("itemId", itemId)
        if (positionS != null) b.put("positionS", positionS)
        if (durationS != null && durationS > 0) b.put("durationS", durationS)
        val o = JSONObject(call("POST", "/api/heartbeat", b))
        return Heartbeat(o.optBoolean("ok", true), o.str("code"), o.str("message"))
    }

    suspend fun stop() {
        runCatching { call("POST", "/api/stop") }
    }

    // ---------- utilidades ----------
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private fun appVersion(o: JSONObject) = AppVersion(
        o.optInt("version_code"), o.optString("version_name"), o.optString("apk_url"), o.optBoolean("mandatory"), o.str("notes"),
    )

    private fun items(a: JSONArray?): List<Item> = a.objects().map { o ->
        val m = o.optJSONObject("metadata")
        Item(
            id = o.getString("id"),
            type = o.optString("type", "live"),
            title = o.optString("title"),
            logo = o.str("logo"),
            positionS = o.optInt("position_s"),
            durationS = o.optInt("duration_s"),
            overview = m?.str("overview"),
            cast = m?.optJSONArray("cast").strings(),
            year = m?.str("year"),
            rating = m?.str("rating"),
            genres = m?.optJSONArray("genres").strings(),
        )
    }

    private fun JSONArray?.objects(): List<JSONObject> =
        if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

    private fun JSONArray?.strings(): List<String> =
        if (this == null) emptyList() else (0 until length()).mapNotNull { optString(it).ifBlank { null } }

    private fun JSONObject.str(k: String): String? = if (isNull(k)) null else optString(k).ifBlank { null }
}
