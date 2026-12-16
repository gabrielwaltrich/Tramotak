package io.github.gabrielwaltrich.tramotak

import android.app.PictureInPictureParams
import android.graphics.Color as AndroidColor
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import io.github.gabrielwaltrich.tramotak.notifications.ReminderReceiver
import io.github.gabrielwaltrich.tramotak.ui.AppearanceCatalog
import io.github.gabrielwaltrich.tramotak.ui.LocalEnterPip
import io.github.gabrielwaltrich.tramotak.ui.LocalLogin
import io.github.gabrielwaltrich.tramotak.ui.Tab
import io.github.gabrielwaltrich.tramotak.ui.TramotakTheme
import kotlinx.coroutines.launch
import io.github.gabrielwaltrich.tramotak.ui.TramotakApp as AppRoot

class MainActivity : ComponentActivity() {
    private val login = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        (application as TramotakApp).auth.handleResult(result.data)
    }

    override fun onStart() {
        super.onStart()
        val app = application as TramotakApp
        if (app.auth.signedIn) app.appScope.launch { runCatching { app.syncNow() } }
    }

    private fun enterPip() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching {
                enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9)).build())
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as TramotakApp
        val startTab = when (intent?.getStringExtra(ReminderReceiver.EXTRA_TAB)) {
            "review" -> Tab.Review
            "courses" -> Tab.Courses
            "planner", "study" -> Tab.Study
            else -> Tab.Home
        }
        setContent {
            val appearance by app.appearance.collectAsState()
            val systemDark = isSystemInDarkTheme()
            val isDark = AppearanceCatalog.isDark(appearance, systemDark)
            SideEffect {
                val style = if (isDark) {
                    SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                } else {
                    SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }
            TramotakTheme(appearance) {
                CompositionLocalProvider(
                    LocalLogin provides { app.auth.loginIntent()?.let { login.launch(it) } },
                    LocalEnterPip provides { enterPip() },
                ) {
                    AppRoot(app, initialTab = startTab)
                }
            }
        }
    }
}
