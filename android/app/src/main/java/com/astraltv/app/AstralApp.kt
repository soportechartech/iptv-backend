package com.astraltv.app

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class AstralApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Prefs.init(this)
        Store.darkMode = Prefs.darkMode
        Device.detect(this)
    }

    companion object {
        /** Para tareas que deben terminar aunque se cierre la pantalla (por ejemplo liberar la pantalla al salir). */
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}
