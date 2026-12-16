package io.github.gabrielwaltrich.tramotak.mindmap

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class MindMapEngineTest {
    @Test fun `cria filhos, irmaos, recolhe, aplica 3 layouts e gera PNG`() {
        var m = MindMapEngine.createMap("Kubernetes")
        val (m1, c1) = MindMapEngine.addChild(m, m.rootId, "Pods")
        val (m2, c2) = MindMapEngine.addSibling(m1, c1, "Services")
        val (m3, _) = MindMapEngine.addChild(m2, c1, "Containers")
        m = m3
        assertEquals(4, m.nodes.size)

        val tree = MindMapEngine.applyLayout(m, "tree")
        val org = MindMapEngine.applyLayout(m, "org")
        val radial = MindMapEngine.applyLayout(m, "radial")
        assertNotEquals(tree.nodes.map { it.x to it.y }, org.nodes.map { it.x to it.y })
        assertNotEquals(tree.nodes.map { it.x to it.y }, radial.nodes.map { it.x to it.y })

        val collapsed = MindMapEngine.toggleCollapsed(m, c1)
        assertEquals(3, MindMapEngine.visibleNodes(collapsed).size)

        val parsed = MindMapEngine.parse(MindMapEngine.encode(m))
        assertEquals(4, parsed.nodes.size)

        val png = MindMapEngine.renderPng(tree)
        assertTrue(png.size > 100)
        assertEquals(0x89.toByte(), png[0]) // assinatura PNG

        val pruned = MindMapEngine.removeNode(m, c1)
        assertEquals(2, pruned.nodes.size)
        assertTrue(pruned.nodes.any { it.id == c2 })
    }
}
