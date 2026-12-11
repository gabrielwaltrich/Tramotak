package io.github.gabrielwaltrich.tramotak.background

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.auth.AuthStatus
import java.util.concurrent.TimeUnit

/** Sincroniza com o Drive em segundo plano. Passa pelo mesmo `SyncGate` do botão "Sincronizar agora". */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as TramotakApp
        if (app.auth.status.value != AuthStatus.SignedIn) return Result.success()
        return try {
            app.syncNow()
            Result.success()
        } catch (e: Exception) {
            // Sem rede, cota do Google, token vencido: tenta de novo mais tarde (com espera crescente).
            if (runAttemptCount >= 3) Result.success() else Result.retry()
        }
    }
}

object SyncScheduler {
    private const val NAME = "tramotak-sync"

    /** A cada 30 min (o mínimo do Android é 15), só com rede. `KEEP` evita reiniciar o relógio a cada abertura do app. */
    fun schedule(context: Context) {
        val request = PeriodicWorkRequestBuilder<SyncWorker>(30, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request)
    }
}
