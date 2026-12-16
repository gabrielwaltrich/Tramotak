package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.Image
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.data.MindMapEntity
import io.github.gabrielwaltrich.tramotak.data.Repository
import io.github.gabrielwaltrich.tramotak.mindmap.MindMapData
import io.github.gabrielwaltrich.tramotak.mindmap.MindMapEngine
import io.github.gabrielwaltrich.tramotak.ui.Detail
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun MindMapsScreen(app: TramotakApp, nav: Nav) {
    val dao = app.db.mindMaps()
    val scope = rememberCoroutineScope()
    val maps by dao.mindMaps().collectAsState(emptyList())
    var adding by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }

    Scaffold(
        topBar = { BackBar("Mapas Mentais", nav) },
        floatingActionButton = { FloatingActionButton(onClick = { adding = true }) { Icon(Icons.Filled.Add, contentDescription = "Novo mapa mental") } },
    ) { inner ->
        Column(Modifier.padding(inner)) {
            if (maps.isEmpty()) Empty("Nenhum mapa mental ainda. Toque em + para criar um.")
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(maps, key = { it.id }) { m ->
                    Card(Modifier.fillMaxWidth().clickable { nav.open(Detail.MindMap(m.id)) }) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(m.title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                            IconButton(onClick = { scope.launch { dao.delete(m.id) } }) { Icon(Icons.Filled.Delete, contentDescription = "Excluir mapa") }
                        }
                    }
                }
            }
        }
    }
    if (adding) AlertDialog(
        onDismissRequest = { adding = false },
        title = { Text("Novo mapa mental") },
        text = { OutlinedTextField(title, { title = it }, singleLine = true, label = { Text("Tópico central") }) },
        confirmButton = {
            TextButton(enabled = title.isNotBlank(), onClick = {
                val t = System.currentTimeMillis() / 1000
                scope.launch {
                    val id = Repository.newId()
                    val data = MindMapEngine.createMap(title.trim())
                    dao.put(MindMapEntity(id, title.trim(), MindMapEngine.encode(data), t, t))
                    nav.open(Detail.MindMap(id))
                }
                title = ""; adding = false
            }) { Text("Criar") }
        },
        dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancelar") } },
    )
}

@Composable
fun MindMapEditorScreen(app: TramotakApp, mapId: String, nav: Nav) {
    val dao = app.db.mindMaps()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var entity by remember { mutableStateOf<MindMapEntity?>(null) }
    var map by remember { mutableStateOf<MindMapData?>(null) }
    val undoStack = remember { mutableStateListOf<MindMapData>() }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var editingText by remember { mutableStateOf(false) }
    var panX by remember { mutableFloatStateOf(120f) }
    var panY by remember { mutableFloatStateOf(300f) }
    var scale by remember { mutableFloatStateOf(1f) }
    var notice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(mapId) {
        val e = dao.mindMap(mapId)
        entity = e
        if (e != null) {
            val parsed = runCatching { MindMapEngine.parse(e.dataJson) }.getOrElse { MindMapEngine.createMap(e.title) }
            map = MindMapEngine.applyLayout(parsed)
            selectedId = parsed.rootId
        }
    }

    fun update(next: MindMapData) {
        map?.let { undoStack.add(it); if (undoStack.size > 30) undoStack.removeAt(0) }
        map = next
        val cur = entity ?: return
        val updated = cur.copy(dataJson = MindMapEngine.encode(next), updatedAt = System.currentTimeMillis() / 1000)
        entity = updated
        scope.launch { dao.put(updated) }
    }

    val exportJson = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val m = map ?: return@rememberLauncherForActivityResult
        if (uri != null) scope.launch {
            withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)?.use { it.write(MindMapEngine.encode(m).toByteArray()) } }
            notice = "Mapa exportado em JSON."
        }
    }
    val exportPng = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
        val m = map ?: return@rememberLauncherForActivityResult
        if (uri != null) scope.launch {
            val png = withContext(Dispatchers.IO) { MindMapEngine.renderPng(m) }
            withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)?.use { it.write(png) } }
            notice = "Mapa exportado em PNG."
        }
    }

    val curMap = map
    val selected = curMap?.let { m -> selectedId?.let { MindMapEngine.getNode(m, it) } }

    Scaffold(
        topBar = {
            BackBar(entity?.title ?: "Mapa Mental", nav) {
                if (undoStack.isNotEmpty()) IconButton(onClick = {
                    val prev = undoStack.removeAt(undoStack.lastIndex)
                    map = prev
                    entity?.let { e -> scope.launch { dao.put(e.copy(dataJson = MindMapEngine.encode(prev), updatedAt = System.currentTimeMillis() / 1000)) } }
                }) { Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = "Desfazer") }
                IconButton(onClick = { exportPng.launch("mapa.png") }) { Icon(Icons.Filled.Image, contentDescription = "Exportar PNG") }
                IconButton(onClick = { exportJson.launch("mapa.json") }) { Icon(Icons.Filled.FileDownload, contentDescription = "Exportar JSON") }
            }
        },
    ) { inner ->
        Column(Modifier.padding(inner).fillMaxSize()) {
            if (curMap != null) {
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    listOf("tree" to "Árvore", "org" to "Organograma", "radial" to "Radial").forEach { (id, lbl) ->
                        FilterChip(selected = curMap.layout == id, onClick = { update(MindMapEngine.applyLayout(curMap, id)) }, label = { Text(lbl) })
                    }
                }
                if (selected != null) {
                    Row(
                        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 2.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        OutlinedButton(onClick = {
                            val (next, nid) = MindMapEngine.addChild(curMap, selected.id)
                            update(next); selectedId = nid
                        }) { Text("+ Filho") }
                        if (selected.parentId != null) OutlinedButton(onClick = {
                            val (next, nid) = MindMapEngine.addSibling(curMap, selected.id)
                            update(next); selectedId = nid
                        }) { Text("+ Irmão") }
                        OutlinedButton(onClick = { editingText = true }) { Text("Editar") }
                        OutlinedButton(onClick = {
                            val idx = (MindMapEngine.NODE_COLORS.indexOf(selected.color) + 1) % MindMapEngine.NODE_COLORS.size
                            update(MindMapEngine.setColor(curMap, selected.id, MindMapEngine.NODE_COLORS[idx]))
                        }) { Text("Cor") }
                        if (MindMapEngine.childrenOf(curMap, selected.id).isNotEmpty()) {
                            OutlinedButton(onClick = { update(MindMapEngine.toggleCollapsed(curMap, selected.id)) }) { Text(if (selected.collapsed) "Expandir" else "Recolher") }
                        }
                        if (selected.id != curMap.rootId) {
                            OutlinedButton(onClick = {
                                val parent = selected.parentId
                                update(MindMapEngine.removeNode(curMap, selected.id))
                                selectedId = parent
                            }) { Text("Excluir") }
                        }
                    }
                }
                notice?.let { Text(it, Modifier.padding(12.dp, 4.dp), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelSmall) }
                val visible = remember(curMap) { MindMapEngine.visibleNodes(curMap) }
                val byId = remember(visible) { visible.associateBy { it.id } }
                val edgeColor = MaterialTheme.colorScheme.primary
                val bgColor = MaterialTheme.colorScheme.background
                val textPaint = remember {
                    android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                        color = android.graphics.Color.WHITE
                        textSize = 30f
                        textAlign = android.graphics.Paint.Align.CENTER
                    }
                }
                Box(Modifier.fillMaxSize().background(bgColor)) {
                    Canvas(
                        Modifier.fillMaxSize()
                            .pointerInput(curMap) {
                                detectTransformGestures { _, pan, zoom, _ ->
                                    panX += pan.x; panY += pan.y; scale = (scale * zoom).coerceIn(0.4f, 2.5f)
                                }
                            }
                            .pointerInput(curMap, panX, panY, scale) {
                                detectTapGestures { pos ->
                                    val wx = (pos.x - panX) / scale
                                    val wy = (pos.y - panY) / scale
                                    val hit = visible.firstOrNull { n ->
                                        wx >= n.x && wx <= n.x + MindMapEngine.nodeWidth(n) &&
                                            wy >= n.y && wy <= n.y + MindMapEngine.nodeHeight(n)
                                    }
                                    if (hit != null) selectedId = hit.id
                                }
                            },
                    ) {
                        for (n in visible) {
                            val p = n.parentId?.let { byId[it] } ?: continue
                            val sx = (p.x + MindMapEngine.nodeWidth(p) / 2f) * scale + panX
                            val sy = (p.y + MindMapEngine.nodeHeight(p) / 2f) * scale + panY
                            val ex = (n.x + MindMapEngine.nodeWidth(n) / 2f) * scale + panX
                            val ey = (n.y + MindMapEngine.nodeHeight(n) / 2f) * scale + panY
                            val path = Path().apply { moveTo(sx, sy); cubicTo((sx + ex) / 2f, sy, (sx + ex) / 2f, ey, ex, ey) }
                            drawPath(path, color = edgeColor.copy(alpha = 0.7f), style = Stroke(width = 3f * scale))
                        }
                        for (n in visible) {
                            val x = n.x * scale + panX
                            val y = n.y * scale + panY
                            val w = MindMapEngine.nodeWidth(n) * scale
                            val h = MindMapEngine.nodeHeight(n) * scale
                            val fill = Color(runCatching { android.graphics.Color.parseColor(n.color ?: "#2A2A2A") }.getOrDefault(android.graphics.Color.DKGRAY))
                            drawRoundRect(fill, Offset(x, y), Size(w, h), CornerRadius(14f * scale))
                            if (n.id == selectedId) {
                                drawRoundRect(Color.White, Offset(x, y), Size(w, h), CornerRadius(14f * scale), style = Stroke(width = 4f))
                            }
                            textPaint.textSize = 15f * scale * density
                            drawContext.canvas.nativeCanvas.drawText(n.text.take(22), x + w / 2f, y + h / 2f + 5f * scale * density, textPaint)
                        }
                    }
                }
            }
        }
    }
    if (editingText && curMap != null && selected != null) {
        var txt by remember(selected.id) { mutableStateOf(selected.text) }
        AlertDialog(
            onDismissRequest = { editingText = false },
            title = { Text("Editar tópico") },
            text = { OutlinedTextField(txt, { txt = it }, minLines = 2) },
            confirmButton = { TextButton(enabled = txt.isNotBlank(), onClick = { update(MindMapEngine.setText(curMap, selected.id, txt.trim())); editingText = false }) { Text("Salvar") } },
            dismissButton = { TextButton(onClick = { editingText = false }) { Text("Cancelar") } },
        )
    }
}
