package com.astraltv.app

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration

/** Detecta si corre en un televisor (Android TV, Google TV, Fire TV). */
object Device {
    var isTv: Boolean = false
        private set

    fun detect(ctx: Context) {
        val ui = ctx.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        val pm = ctx.packageManager
        isTv = ui?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
            pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) ||
            pm.hasSystemFeature("amazon.hardware.fire_tv") ||
            !pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)
    }
}
