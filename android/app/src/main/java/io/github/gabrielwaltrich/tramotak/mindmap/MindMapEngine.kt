package io.github.gabrielwaltrich.tramotak.mindmap

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream
import java.util.UUID
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Mapa mental como árvore com 3 layouts automáticos (`tree`, `org`, `radial`) e exportação PNG/JSON.
 * Porta fiel de `src/shared/mindmap.ts`.
 */
@Serializable
data class MindNode(
    val id: String,
    val parentId: String? = null,
    val text: String,
    val x: Float = 0f,
    val y: Float = 0f,
    val color: String? = null,
    val collapsed: Boolean = false,
)

@Serializable
data class MindMapData(
    val version: Int = 1,
    val rootId: String,
    /** "tree", "org" ou "radial". */
    val layout: String = "tree",
    val nodes: List<MindNode>,
)

object MindMapEngine {
    val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    const val NODE_HEIGHT = 44f
    private const val CHAR_W = 8.2f
    private const val PAD = 32f
    private const val MIN_W = 90f
    private const val MAX_W = 240f
    private const val H_GAP = 56f
    private const val V_GAP = 16f
    private const val RADIAL_STEP = 200f

    val NODE_COLORS = listOf("#3B6FE0", "#8A4FD6", "#2E9E6B", "#E0703B", "#D6558A", "#1E9BB0", "#B08A1E")

    fun newNodeId(): String = "n" + UUID.randomUUID().toString().replace("-", "").take(10)

    fun nodeWidth(n: MindNode): Float {
        val longest = n.text.lines().maxOfOrNull { it.length }?.coerceAtLeast(1) ?: 1
        return min(MAX_W, max(MIN_W, longest * CHAR_W + PAD))
    }

    fun nodeHeight(n: MindNode): Float {
        val perLine = max(1, ((nodeWidth(n) - PAD) / CHAR_W).toInt())
        val lines = n.text.lines().sumOf { max(1, ceil(it.length.toDouble() / perLine).toInt()) }
        return NODE_HEIGHT + (lines - 1) * 18f
    }

    fun createMap(rootText: String = "Ideia central", id: String = newNodeId()): MindMapData =
        MindMapData(1, id, "tree", listOf(MindNode(id, null, rootText, 0f, 0f, NODE_COLORS[0])))

    fun childrenOf(map: MindMapData, id: String): List<MindNode> = map.nodes.filter { it.parentId == id }
    fun getNode(map: MindMapData, id: String): MindNode? = map.nodes.firstOrNull { it.id == id }

    fun descendants(map: MindMapData, id: String): Set<String> {
        val out = mutableSetOf<String>()
        val stack = ArrayDeque<String>().apply { add(id) }
        while (stack.isNotEmpty()) {
            val cur = stack.removeLast()
            for (c in childrenOf(map, cur)) { out += c.id; stack.add(c.id) }
        }
        return out
    }

    fun addChild(map: MindMapData, parentId: String, text: String = "Novo tópico", id: String = newNodeId()): Pair<MindMapData, String> {
        val parent = getNode(map, parentId) ?: throw IllegalArgumentException("Nó não encontrado")
        val updated = map.nodes.map { if (it.id == parentId && it.collapsed) it.copy(collapsed = false) else it } +
            MindNode(id, parentId, text.take(500), parent.x + nodeWidth(parent) + H_GAP, parent.y)
        return applyLayout(map.copy(nodes = updated)) to id
    }

    fun addSibling(map: MindMapData, id: String, text: String = "Novo tópico", newId: String = newNodeId()): Pair<MindMapData, String> {
        val node = getNode(map, id) ?: throw IllegalArgumentException("Nó não encontrado")
        if (node.parentId == null) return addChild(map, id, text, newId)
        val idx = map.nodes.indexOfFirst { it.id == id }
        val mut = map.nodes.toMutableList()
        mut.add(idx + 1, MindNode(newId, node.parentId, text.take(500), node.x, node.y + NODE_HEIGHT + V_GAP))
        return applyLayout(map.copy(nodes = mut)) to newId
    }

    fun removeNode(map: MindMapData, id: String): MindMapData {
        if (id == map.rootId) throw IllegalArgumentException("O tópico central não pode ser excluído")
        val gone = descendants(map, id) + id
        return applyLayout(map.copy(nodes = map.nodes.filterNot { it.id in gone }))
    }

    fun setText(map: MindMapData, id: String, text: String): MindMapData =
        applyLayout(map.copy(nodes = map.nodes.map { if (it.id == id) it.copy(text = text.take(500)) else it }))

    fun setColor(map: MindMapData, id: String, color: String?): MindMapData =
        map.copy(nodes = map.nodes.map { if (it.id == id) it.copy(color = color) else it })

    fun toggleCollapsed(map: MindMapData, id: String): MindMapData {
        if (childrenOf(map, id).isEmpty()) return map
        return applyLayout(map.copy(nodes = map.nodes.map { if (it.id == id) it.copy(collapsed = !it.collapsed) else it }))
    }

    fun visibleNodes(map: MindMapData): List<MindNode> {
        val hidden = mutableSetOf<String>()
        for (n in map.nodes) if (n.collapsed) hidden += descendants(map, n.id)
        return map.nodes.filterNot { it.id in hidden }
    }

    fun applyLayout(map: MindMapData, layout: String = map.layout): MindMapData {
        val pos = when (layout) {
            "org" -> layoutOrg(map)
            "radial" -> layoutRadial(map)
            else -> layoutTree(map)
        }
        val positioned = map.nodes.map { n -> pos[n.id]?.let { (x, y) -> n.copy(x = x.roundToInt().toFloat(), y = y.roundToInt().toFloat()) } ?: n }
        return map.copy(layout = layout, nodes = positioned)
    }

    private fun branchSizes(map: MindMapData, size: (MindNode) -> Float): Map<String, Float> {
        val sizes = mutableMapOf<String, Float>()
        fun visit(id: String): Float {
            val n = getNode(map, id) ?: return 0f
            val kids = if (n.collapsed) emptyList() else childrenOf(map, id)
            val own = size(n)
            val total = if (kids.isEmpty()) own else max(own, kids.sumOf { visit(it.id).toDouble() }.toFloat() + V_GAP * (kids.size - 1))
            sizes[id] = total
            return total
        }
        visit(map.rootId)
        return sizes
    }

    private fun layoutTree(map: MindMapData): Map<String, Pair<Float, Float>> {
        val sizes = branchSizes(map, ::nodeHeight)
        val out = mutableMapOf<String, Pair<Float, Float>>()
        fun place(id: String, x: Float, top: Float) {
            val n = getNode(map, id) ?: return
            val sz = sizes[id] ?: nodeHeight(n)
            out[id] = x to (top + sz / 2f - nodeHeight(n) / 2f)
            if (n.collapsed) return
            val kids = childrenOf(map, id)
            val used = kids.sumOf { (sizes[it.id] ?: 0f).toDouble() }.toFloat() + V_GAP * (kids.size - 1).coerceAtLeast(0)
            var cursor = top + (sz - used) / 2f
            for (k in kids) {
                place(k.id, x + nodeWidth(n) + H_GAP, cursor)
                cursor += (sizes[k.id] ?: 0f) + V_GAP
            }
        }
        place(map.rootId, 0f, 0f)
        return out
    }

    private fun layoutOrg(map: MindMapData): Map<String, Pair<Float, Float>> {
        val sizes = branchSizes(map) { nodeWidth(it) + 12f }
        val out = mutableMapOf<String, Pair<Float, Float>>()
        val rowH = NODE_HEIGHT + 52f
        fun place(id: String, left: Float, depth: Int) {
            val n = getNode(map, id) ?: return
            val sz = sizes[id] ?: nodeWidth(n)
            out[id] = (left + sz / 2f - nodeWidth(n) / 2f) to (depth * rowH)
            if (n.collapsed) return
            val kids = childrenOf(map, id)
            val used = kids.sumOf { (sizes[it.id] ?: 0f).toDouble() }.toFloat() + V_GAP * (kids.size - 1).coerceAtLeast(0)
            var cursor = left + (sz - used) / 2f
            for (k in kids) {
                place(k.id, cursor, depth + 1)
                cursor += (sizes[k.id] ?: 0f) + V_GAP
            }
        }
        place(map.rootId, 0f, 0)
        return out
    }

    private fun layoutRadial(map: MindMapData): Map<String, Pair<Float, Float>> {
        val leaves = mutableMapOf<String, Int>()
        fun count(id: String): Int {
            val n = getNode(map, id) ?: return 1
            val kids = if (n.collapsed) emptyList() else childrenOf(map, id)
            val c = if (kids.isEmpty()) 1 else kids.sumOf { count(it.id) }
            leaves[id] = c
            return c
        }
        count(map.rootId)
        val out = mutableMapOf<String, Pair<Float, Float>>()
        fun place(id: String, depth: Int, start: Double, end: Double) {
            val n = getNode(map, id) ?: return
            val angle = (start + end) / 2.0
            val r = depth * RADIAL_STEP
            out[id] = (cos(angle) * r - nodeWidth(n) / 2.0).toFloat() to (sin(angle) * r - nodeHeight(n) / 2.0).toFloat()
            if (n.collapsed) return
            var cursor = start
            val myLeaves = (leaves[id] ?: 1).coerceAtLeast(1)
            for (k in childrenOf(map, id)) {
                val span = (end - start) * (leaves[k.id] ?: 1) / myLeaves
                place(k.id, depth + 1, cursor, cursor + span)
                cursor += span
            }
        }
        place(map.rootId, 0, -PI, PI)
        return out
    }

    fun validate(data: MindMapData): MindMapData {
        val ids = data.nodes.map { it.id }.toSet()
        require(ids.size == data.nodes.size) { "Nós duplicados" }
        require(data.rootId in ids) { "Mapa sem tópico central" }
        val parent = data.nodes.associate { it.id to it.parentId }
        for (n in data.nodes) {
            if (n.id == data.rootId) require(n.parentId == null) { "Raiz não pode ter pai" }
            else require(n.parentId in ids) { "Ligação quebrada" }
            var cur: String? = n.id
            var steps = 0
            while (cur != null) {
                require(++steps <= data.nodes.size) { "Mapa mental com ciclo" }
                cur = parent[cur]
            }
        }
        return data
    }

    fun parse(raw: String): MindMapData = validate(json.decodeFromString(raw))
    fun encode(map: MindMapData): String = json.encodeToString(map)

    /** Renderiza o mapa mental visível como imagem PNG (exportação P8). */
    fun renderPng(map: MindMapData): ByteArray {
        val nodes = visibleNodes(map)
        val pad = 48f
        val minX = nodes.minOfOrNull { it.x } ?: 0f
        val minY = nodes.minOfOrNull { it.y } ?: 0f
        val maxX = nodes.maxOfOrNull { it.x + nodeWidth(it) } ?: 200f
        val maxY = nodes.maxOfOrNull { it.y + nodeHeight(it) } ?: 100f
        val w = (maxX - minX + pad * 2).toInt().coerceIn(240, 2400)
        val h = (maxY - minY + pad * 2).toInt().coerceIn(160, 2400)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawColor(Color.parseColor("#171717"))
        val ox = -minX + pad
        val oy = -minY + pad
        val byId = nodes.associateBy { it.id }
        val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#6B9EFF"); strokeWidth = 3f; style = Paint.Style.STROKE }
        for (n in nodes) {
            val p = n.parentId?.let { byId[it] } ?: continue
            val sx = p.x + nodeWidth(p) / 2f + ox
            val sy = p.y + nodeHeight(p) / 2f + oy
            val ex = n.x + nodeWidth(n) / 2f + ox
            val ey = n.y + nodeHeight(n) / 2f + oy
            val path = Path().apply { moveTo(sx, sy); cubicTo((sx + ex) / 2f, sy, (sx + ex) / 2f, ey, ex, ey) }
            canvas.drawPath(path, linePaint)
        }
        val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 16f; textAlign = Paint.Align.CENTER }
        for (n in nodes) {
            val rx = n.x + ox
            val ry = n.y + oy
            val nw = nodeWidth(n)
            val nh = nodeHeight(n)
            boxPaint.color = runCatching { Color.parseColor(n.color ?: "#2A2A2A") }.getOrDefault(Color.DKGRAY)
            canvas.drawRoundRect(RectF(rx, ry, rx + nw, ry + nh), 12f, 12f, boxPaint)
            canvas.drawText(n.text.take(28), rx + nw / 2f, ry + nh / 2f + 6f, textPaint)
        }
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        bmp.recycle()
        return out.toByteArray()
    }
}
