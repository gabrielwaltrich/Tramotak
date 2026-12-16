package io.github.gabrielwaltrich.tramotak.notifications

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import io.github.gabrielwaltrich.tramotak.MainActivity
import java.util.Calendar

/** Receptor de lembretes de estudo (revisão de flashcards e tarefas do Planner — P5/M3). */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "Hora de estudar"
        val body = intent.getStringExtra(EXTRA_BODY) ?: "Abra o Tramotak para continuar seus estudos."
        val tab = intent.getStringExtra(EXTRA_TAB) ?: "home"
        val id = intent.getIntExtra(EXTRA_ID, 5001)
        ensureChannel(context)
        val open = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_TAB, tab)
        }
        val pi = PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(id, notif)
        }
    }

    companion object {
        const val CHANNEL_ID = "tramotak_reminders"
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        const val EXTRA_TAB = "open_tab"
        const val EXTRA_ID = "notif_id"

        fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Lembretes de estudo", NotificationManager.IMPORTANCE_DEFAULT))
        }
    }
}

object ReminderScheduler {
    private const val DAILY_REVIEW_REQ = 6100

    /** Agenda o lembrete diário de revisão de flashcards (ex.: "20:00"). */
    fun scheduleDailyReview(context: Context, hhmm: String?) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            putExtra(ReminderReceiver.EXTRA_TITLE, "Revisão de flashcards")
            putExtra(ReminderReceiver.EXTRA_BODY, "Suas cartas de hoje estão esperando no Tramotak.")
            putExtra(ReminderReceiver.EXTRA_TAB, "review")
            putExtra(ReminderReceiver.EXTRA_ID, DAILY_REVIEW_REQ)
        }
        val pi = PendingIntent.getBroadcast(context, DAILY_REVIEW_REQ, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (hhmm.isNullOrBlank()) {
            am.cancel(pi)
            return
        }
        val parts = hhmm.split(':')
        val h = parts.getOrNull(0)?.toIntOrNull()?.coerceIn(0, 23) ?: return
        val m = parts.getOrNull(1)?.toIntOrNull()?.coerceIn(0, 59) ?: return
        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, h)
            set(Calendar.MINUTE, m)
            set(Calendar.SECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        runCatching {
            am.setInexactRepeating(AlarmManager.RTC_WAKEUP, cal.timeInMillis, AlarmManager.INTERVAL_DAY, pi)
        }
    }

    /** Agenda um lembrete pontual para uma tarefa do Planner. */
    fun scheduleTask(context: Context, taskId: String, title: String, triggerAtMs: Long) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val req = 7000 + (taskId.hashCode() and 0x7FFF)
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            putExtra(ReminderReceiver.EXTRA_TITLE, title)
            putExtra(ReminderReceiver.EXTRA_BODY, "Tarefa agendada no Planner do Tramotak.")
            putExtra(ReminderReceiver.EXTRA_TAB, "planner")
            putExtra(ReminderReceiver.EXTRA_ID, req)
        }
        val pi = PendingIntent.getBroadcast(context, req, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            }
        }
    }
}
