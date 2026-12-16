package io.github.gabrielwaltrich.tramotak.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.filled.Style
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.auth.AuthManager
import io.github.gabrielwaltrich.tramotak.auth.AuthStatus
import io.github.gabrielwaltrich.tramotak.data.AssetEntity
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.data.NoteEntity
import io.github.gabrielwaltrich.tramotak.drive.CONTENT_PREFIX
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import java.io.File

private val SPEEDS = listOf(0.75f, 1f, 1.25f, 1.5f, 2f)
private val UNSUPPORTED_VIDEO_EXTS = setOf("avi", "wmv", "flv", "mpg", "mpeg", "rmvb")

@OptIn(UnstableApi::class)
private fun buildPlayer(context: Context, auth: AuthManager): ExoPlayer {
    val base = DefaultDataSource.Factory(context, DefaultHttpDataSource.Factory())
    val source = ResolvingDataSource.Factory(base) { spec ->
        if (spec.uri.host == "www.googleapis.com") {
            val token = runBlocking { auth.freshToken() }
            spec.withRequestHeaders(spec.httpRequestHeaders + ("Authorization" to "Bearer $token"))
        } else spec
    }
    return ExoPlayer.Builder(context).setMediaSourceFactory(DefaultMediaSourceFactory(source)).build()
}

private fun mediaUri(fileId: String, offlinePath: String? = null): Uri = when {
    offlinePath != null && File(offlinePath).exists() -> Uri.fromFile(File(offlinePath))
    fileId.startsWith(CONTENT_PREFIX) -> Uri.parse(fileId)
    else -> Uri.parse("https://www.googleapis.com/drive/v3/files/$fileId?alt=media")
}

@Composable
fun LessonScreen(app: TramotakApp, d: Detail.Lesson, nav: Nav) {
    val repo = app.repo
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var lesson by remember { mutableStateOf<LessonEntity?>(null) }
    var next by remember { mutableStateOf<LessonEntity?>(null) }
    var initialPos by remember { mutableStateOf<Double?>(d.startAt) }
    var offlinePath by remember { mutableStateOf<String?>(null) }
    var draft by remember { mutableStateOf("") }
    var speed by remember { mutableStateOf(1f) }
    var fullscreen by remember { mutableStateOf(false) }
    var seekHint by remember { mutableStateOf<String?>(null) }
    var playbackError by remember { mutableStateOf<String?>(null) }
    var editingNote by remember { mutableStateOf<NoteEntity?>(null) }
    var cardFromNote by remember { mutableStateOf<NoteEntity?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    val notes by repo.notes(d.course, d.rel).collectAsState(emptyList())
    val decks by repo.decks.collectAsState(emptyList())
    val progress by repo.progressOf(d.course).collectAsState(emptyList())
    val mine = progress.firstOrNull { it.lessonRel == d.rel }
    val signedIn by app.auth.status.collectAsState()
    var posSec by remember { mutableStateOf(0.0) }
    var countdown by remember { mutableStateOf<Int?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var subtitles by remember { mutableStateOf(listOf<AssetEntity>()) }
    var pdfAttachments by remember { mutableStateOf(listOf<AssetEntity>()) }
    var downloadingOffline by remember { mutableStateOf(false) }
    val enterPip = io.github.gabrielwaltrich.tramotak.ui.LocalEnterPip.current

    LaunchedEffect(d.course, d.rel) {
        loaded = false
        val all = repo.lessons(d.course)
        lesson = all.firstOrNull { it.relPath == d.rel }
        next = all.getOrNull(all.indexOfFirst { it.relPath == d.rel } + 1)
        val allAssets = repo.assets(d.course, d.rel)
        subtitles = allAssets.filter { it.kind == "subtitle" }
        pdfAttachments = allAssets.filter { it.kind != "subtitle" && it.relPath.endsWith(".pdf", true) }
        initialPos = d.startAt ?: repo.progress(d.course, d.rel)?.positionSec
        offlinePath = app.db.aiLocal().offlineFile(d.course, d.rel)?.localPath
        loaded = true
    }

    val isLocalFile = lesson?.fileId?.startsWith(CONTENT_PREFIX) == true
    val hasOffline = offlinePath != null && File(offlinePath!!).exists()
    val ext = d.rel.substringAfterLast('.', "").lowercase()
    val unsupportedFormat = lesson?.kind == "video" && ext in UNSUPPORTED_VIDEO_EXTS
    val streamable = loaded && lesson?.kind == "video" && !unsupportedFormat &&
        (hasOffline || (lesson?.fileId?.isNotEmpty() == true && (isLocalFile || signedIn == AuthStatus.SignedIn)))
    val player = remember(lesson?.fileId, streamable, offlinePath) { if (streamable) buildPlayer(context, app.auth) else null }

    DisposableEffect(player) {
        val p = player
        if (p != null) {
            val l = lesson!!
            val subs = subtitles.mapIndexed { i, a ->
                val mime = if (a.relPath.endsWith(".vtt", true)) MimeTypes.TEXT_VTT else MimeTypes.APPLICATION_SUBRIP
                MediaItem.SubtitleConfiguration.Builder(mediaUri(a.fileId))
                    .setMimeType(mime).setLanguage(a.lang).setLabel(a.lang ?: "Legenda ${i + 1}").build()
            }
            p.setMediaItem(MediaItem.Builder().setUri(mediaUri(l.fileId, offlinePath)).setSubtitleConfigurations(subs).build())
            p.prepare()
            val start = initialPos ?: 0.0
            if (start > 1) p.seekTo((start * 1000).toLong())
            p.playWhenReady = true
        }
        onDispose {
            if (p != null) {
                val pos = p.currentPosition / 1000.0
                val dur = p.duration.takeIf { it > 0 }?.let { it / 1000.0 }
                app.appScope.launch { repo.saveProgress(d.course, d.rel, pos, dur) }
                p.release()
            }
        }
    }
    LaunchedEffect(player) {
        val p = player ?: return@LaunchedEffect
        var watchedTicks = 0
        while (true) {
            delay(5000)
            if (p.isPlaying) {
                val pos = p.currentPosition / 1000.0
                val dur = p.duration.takeIf { it > 0 }?.let { it / 1000.0 }
                repo.saveProgress(d.course, d.rel, pos, dur)
                watchedTicks += 5
                if (watchedTicks >= 15) {
                    repo.recordSession(watchedTicks, "video", d.course, d.rel)
                    watchedTicks = 0
                }
            }
        }
    }
    LaunchedEffect(player) {
        val p = player ?: return@LaunchedEffect
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_ENDED) {
                    scope.launch { repo.setCompleted(d.course, d.rel, true); app.planner.syncCompletedPlanTasks(d.course) }
                    if (next != null) countdown = 5
                }
            }
            override fun onPlayerError(error: PlaybackException) {
                playbackError = "Não foi possível reproduzir este vídeo (${error.errorCodeName}). Se for AVI/WMV/HEVC, converta no computador."
            }
        })
        while (true) { posSec = p.currentPosition / 1000.0; delay(500) }
    }
    LaunchedEffect(seekHint) {
        if (seekHint != null) { delay(700); seekHint = null }
    }
    LaunchedEffect(countdown) {
        val c = countdown ?: return@LaunchedEffect
        if (c <= 0) { next?.let { n -> countdown = null; nav.back(); nav.open(Detail.Lesson(d.course, n.relPath)) } }
        else { delay(1000); countdown = c - 1 }
    }

    if (fullscreen && player != null) {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            PlayerBox(
                player = player,
                seekHint = seekHint,
                fullscreen = true,
                onToggleFullscreen = { fullscreen = false },
                onDoubleTapSeek = { deltaSec ->
                    val target = (player.currentPosition + deltaSec * 1000L).coerceAtLeast(0L)
                    player.seekTo(target)
                    seekHint = if (deltaSec > 0) "+${deltaSec}s" else "${deltaSec}s"
                },
                modifier = Modifier.fillMaxSize(),
            )
        }
        return
    }

    Scaffold(topBar = { BackBar(lesson?.title ?: lessonTitleOf(d.rel), nav) }) { inner ->
        LazyColumn(
            Modifier.padding(inner).imePadding(),
            contentPadding = PaddingValues(bottom = 24.dp),
        ) {
            item {
                Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Color.Black), contentAlignment = Alignment.Center) {
                    if (player != null) {
                        PlayerBox(
                            player = player,
                            seekHint = seekHint,
                            fullscreen = false,
                            onToggleFullscreen = { fullscreen = true },
                            onDoubleTapSeek = { deltaSec ->
                                val target = (player.currentPosition + deltaSec * 1000L).coerceAtLeast(0L)
                                player.seekTo(target)
                                seekHint = if (deltaSec > 0) "+${deltaSec}s" else "${deltaSec}s"
                            },
                            modifier = Modifier.fillMaxSize(),
                        )
                    } else {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            val doc = lesson?.kind == "document" || lesson?.kind == "text"
                            Text(
                                when {
                                    unsupportedFormat -> "Formato .${ext.uppercase()} não suportado no celular. Converta para MP4 no computador."
                                    lesson?.fileId.isNullOrEmpty() -> "Aula de exemplo: sem vídeo"
                                    doc -> "Documento (PDF ou texto)"
                                    else -> "Entre com o Google em Ajustes para assistir"
                                },
                                color = Color.White, modifier = Modifier.padding(16.dp),
                            )
                            if (doc && lesson?.fileId?.isNotEmpty() == true) {
                                val isPdf = d.rel.endsWith(".pdf", true)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (isPdf) Button(onClick = {
                                        nav.open(Detail.Pdf(d.course, d.rel, lesson!!.fileId, lesson!!.title))
                                    }) { Text("Abrir no leitor do app") }
                                    OutlinedButton(onClick = {
                                        val id = lesson!!.fileId
                                        val intent = if (isLocalFile) Intent(Intent.ACTION_VIEW, Uri.parse(id)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                        else Intent(Intent.ACTION_VIEW, Uri.parse("https://drive.google.com/file/d/$id/view"))
                                        runCatching { context.startActivity(intent) }
                                    }) { Text(if (isLocalFile) "Outro app" else "Abrir no Drive") }
                                }
                            }
                        }
                    }
                }
            }
            playbackError?.let { err ->
                item { Text(err, Modifier.padding(16.dp, 8.dp), color = MaterialTheme.colorScheme.error) }
            }
            if (player != null) item {
                Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    SPEEDS.forEach { s ->
                        FilterChip(
                            selected = speed == s,
                            onClick = { speed = s; player.playbackParameters = PlaybackParameters(s) },
                            label = { Text(if (s == 1f) "1×" else "$s×".replace(".0", "")) },
                        )
                    }
                }
            }
            item {
                Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val done = mine?.completedAt != null
                    if (done) OutlinedButton(onClick = { scope.launch { repo.setCompleted(d.course, d.rel, false) } }) { Icon(Icons.Filled.Check, null); Text(" Concluída") }
                    else Button(onClick = { scope.launch { repo.setCompleted(d.course, d.rel, true); app.planner.syncCompletedPlanTasks(d.course) } }) { Text("Marcar como concluída") }
                    IconButton(onClick = { scope.launch { repo.setFavorite(d.course, d.rel, mine?.favorite != true) } }) {
                        Icon(if (mine?.favorite == true) Icons.Filled.Star else Icons.Filled.StarBorder, contentDescription = "Favorita")
                    }
                    if (player != null) IconButton(onClick = enterPip) {
                        Icon(Icons.Filled.PictureInPictureAlt, contentDescription = "Picture-in-picture")
                    }
                    val curLesson = lesson
                    if (curLesson != null && d.course.startsWith(io.github.gabrielwaltrich.tramotak.data.DRIVE_ROOT_PREFIX) && curLesson.fileId.isNotEmpty()) {
                        IconButton(
                            enabled = !downloadingOffline,
                            onClick = {
                                scope.launch {
                                    if (hasOffline) {
                                        app.offline.removeLesson(d.course, d.rel)
                                        offlinePath = null
                                        notice = "Cópia offline removida."
                                    } else {
                                        downloadingOffline = true; notice = "Baixando aula para uso offline…"
                                        try {
                                            val wifiOnly = app.db.sync().kv("offline.wifiOnly") != "0"
                                            val saved = app.offline.downloadLesson(curLesson, wifiOnly)
                                            offlinePath = saved.localPath
                                            notice = "Aula baixada para assistir offline."
                                        } catch (e: Exception) { notice = e.message }
                                        downloadingOffline = false
                                    }
                                }
                            },
                        ) {
                            Icon(if (hasOffline) Icons.Filled.CloudDone else Icons.Filled.CloudDownload, contentDescription = if (hasOffline) "Salva offline" else "Baixar offline")
                        }
                    }
                    next?.let { n -> AssistChip(onClick = { nav.back(); nav.open(Detail.Lesson(d.course, n.relPath)) }, label = { Text("Próxima") }) }
                }
            }
            if (pdfAttachments.isNotEmpty()) item {
                Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    pdfAttachments.forEach { a ->
                        AssistChip(
                            onClick = { nav.open(Detail.Pdf(d.course, d.rel, a.fileId, lessonTitleOf(a.relPath), assetRel = a.relPath)) },
                            label = { Text("PDF: ${lessonTitleOf(a.relPath).take(22)}") },
                        )
                    }
                }
            }
            notice?.let { msg -> item { Text(msg, Modifier.padding(16.dp, 6.dp), color = MaterialTheme.colorScheme.primary) } }
            item {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    countdown?.let { c ->
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Próxima aula em ${c}s", color = MaterialTheme.colorScheme.primary)
                            TextButton(onClick = { countdown = null }) { Text("Cancelar") }
                        }
                    }
                    Text(if (player != null) "Anotar em ${fmtTime(posSec)}" else "Anotar nesta aula", style = MaterialTheme.typography.titleSmall)
                    OutlinedTextField(draft, { draft = it }, Modifier.fillMaxWidth(), placeholder = { Text("Escreva uma anotação") }, minLines = 2)
                    Button(onClick = {
                        val text = draft.trim()
                        if (text.isNotEmpty()) scope.launch { repo.addNote(d.course, d.rel, if (player != null) posSec else null, text); draft = "" }
                    }, enabled = draft.isNotBlank()) { Text("Salvar anotação") }
                }
            }
            item { Text("Anotações (${notes.size})", Modifier.padding(16.dp, 8.dp), style = MaterialTheme.typography.titleSmall) }
            items(notes, key = { it.syncId }) { n ->
                Row(Modifier.fillMaxWidth().padding(16.dp, 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                    if (n.timestampSec != null) Text(
                        fmtTime(n.timestampSec), color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.clickable { player?.seekTo((n.timestampSec * 1000).toLong()) }.padding(top = 2.dp),
                    )
                    Text(n.body, Modifier.weight(1f))
                    IconButton(onClick = { cardFromNote = n }) { Icon(Icons.Filled.Style, contentDescription = "Virar flashcard") }
                    IconButton(onClick = { editingNote = n }) { Icon(Icons.Filled.Edit, contentDescription = "Editar anotação") }
                    IconButton(onClick = { scope.launch { repo.deleteNote(n.syncId) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar anotação") }
                }
            }
        }
    }
    editingNote?.let { n ->
        var text by remember(n.syncId) { mutableStateOf(n.body) }
        AlertDialog(
            onDismissRequest = { editingNote = null },
            title = { Text("Editar anotação") },
            text = { OutlinedTextField(text, { text = it }, minLines = 3) },
            confirmButton = { TextButton(enabled = text.isNotBlank(), onClick = { scope.launch { repo.editNote(n.syncId, text) }; editingNote = null }) { Text("Salvar") } },
            dismissButton = { TextButton(onClick = { editingNote = null }) { Text("Cancelar") } },
        )
    }
    cardFromNote?.let { n ->
        CreateCardFromNoteDialog(
            note = n,
            decks = decks,
            onDismiss = { cardFromNote = null },
            onCreate = { deckId, newDeckName, front, back ->
                scope.launch {
                    val target = deckId ?: repo.addDeck(newDeckName.ifBlank { lesson?.title ?: "Flashcards" }, courseId = d.course).id
                    repo.addCard(target, front, back, d.course, d.rel, n.timestampSec)
                    notice = "Flashcard criado."
                }
                cardFromNote = null
            },
        )
    }
}

@Composable
private fun PlayerBox(
    player: ExoPlayer,
    seekHint: String?,
    fullscreen: Boolean,
    onToggleFullscreen: () -> Unit,
    onDoubleTapSeek: (Int) -> Unit,
    modifier: Modifier,
) {
    Box(modifier) {
        AndroidView(factory = { PlayerView(it).apply { this.player = player } }, update = { it.player = player }, modifier = Modifier.fillMaxSize())
        // Zonas laterais para toque duplo pular ±10 s sem bloquear os controles inferiores.
        Row(Modifier.fillMaxSize().padding(bottom = 56.dp)) {
            Box(Modifier.weight(1f).fillMaxSize().pointerInput(Unit) { detectTapGestures(onDoubleTap = { onDoubleTapSeek(-10) }) })
            Box(Modifier.weight(1f).fillMaxSize())
            Box(Modifier.weight(1f).fillMaxSize().pointerInput(Unit) { detectTapGestures(onDoubleTap = { onDoubleTapSeek(10) }) })
        }
        IconButton(onClick = onToggleFullscreen, modifier = Modifier.align(Alignment.TopEnd).padding(4.dp)) {
            Icon(if (fullscreen) Icons.Filled.FullscreenExit else Icons.Filled.Fullscreen, contentDescription = if (fullscreen) "Sair da tela cheia" else "Tela cheia", tint = Color.White)
        }
        seekHint?.let {
            Text(it, color = Color.White, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.align(Alignment.Center).background(Color.Black.copy(alpha = 0.6f)).padding(16.dp, 8.dp))
        }
    }
}
