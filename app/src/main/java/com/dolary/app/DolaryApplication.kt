package com.dolary.app

import android.app.Application
import android.util.Log
import java.io.File

class DolaryApplication : Application() {

    override fun onCreate() {
        installReleaseCrashCapture()
        super.onCreate()
    }

    private fun installReleaseCrashCapture() {
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()

        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try {
                val crashFile = File(filesDir, "dolary_release_crash.txt")
                crashFile.writeText(
                    "stage=application_or_early_startup\n" +
                        "thread=${thread.name}\n" +
                        "time=${System.currentTimeMillis()}\n" +
                        Log.getStackTraceString(throwable)
                )
            } catch (_: Exception) {
            }

            try {
                previousHandler?.uncaughtException(thread, throwable)
            } catch (_: Exception) {
                android.os.Process.killProcess(android.os.Process.myPid())
            }
        }
    }
}
