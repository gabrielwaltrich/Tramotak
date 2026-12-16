package io.github.gabrielwaltrich.tramotak.pomodoro

import android.content.Context
import android.content.Intent
import android.os.Build
import io.github.gabrielwaltrich.tramotak.data.AppDatabase
import io.github.gabrielwaltrich.tramotak.data.KvEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.study.ProgressEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.time.LocalDate

/** Controlador do Pomodoro no processo do app: persiste estado, credita tempo líquido e coordena a notificação. */
class PomodoroController(
    private val context: Context,
    private val db: AppDatabase,
    private val repo: Repository,
    private val scope: CoroutineScope,
) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val _settings = MutableStateFlow(PomodoroSettings())
    val settings: StateFlow<PomodoroSettings> = _settings.asStateFlow()

    private val _state = MutableStateFlow(PomodoroEngine.initialState(_settings.value, today()))
    val state: StateFlow<PomodoroState> = _state.asStateFlow()

    private val _remainingMs = MutableStateFlow(_state.value.remainingMs)
    val remainingMs: StateFlow<Long> = _remainingMs.asStateFlow()

    private var ticker: Job? = null

    private fun today(): String = ProgressEngine.dayKey(LocalDate.now())

    suspend fun load() {
        val savedSettings = db.sync().kv("pomodoro.settings")?.let { runCatching { json.decodeFromString<PomodoroSettings>(it).normalized() }.getOrNull() }
        if (savedSettings != null) _settings.value = savedSettings
        val savedState = db.sync().kv("pomodoro.state")?.let { runCatching { json.decodeFromString<PomodoroState>(it) }.getOrNull() }
        val base = savedState ?: PomodoroEngine.initialState(_settings.value, today())
        // Se o app foi fechado rodando, reabre pausado sem somar o tempo fechado (igual ao desktop).
        val clean = if (base.running) base.copy(running = false, endsAt = null, segmentStart = null) else base
        _state.value = clean
        _remainingMs.value = clean.remainingMs
    }

    fun start() {
        val now = System.currentTimeMillis()
        val next = PomodoroEngine.start(_state.value, now)
        _state.value = next
        _remainingMs.value = PomodoroEngine.remaining(next, now)
        persistAsync()
        ensureTicker()
        syncNotification(next)
    }

    fun pause() {
        val now = System.currentTimeMillis()
        val cur = _state.value
        val seg = cur.segmentStart
        val next = PomodoroEngine.pause(cur, now)
        _state.value = next
        _remainingMs.value = next.remainingMs
        persistAsync()
        if (seg != null && cur.phaseEnum == PomodoroPhase.FOCUS) scope.launch { creditFocus(seg, now) }
        stopServiceSafe()
    }

    fun skip() {
        val now = System.currentTimeMillis()
        val cur = _state.value
        val seg = cur.segmentStart
        val (next, _) = PomodoroEngine.advance(cur, _settings.value, now, completed = false, day = today())
        _state.value = next
        _remainingMs.value = PomodoroEngine.remaining(next, now)
        persistAsync()
        if (seg != null && cur.phaseEnum == PomodoroPhase.FOCUS) scope.launch { creditFocus(seg, now) }
        if (next.running) { ensureTicker(); syncNotification(next) } else stopServiceSafe()
    }

    fun reset() {
        val next = PomodoroEngine.reset(_state.value, _settings.value)
        _state.value = next
        _remainingMs.value = next.remainingMs
        persistAsync()
        stopServiceSafe()
    }

    fun updateSettings(newSettings: PomodoroSettings) {
        val norm = newSettings.normalized()
        val prev = _settings.value
        _settings.value = norm
        val updated = PomodoroEngine.applySettings(_state.value, prev, norm)
        _state.value = updated
        _remainingMs.value = PomodoroEngine.remaining(updated, System.currentTimeMillis())
        persistAsync()
    }

    private fun ensureTicker() {
        if (ticker?.isActive == true) return
        ticker = scope.launch {
            while (_state.value.running) {
                val now = System.currentTimeMillis()
                val rem = PomodoroEngine.remaining(_state.value, now)
                _remainingMs.value = rem
                if (rem <= 0L) {
                    val cur = _state.value
                    val seg = cur.segmentStart
                    val (next, end) = PomodoroEngine.advance(cur, _settings.value, now, completed = true, day = today())
                    _state.value = next
                    _remainingMs.value = PomodoroEngine.remaining(next, now)
                    persistAsync()
                    if (seg != null && cur.phaseEnum == PomodoroPhase.FOCUS) creditFocus(seg, now)
                    if (_settings.value.notify) PomodoroService.notifyPhaseEnd(context, end)
                    if (next.running) syncNotification(next) else stopServiceSafe()
                } else {
                    PomodoroService.updateIfRunning(context, _state.value, rem)
                }
                delay(1000)
            }
        }
    }

    private suspend fun creditFocus(startMs: Long, endMs: Long) {
        val existing = db.sessions().since(startMs / 1000 - 3600)
            .filter { it.source != "pomodoro" }
            .map { MeasuredInterval(it.startedAt, it.endedAt, it.seconds) }
        val credit = PomodoroEngine.focusCredit(startMs, endMs, existing)
        if (credit >= 5) repo.recordSession(credit, "pomodoro", startedAt = startMs / 1000)
    }

    private fun persistAsync() {
        val st = _state.value
        val cfg = _settings.value
        scope.launch {
            db.sync().putKv(KvEntity("pomodoro.state", json.encodeToString(st)))
            db.sync().putKv(KvEntity("pomodoro.settings", json.encodeToString(cfg)))
        }
    }

    private fun syncNotification(st: PomodoroState) {
        if (!_settings.value.notify) return
        runCatching {
            val intent = Intent(context, PomodoroService::class.java).apply {
                action = PomodoroService.ACTION_START
                putExtra(PomodoroService.EXTRA_PHASE, st.phaseEnum.label)
                putExtra(PomodoroService.EXTRA_REMAINING, PomodoroEngine.formatTimer(PomodoroEngine.remaining(st, System.currentTimeMillis())))
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        }
    }

    private fun stopServiceSafe() {
        runCatching { context.stopService(Intent(context, PomodoroService::class.java)) }
    }
}
