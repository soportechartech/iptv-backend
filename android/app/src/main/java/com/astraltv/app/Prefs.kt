package com.astraltv.app

import android.content.Context
import android.content.SharedPreferences
import java.util.UUID

/** Token del dispositivo y un identificador estable del equipo. */
object Prefs {
    private lateinit var sp: SharedPreferences

    fun init(ctx: Context) {
        sp = ctx.getSharedPreferences("astraltv", Context.MODE_PRIVATE)
        if (sp.getString("fingerprint", null) == null) {
            sp.edit().putString("fingerprint", "and-" + UUID.randomUUID().toString()).apply()
        }
    }

    val fingerprint: String get() = sp.getString("fingerprint", null)!!

    var token: String?
        get() = sp.getString("token", null)
        set(v) { sp.edit().apply { if (v == null) remove("token") else putString("token", v) }.apply() }

    var skippedVersion: Int
        get() = sp.getInt("skippedVersion", 0)
        set(v) { sp.edit().putInt("skippedVersion", v).apply() }

    var darkMode: Boolean
        get() = sp.getBoolean("darkMode", true)
        set(v) { sp.edit().putBoolean("darkMode", v).apply() }
}
