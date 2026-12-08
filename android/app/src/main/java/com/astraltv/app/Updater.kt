package com.astraltv.app

import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import java.io.File

/**
 * Actualización OTA: compara con /api/app/latest (lo que publicás en el panel → Apps),
 * descarga el .apk con el gestor de descargas de Android y abre el instalador.
 */
object Updater {
    /** Versión nueva para ofrecer (la muestra un diálogo en MainActivity). */
    var offer by mutableStateOf<AppVersion?>(null)
    var progress by mutableStateOf<String?>(null)

    suspend fun check(force: Boolean): String {
        val v = try { Api.latestApp() } catch (e: ApiException) { return "No se pudo consultar: ${e.message}" }
        if (v == null || v.apkUrl.isBlank()) return "No hay versiones publicadas"
        if (v.versionCode <= BuildConfig.VERSION_CODE) return "Ya tenés la última versión (${BuildConfig.VERSION_NAME})"
        if (force || v.mandatory || Prefs.skippedVersion != v.versionCode) offer = v
        return "Hay una versión nueva: ${v.versionName}"
    }

    fun skip(v: AppVersion) { if (!v.mandatory) { Prefs.skippedVersion = v.versionCode; offer = null } }

    private fun absolute(url: String) = if (url.startsWith("http")) url else Api.base + "/" + url.trimStart('/')

    fun install(activity: Activity, v: AppVersion) {
        val url = absolute(v.apkUrl)
        // Android 8+: el usuario tiene que permitir "instalar apps desconocidas" para AstralTV
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            progress = "Permití instalar apps de AstralTV y volvé a tocar Actualizar"
            runCatching {
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName)))
            }.onFailure { openInBrowser(activity, url) }
            return
        }
        try {
            val dm = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val name = "astraltv-${v.versionCode}.apk"
            File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name).delete()
            val req = DownloadManager.Request(Uri.parse(url))
                .setTitle("AstralTV ${v.versionName}")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, name)
            val id = dm.enqueue(req)
            progress = "Descargando la actualización…"
            val app = activity.applicationContext
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(c: Context, i: Intent) {
                    if (i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return
                    runCatching { app.unregisterReceiver(this) }
                    val ok = dm.query(DownloadManager.Query().setFilterById(id)).use { cur ->
                        cur.moveToFirst() && cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
                    }
                    if (!ok) { progress = "La descarga falló. Probá de nuevo."; return }
                    progress = null
                    val apkUri = if (Build.VERSION.SDK_INT >= 24) dm.getUriForDownloadedFile(id)
                    else Uri.fromFile(File(app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name))
                    val install = Intent(Intent.ACTION_VIEW)
                        .setDataAndType(apkUri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    runCatching { app.startActivity(install) }.onFailure { openInBrowser(app, url) }
                }
            }
            ContextCompat.registerReceiver(app, receiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED)
        } catch (e: Exception) {
            // Algunos equipos (Fire TV, TV Box) no traen gestor de descargas: se abre el navegador
            openInBrowser(activity, url)
        }
    }

    private fun openInBrowser(ctx: Context, url: String) {
        runCatching {
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { progress = "Descargá la versión nueva desde: $url" }
    }
}
