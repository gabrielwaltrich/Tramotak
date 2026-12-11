package io.github.gabrielwaltrich.tramotak.background

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Exclusão mútua das rodadas de sincronização (manual + periódica): duas execuções simultâneas leriam os mesmos
 * pendentes e gravariam dois arquivos. Quem chega depois espera e então vê a fila já vazia. Todo chamador de
 * `SyncRunner.run` (botão, WorkManager) deve passar pela mesma instância.
 */
class SyncGate {
    private val mutex = Mutex()

    suspend fun <T> exclusive(block: suspend () -> T): T = mutex.withLock { block() }
}
