package io.github.gabrielwaltrich.tramotak.drive

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract

/** Uma linha de [DocumentsContract] já traduzida (nome, tipo, tamanho). */
class LocalRow(val documentId: String, val name: String, val isFolder: Boolean, val size: Long, val modifiedMs: Long)

/** Curso numa pasta do aparelho. Os ids dos "arquivos" são URIs de documento completas (`content://…`), prontas para tocar. */
const val CONTENT_PREFIX = "content://"
const val LOCAL_ROOT_PREFIX = "local:"

fun isLocalRoot(courseId: String) = courseId.startsWith(LOCAL_ROOT_PREFIX) && courseId != "local:demo"

/**
 * Lê uma pasta escolhida pelo seletor do Android (SAF) com a mesma interface do Drive, para reaproveitar `readDriveTree`
 * e o scanner (mesmos nomes, mesma ordem, mesmas regras do desktop). [rows] devolve os filhos de um documento.
 */
class LocalSource(private val treeUri: Uri, private val rows: (parentDocumentId: String) -> List<LocalRow>) : DriveSource {
    /** `children` recebe o id da pasta: a URI de documento completa (ou o id da raiz, na primeira chamada). */
    override suspend fun children(folderId: String): List<DriveFile> {
        val parentId = if (folderId.startsWith(CONTENT_PREFIX)) DocumentsContract.getDocumentId(Uri.parse(folderId)) else folderId
        return rows(parentId).map { r ->
            DriveFile(
                id = DocumentsContract.buildDocumentUriUsingTree(treeUri, r.documentId).toString(),
                name = r.name,
                mimeType = if (r.isFolder) FOLDER_MIME else "application/octet-stream",
                size = r.size,
                // Mudou o tamanho ou a data, mudou a "versão" (mesma ideia do md5/data do Drive).
                version = "${r.size}-${r.modifiedMs}",
                modifiedMs = r.modifiedMs,
            )
        }
    }

    companion object {
        fun rootDocumentId(treeUri: Uri): String = DocumentsContract.getTreeDocumentId(treeUri)

        fun open(resolver: ContentResolver, treeUri: Uri) = LocalSource(treeUri) { parent ->
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parent)
            val out = mutableListOf<LocalRow>()
            resolver.query(
                children,
                arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                ),
                null, null, null,
            )?.use { c ->
                while (c.moveToNext()) {
                    out += LocalRow(c.getString(0), c.getString(1) ?: continue, c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR, if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4))
                }
            }
            out
        }

        /** Nome da pasta escolhida (título do curso). */
        fun folderName(resolver: ContentResolver, treeUri: Uri): String {
            val doc = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocumentId(treeUri))
            return resolver.query(doc, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
                ?: treeUri.lastPathSegment?.substringAfterLast(':') ?: "Curso"
        }

        /** Id estável do curso a partir da pasta escolhida: escolher a mesma pasta de novo reabre o mesmo curso. */
        fun courseId(treeUri: Uri): String {
            val hash = java.security.MessageDigest.getInstance("SHA-1").digest(treeUri.toString().toByteArray()).joinToString("") { "%02x".format(it) }
            return LOCAL_ROOT_PREFIX + hash.take(16)
        }
    }
}
