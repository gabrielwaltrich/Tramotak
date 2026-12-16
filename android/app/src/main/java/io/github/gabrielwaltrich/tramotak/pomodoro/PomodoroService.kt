package io.github.gabrielwaltrich.tramotak.pomodoro

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import io.github.gabrielwaltrich.tramotak.MainActivity
import io.github.gabrielwaltrich.tramotak.TramotakApp

/** Notificação persistente do Pomodoro com botões de pausar/pular (P4). */
class PomodoroService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannels(this)
        val app = application as? TramotakApp
        when (intent?.action) {
            ACTION_PAUSE -> { app?.pomodoro?.pause(); stopSelf(); return START_NOT_STICKY }
            ACTION_SKIP -> { app?.pomodoro?.skip(); return START_NOT_STICKY }
        }
        val phase = intent?.getStringExtra(EXTRA_PHASE) ?: "Foco"
        val rem = intent?.getStringExtra(EXTRA_REMAINING) ?: "25:00"
        startForeground(NOTIF_ID, buildOngoing(this, phase, rem))
        running = true
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    companion object {
        const val CHANNEL_ONGOING = "tramotak_pomodoro_ongoing"
        const val CHANNEL_ALERTS = "tramotak_pomodoro_alerts"
        const val ACTION_START = "io.github.gabrielwaltrich.tramotak.POMODORO_START"
        const val ACTION_PAUSE = "io.github.gabrielwaltrich.tramotak.POMODORO_PAUSE"
        const val ACTION_SKIP = "io.github.gabrielwaltrich.tramotak.POMODORO_SKIP"
        const val EXTRA_PHASE = "phase"
        const val EXTRA_REMAINING = "remaining"
        private const val NOTIF_ID = 4101
        private const val ALERT_ID = 4102
        @Volatile private var running = false

        fun ensureChannels(ctx: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannel(NotificationChannel(CHANNEL_ONGOING, "Pomodoro em andamento", NotificationManager.IMPORTANCE_LOW))
            nm.createNotificationChannel(NotificationChannel(CHANNEL_ALERTS, "Avisos do Pomodoro", NotificationManager.IMPORTANCE_HIGH))
        }

        private fun buildOngoing(ctx: Context, phase: String, remaining: String): Notification {
            val openIntent = PendingIntent.getActivity(ctx, 1, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val pauseIntent = PendingIntent.getService(ctx, 2, Intent(ctx, PomodoroService::class.java).setAction(ACTION_PAUSE), PendingIntent.FLAG_IMMUTABLE)
            val skipIntent = PendingIntent.getService(ctx, 3, Intent(ctx, PomodoroService::class.java).setAction(ACTION_SKIP), PendingIntent.FLAG_IMMUTABLE)
            return NotificationCompat.Builder(ctx, CHANNEL_ONGOING)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle("Pomodoro · $phase")
                .setContentText("Restam $remaining")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openIntent)
                .addAction(0, "Pausar", pauseIntent)
                .addAction(0, "Pular", skipIntent)
                .build()
        }

        fun updateIfRunning(ctx: Context, state: PomodoroState, remainingMs: Long) {
            if (!running) return
            runCatching {
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.notify(NOTIF_ID, buildOngoing(ctx, state.phaseEnum.label, PomodoroEngine.formatTimer(remainingMs)))
            }
        }

        fun notifyPhaseEnd(ctx: Context, end: PhaseEnd) {
            runCatching {
                ensureChannels(ctx)
                val openIntent = PendingIntent.getActivity(ctx, 4, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val n = NotificationCompat.Builder(ctx, CHANNEL_ALERTS)
                    .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                    .setContentTitle("${end.ended.label} concluído!")
                    .setContentText("Próxima etapa: ${end.next.label}")
                    .setAutoCancel(true)
                    .setContentIntent(openIntent)
                    .build()
                nm.notify(ALERT_ID, n)
            }
        }
    }
}
