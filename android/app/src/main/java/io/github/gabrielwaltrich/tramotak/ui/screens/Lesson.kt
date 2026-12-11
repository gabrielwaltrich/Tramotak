package io.github.gabrielwaltrich.tramotak.ui.screens

import android.content.Context
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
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
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.LessonEntity
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.material3.TextButton

private val SPEEDS = listOf(0.75f, 1f, 1.25f, 1.5f, 2f)

@OptIn(UnstableApi::class)
private fun buildPlayer(context: Context, auth: io.github.gabrielwaltrich.tramotak.auth.AuthManager): ExoPlayer {
    // `DefaultDataSource` toca content:// (pastas do aparelho), file:// e http(s). Só as URLs do Drive recebem o token,
    // pedido a cada requisição (renova sozinho): vídeos longos passam de 1 hora.
    val base = androidx.media3.datasource.DefaultDataSource.Factory(context, DefaultHttpDataSource.Factory())
    val source = androidx.media3.datasource.ResolvingDataSource.Factory(base) { spec ->
        if (spec.uri.host == "www.googleapis.com") {
            val token = kotlinx.coroutines.runBlocking { auth.freshToken() }
            spec.withRequestHeaders(spec.httpRequestHeaders + ("Authorization" to "Bearer $token"))
        } else spec
    }
    return ExoPlayer.Builder(context).setMediaSourceFactory(DefaultMediaSourceFactory(source)).build()
}

/** Arquivo local (pasta do aparelho) já é uma URI; o do Drive vira a URL de download. */
private fun mediaUri(fileId: String): android.net.Uri =
    if (fileId.startsWith(io.github.gabrielwaltrich.tramotak.drive.CONTENT_PREFIX)) android.net.Uri.parse(fileId)
    else android.net.Uri.parse("https://www.googleapis.com/drive/v3/files/$fileId?alt=media")

@Composable
fun LessonScreen(app: TramotakApp, d: Detail.Lesson, nav: Nav) {
    val repo = app.repo
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    var lesson by remember { mutableStateOf<LessonEntity?>(null) }
    var next by remember { mutableStateOf<LessonEntity?>(null) }
    var draft by remember { mutableStateOf("") }
    var speed by remember { mutableStateOf(1f) }
    val notes by repo.notes(d.course, d.rel).collectAsState(emptyList())
    val progress by repo.progressOf(d.course).collectAsState(emptyList())
    val mine = progress.firstOrNull { it.lessonRel == d.rel }
    val signedIn by app.auth.status.collectAsState()
    var posSec by remember { mutableStateOf(0.0) }
    var countdown by remember { mutableStateOf<Int?>(null) }
    var subsLoaded by remember { mutableStateOf(false) }
    var subtitles by remember { mutableStateOf(listOf<io.github.gabrielwaltrich.tramotak.data.AssetEntity>()) }

    LaunchedEffect(d.course, d.rel) {
        val all = repo.lessons(d.course)
        lesson = all.firstOrNull { it.relPath == d.rel }
        next = all.getOrNull(all.indexOfFirst { it.relPath == d.rel } + 1)
        subtitles = repo.assets(d.course, d.rel).filter { it.kind == "subtitle" }
        subsLoaded = true
    }

    // Só há player quando a aula tem arquivo no Drive e o login existe.
    val isLocalFile = lesson?.fileId?.startsWith(io.github.gabrielwaltrich.tramotak.drive.CONTENT_PREFIX) == true
    val streamable = subsLoaded && lesson?.kind == "video" && lesson?.fileId?.isNotEmpty() == true &&
        (isLocalFile || signedIn == io.github.gabrielwaltrich.tramotak.auth.AuthStatus.SignedIn)
    val player = remember(lesson?.fileId, streamable) { if (streamable) buildPlayer(context, app.auth) else null }

    DisposableEffect(player) {
        val p = player
        if (p != null) {
            val l = lesson!!
            val subs = subtitles.mapIndexed { i, a ->
                val mime = if (a.relPath.endsWith(".vtt", true)) MimeTypes.TEXT_VTT else MimeTypes.APPLICATION_SUBRIP
                MediaItem.SubtitleConfiguration.Builder(mediaUri(a.fileId))
                    .setMimeType(mime).setLanguage(a.lang).setLabel(a.lang ?: "Legenda ${i + 1}").build()
            }
            p.setMediaItem(MediaItem.Builder().setUri(mediaUri(l.fileId)).setSubtitleConfigurations(subs).build())
            p.prepare()
            val start = (d.startAt ?: mine?.positionSec ?: 0.0)
            if (start > 1) p.seekTo((start * 1000).toLong())
            p.playWhenReady = true
        }
        onDispose {
            if (p != null) {
                val pos = p.currentPosition / 1000.0
                val dur = p.duration.takeIf { it > 0 }?.let { it / 1000.0 }
                // Salvar ao sair (também sincroniza); fora do escopo da tela, que já saiu.
                app.appScope.launch { repo.saveProgress(d.course, d.rel, pos, dur) }
                p.release()
            }
        }
    }
    LaunchedEffect(player) {
        val p = player ?: return@LaunchedEffect
        while (true) {
            delay(5000)
            if (p.isPlaying) repo.saveProgress(d.course, d.rel, p.currentPosition / 1000.0, p.duration.takeIf { it > 0 }?.let { it / 1000.0 })
        }
    }
    LaunchedEffect(player) {
        val p = player ?: return@LaunchedEffect
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_ENDED) {
                    scope.launch { repo.setCompleted(d.course, d.rel, true) }
                    if (next != null) countdown = 5
                }
            }
        })
        while (true) { posSec = p.currentPosition / 1000.0; delay(500) }
    }
    // Próxima aula automática, com 5 s para cancelar.
    LaunchedEffect(countdown) {
        val c = countdown ?: return@LaunchedEffect
        if (c <= 0) { next?.let { n -> countdown = null; nav.back(); nav.open(Detail.Lesson(d.course, n.relPath)) } }
        else { delay(1000); countdown = c - 1 }
    }

    Scaffold(topBar = { BackBar(lesson?.title ?: lessonTitleOf(d.rel), nav) }) { inner ->
        LazyColumn(Modifier.padding(inner), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 24.dp)) {
            item {
                Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Color.Black), contentAlignment = Alignment.Center) {
                    if (player != null) {
                        AndroidView(factory = { PlayerView(it).apply { this.player = player } }, modifier = Modifier.fillMaxSize())
                    } else {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            val doc = lesson?.kind == "document" || lesson?.kind == "text"
                            Text(
                                when {
                                    lesson?.fileId.isNullOrEmpty() -> "Aula de exemplo: sem vídeo"
                                    doc -> "Documento (PDF ou texto)"
                                    else -> "Entre com o Google em Ajustes para assistir"
                                },
                                color = Color.White, modifier = Modifier.padding(16.dp),
                            )
                            if (doc && lesson?.fileId?.isNotEmpty() == true) Button(onClick = {
                                val id = lesson!!.fileId
                                val intent = if (isLocalFile) android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(id)).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                else android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://drive.google.com/file/d/$id/view"))
                                runCatching { context.startActivity(intent) }
                            }) { Text(if (isLocalFile) "Abrir com outro app" else "Abrir no Drive") }
                        }
                    }
                }
            }
            if (player != null) item {
                Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    SPEEDS.forEach { s ->
                        FilterChip(selected = speed == s, onClick = { speed = s; player?.playbackParameters = PlaybackParameters(s) }, label = { Text(if (s == 1f) "1×" else "$s×".replace(".0", "")) })
                    }
                }
            }
            item {
                Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val done = mine?.completedAt != null
                    if (done) OutlinedButton(onClick = { scope.launch { repo.setCompleted(d.course, d.rel, false) } }) { Icon(Icons.Filled.Check, null); Text(" Concluída") }
                    else Button(onClick = { scope.launch { repo.setCompleted(d.course, d.rel, true) } }) { Text("Marcar como concluída") }
                    IconButton(onClick = { scope.launch { repo.setFavorite(d.course, d.rel, mine?.favorite != true) } }) {
                        Icon(if (mine?.favorite == true) Icons.Filled.Star else Icons.Filled.StarBorder, contentDescription = "Favorita")
                    }
                    next?.let { n -> AssistChip(onClick = { nav.back(); nav.open(Detail.Lesson(d.course, n.relPath)) }, label = { Text("Próxima") }) }
                }
            }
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
                Row(Modifier.fillMaxWidth().padding(16.dp, 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                    if (n.timestampSec != null) Text(
                        fmtTime(n.timestampSec), color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.clickable { player?.seekTo((n.timestampSec * 1000).toLong()) },
                    )
                    Text(n.body, Modifier.weight(1f))
                    IconButton(onClick = { scope.launch { repo.deleteNote(n.syncId) } }) { Icon(Icons.Filled.Delete, contentDescription = "Apagar anotação") }
                }
            }
        }
    }
}
