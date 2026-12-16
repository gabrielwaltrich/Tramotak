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

/** `rejected`: carimbo malformado ou com mais de 24 h de adiantamento (relógio errado no aparelho de origem). */
data class ApplyResult(val applied: Int = 0, val stale: Int = 0, val deferred: Int = 0, val rejected: Int = 0)

/**
 * Entidades do protocolo que este app conhece mas ainda não aplica diretamente: ficam guardadas em `sync_deferred`,
 * sem descartar, até um applier existir (`retryDeferred`).
 */
val KNOWN_UNSUPPORTED = setOf("question_bank", "question", "exam", "attempt", "attempt_answer", "study_plan", "plan_lesson", "lesson_review", "ai_chat", "course_chat")

/**
 * Convergência (docs/SYNC.md §1 e §5): o mesmo conjunto de operações, em qualquer ordem e repetido, dá o mesmo estado.
 * Regra geral: por linha, o maior carimbo vence. Entidades imutáveis (revisões, sessões) só se somam.
 */
class SyncApplier(
    private val versions: VersionStore,
    private val appliers: Map<String, EntityApplier>,
    private val immutable: Set<String> = setOf("review", "study_session"),
    private val clock: HlcClock? = null,
    private val now: () -> Long = System::currentTimeMillis,
) {
    /** `reapply`: operações adiadas que eram a versão gravada; o mesmo carimbo vale de novo (a linha pode ter saído daqui). */
    suspend fun apply(ops: List<RemoteOp>, reapply: Boolean = false): ApplyResult {
        var applied = 0
        var stale = 0
        var deferred = 0
        var rejected = 0
        val limit = now()
        for (op in ops.sortedWith { a, b -> HlcText.compare(a.hlc, b.hlc) }) {
            if (!HlcText.isPlausible(op.hlc, limit)) {
                rejected++
                continue
            }
            clock?.observe(op.hlc)
            when (applyOne(op, reapply)) {
                Result.APPLIED -> applied++
                Result.STALE -> stale++
                Result.DEFERRED -> deferred++
            }
        }
        return ApplyResult(applied, stale, deferred, rejected)
    }

    private enum class Result { APPLIED, STALE, DEFERRED }

    private suspend fun applyOne(op: RemoteOp, reapply: Boolean): Result {
        val applier = appliers[op.e]
        if (applier == null) {
            if (op.e !in KNOWN_UNSUPPORTED) return Result.STALE // entidade de um protocolo mais novo: ignorada
            if (op.isDelete) {
                // Exclusão não precisa de applier: fica só como versão (e limpa o que dependia dela).
                versions.undefer(op.e, op.k)
                versions.record(op)
                return Result.STALE
            }
            versions.defer(op) // conhecida e ainda não suportada: guardada para quando o applier existir
            return Result.DEFERRED
        }
        val current = versions.version(op.e, op.k)
        if (op.e !in immutable && current != null && HlcText.compare(current, op.hlc) >= (if (reapply) 1 else 0)) return Result.STALE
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
            Outcome.SKIPPED -> {
                versions.undefer(op.e, op.k) // nunca será aplicável: não fica esperando
                Result.STALE
            }
        }
    }
}
