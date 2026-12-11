# 018 — Lacunas de teste: transporte do Drive, streaming, cache, autenticação e vetores de flashcards

- **Severidade:** média
- **Área:** testes
- **Arquivos:** `tests/unit/drive.test.ts` · `tests/unit/syncEngine.test.ts` (MemoryDrive) · `tests/sync-vectors/notes-and-progress.json` · `android/app/src/test/...`

## Problema
Os 572 testes do desktop passam, mas **nenhum** teste importa `DriveSyncTransport`, `ensureLocal`, `streamRemote`, o protocolo `media` com `Range` de curso do Drive, o servidor de loopback (`waitForCode`, validação de `state`) nem `DriveClient.upload/ensureFolder/foldersNamed`. Pontos concretos:
- `MemoryDrive` usa `Map` por nome e não reproduz **nomes duplicados** nem erros intermediários (issue 001), nem arquivos ilegíveis (issue 004), nem pastas de terceiros (issue 014).
- Os vetores compartilhados cobrem só notas e progresso; não há vetores de exclusão em cascata, baralho/carta/revisão, relógio no futuro, `del` antes do `put`, adiamento e reaplicação.
- Android: `RoomSyncTest` e `SyncVectorsTest` usam o `SyncApplier` e Room em memória, mas não testam `SyncRunner` ponta a ponta com um transporte falho nem `DriveApi.ensureFolder/upload`.
- Não há teste de que um scan do Drive parcial (subpasta com 403) não remove aulas (issue 002).

## Impacto
Os defeitos mais graves (001, 002, 004) passam despercebidos pela suíte atual.

## Como corrigir
1. Criar `tests/helpers/fakeDrive.ts`: Drive de mentira com semântica real (nomes repetidos, `size`, `owners`, falhas injetáveis, paginação) usado por `DriveClient`, `DriveSyncTransport`, `readDriveTree`, `ensureLocal`.
2. Acrescentar vetores `tests/sync-vectors/*.json` para flashcards, exclusões, relógio e adiamento; executá-los nos dois lados.
3. Teste do servidor de loopback: `state` errado devolve 200 sem resolver o código; `error=access_denied`; timeout.
4. Teste de `serveFile/streamRemote` com `Range` (`bytes=0-`, `bytes=-500`, inválido → 416) usando o Drive falso.
5. Android: teste de `SyncRunner` com transporte falso (falha após gravar, arquivo ilegível, concorrência).

## Critério de aceite
- `npm test` e `gradle testDebugUnitTest` incluem os novos casos e **falham** em `main` antes das correções das issues 001/002/004 (verifique com `git stash`/branch) e passam depois.

## Resolução
**Nota (sessão Drive/desktop):** adicionados testes do lado desktop de `src/main/drive/`: cliente (retry, `uploadFile`, `ensureFolder`, `foldersNamed`, `trash`), `streamRemote` com Range (`bytes=0-`, `-500`, 416), servidor de loopback do login (state errado, `access_denied`, 404) e cache. Não feito aqui: `tests/helpers/fakeDrive.ts` compartilhado, vetores de sync, testes do motor/`DriveSyncTransport` e Android (outras sessões).

**Status: parcialmente resolvida (lado Android).** Adicionados `DriveApiWriteTest` (`ensureFolder`/`upload`: reaproveita pasta, lixeira, criação, multipart, erro) e `SyncRunnerFailureTest` (falha de envio mantém pendentes e a rodada seguinte envia, sem duplicar). Fora: testes de concorrência do runner além do `SyncGate`, arquivo ilegível de par e vetores de flashcards (dependem das correções 001/004 em `sync/`), e tudo do desktop.
