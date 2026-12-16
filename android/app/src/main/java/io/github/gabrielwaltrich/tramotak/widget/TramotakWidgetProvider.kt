package io.github.gabrielwaltrich.tramotak.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import io.github.gabrielwaltrich.tramotak.MainActivity
import io.github.gabrielwaltrich.tramotak.R
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.notifications.ReminderReceiver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking

/** Widget da tela inicial (M3/P10): mostra "Continuar assistindo" e "Cartas do dia". */
class TramotakWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val app = context.applicationContext as? TramotakApp
        val (resumeText, cardsText) = if (app != null) {
            runCatching {
                runBlocking(Dispatchers.IO) {
                    val last = app.db.study().lastWatchedNow()
                    val title = last?.let { app.db.library().lesson(it.courseId, it.lessonRel)?.title } ?: "Abra um curso para estudar"
                    val dueAndNew = app.db.flash().dueAndNewNow(System.currentTimeMillis() / 1000)
                    title to "$dueAndNew carta(s) para revisar hoje"
                }
            }.getOrDefault("Continuar no Tramotak" to "Revisar flashcards")
        } else "Continuar no Tramotak" to "Revisar flashcards"

        for (widgetId in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_tramotak)
            views.setTextViewText(R.id.widget_resume, resumeText)
            views.setTextViewText(R.id.widget_cards, cardsText)
            val openHome = PendingIntent.getActivity(context, 101, Intent(context, MainActivity::class.java).putExtra(ReminderReceiver.EXTRA_TAB, "home"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val openReview = PendingIntent.getActivity(context, 102, Intent(context, MainActivity::class.java).putExtra(ReminderReceiver.EXTRA_TAB, "review"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            views.setOnClickPendingIntent(R.id.widget_resume, openHome)
            views.setOnClickPendingIntent(R.id.widget_cards, openReview)
            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }
}
