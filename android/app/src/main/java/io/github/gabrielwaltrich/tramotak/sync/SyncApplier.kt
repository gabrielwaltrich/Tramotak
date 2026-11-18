package io.github.gabrielwaltrich.tramotak.sync

enum class Outcome { APPLIED, DEFERRED, SKIPPED }

/** Aplica uma operação a uma entidade (anotação, progresso…). A implementação com Room vem nos marcos seguintes. */
fun interface EntityApplier {
    suspend fun apply(op: RemoteOp): Outcome
}

/** Onde ficam a versão (último carimbo) de cada linha e as operações que esperam algo que ainda não existe. */
interface VersionStore {
    suspend fun version(entity: String, key: String): String?
    suspend fun record(op: RemoteOp)
    suspend fun defer(op: RemoteOp)
    suspend fun undefer(entity: String, key: String)
}

data class ApplyResult(val applied: Int = 0, val stale: Int = 0, val deferred: Int = 0)

/**
 * Convergência (docs/SYNC.md §1 e §5): o mesmo conjunto de operações, em qualquer ordem e repetido, dá o mesmo estado.
 * Regra geral: por linha, o maior carimbo vence. Entidades imutáveis (revisões, sessões) só se somam.
 */
class SyncApplier(
    private val versions: VersionStore,
    private val appliers: Map<String, EntityApplier>,
    private val immutable: Set<String> = setOf("review", "study_session"),
    private val clock: HlcClock? = null,
) {
    suspend fun apply(ops: List<RemoteOp>): ApplyResult {
        var applied = 0
        var stale = 0
        var deferred = 0
        for (op in ops.sortedWith { a, b -> HlcText.compare(a.hlc, b.hlc) }) {
            clock?.observe(op.hlc)
            when (applyOne(op)) {
                Result.APPLIED -> applied++
                Result.STALE -> stale++
                Result.DEFERRED -> deferred++
            }
        }
        return ApplyResult(applied, stale, deferred)
    }

    private enum class Result { APPLIED, STALE, DEFERRED }

    private suspend fun applyOne(op: RemoteOp): Result {
        val applier = appliers[op.e] ?: return Result.STALE // entidade de um protocolo mais novo
        val current = versions.version(op.e, op.k)
        if (op.e !in immutable && current != null && HlcText.compare(current, op.hlc) >= 0) return Result.STALE
        return when (applier.apply(op)) {
            Outcome.DEFERRED -> {
                versions.defer(op)
                Result.DEFERRED
            }
            Outcome.APPLIED -> {
                versions.undefer(op.e, op.k)
                versions.record(op)
                Result.APPLIED
            }
            Outcome.SKIPPED -> Result.STALE
        }
    }
}
