package io.github.gabrielwaltrich.tramotak.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.activity.compose.BackHandler
import io.github.gabrielwaltrich.tramotak.TramotakApp
import io.github.gabrielwaltrich.tramotak.drive.DriveFile
import io.github.gabrielwaltrich.tramotak.ui.Nav
import kotlinx.coroutines.launch

/** Navega pelas pastas do Drive (Meu Drive e Compartilhados comigo) e importa a pasta escolhida como curso. */
@Composable
fun DrivePickerScreen(app: TramotakApp, nav: Nav) {
    val scope = rememberCoroutineScope()
    // Pilha de pastas abertas: (id, nome). Vazia = raiz.
    var path by remember { mutableStateOf(listOf<Pair<String, String>>()) }
    var shared by remember { mutableStateOf(false) }
    var folders by remember { mutableStateOf(listOf<DriveFile>()) }
    var loading by remember { mutableStateOf(true) }
    var importing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(path, shared) {
        loading = true; error = null
        folders = try { app.drive.folders(path.lastOrNull()?.first, shared) } catch (e: Exception) { error = e.message ?: "Falha ao ler o Drive."; emptyList() }
        loading = false
    }
    BackHandler(enabled = path.isNotEmpty()) { path = path.dropLast(1) }

    Scaffold(topBar = { BackBar(path.lastOrNull()?.second ?: "Escolher pasta do curso", nav) }) { inner ->
        Column(Modifier.padding(inner)) {
            if (path.isEmpty()) Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(!shared, { shared = false }, { Text("Meu Drive") })
                FilterChip(shared, { shared = true }, { Text("Compartilhados comigo") })
            }
            path.lastOrNull()?.let { (id, name) ->
                Button(
                    onClick = {
                        importing = true
                        scope.launch {
                            try { app.repo.importFromDrive(app.drive, id); nav.back() }
                            catch (e: Exception) { error = e.message ?: "Não foi possível importar."; importing = false }
                        }
                    },
                    Modifier.padding(16.dp), enabled = !importing,
                ) { Text(if (importing) "Importando…" else "Importar “$name” como curso") }
            }
            error?.let { Text(it, Modifier.padding(16.dp), color = MaterialTheme.colorScheme.error) }
            if (loading || importing) Row(Modifier.fillMaxWidth().padding(24.dp), horizontalArrangement = Arrangement.Center) { CircularProgressIndicator() }
            else if (folders.isEmpty() && error == null) Empty("Nenhuma subpasta aqui.")
            LazyColumn {
                items(folders, key = { it.id }) { f ->
                    Row(Modifier.fillMaxWidth().clickable { path = path + (f.id to f.name) }.padding(16.dp, 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Folder, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Text(f.name)
                    }
                }
            }
        }
    }
}
