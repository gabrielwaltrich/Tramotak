# 009 — Android: `Repository.store` não é transacional e `deleteCourse` diverge do desktop

- **Severidade:** média
- **Área:** Android / dados
- **Arquivos:** `android/.../data/Repository.kt:51-83` · `android/.../data/Daos.kt` (`replaceTree` e `deleteCourse`, ~linhas 72-90)

## Problema
- `store` chama `putCourse`, `clearAssets`, `clearLessons`, `clearModules`, `putModule`… como chamadas `suspend` independentes. Existe `LibraryDao.replaceTree` com `@Transaction`, mas **não é usado**. Se o app morrer (ou uma exceção ocorrer em `putAssets`) no meio, o curso fica sem aulas/módulos (e `importFromDrive` já rejeitou scans vazios, mas aqui o estado intermediário é salvo).
- `deleteCourse` no Android apaga notas e progresso **sem** registrar `del` no log (o desktop registra por cascata — issue 002). O mesmo gesto tem efeitos diferentes e o log local fica com versões de linhas que não existem mais.
- `SyncRecorder.put` e a escrita da nota/progresso (`study.putNote` + `recorder.put`) não estão na mesma transação: crash entre os dois deixa uma nota local que nunca será enviada.

## Impacto
Biblioteca corrompida após falha; notas locais que nunca sincronizam; comportamento de exclusão inconsistente.

## Como corrigir
1. Fazer `store` usar uma única `@Transaction` (módulos precisam de ids: inserir dentro da transação).
2. Envolver "escrever linha + registrar operação" em `db.withTransaction { }` em `Repository.save/addNote/editNote/deleteNote`.
3. Definir a política de exclusão (ver issue 002) e aplicar igual nos dois lados.

## Critério de aceite
- Teste Robolectric: `store` com um `AssetEntity` inválido (violação) → o curso anterior permanece intacto (rollback).
- Teste: simular exceção entre `putNote` e `recorder.put` → nenhuma nota sem operação correspondente.
- Teste de `deleteCourse` conforme a política definida.

**Status: resolvida.** `Repository.store` roda numa única `db.withTransaction` (curso, módulos, aulas e anexos; falha no meio = rollback); `save/addNote/editNote/deleteNote` gravam a linha e o `sync_log` na mesma transação; `deleteCourse` segue a política da issue 002 (padrão: **não** propaga `del`; parâmetro `alsoOnOtherDevices=true` registra `del` das anotações). `LibraryDao.replaceTree` (morto) removido. Testes em `RepositoryTransactionTest.kt` (rollback via gatilho SQLite que falha). Fora: reaplicar progresso/anotações ao reimportar (depende de 002/sync).
