# 015 — Cache de arquivos do Drive nunca invalida (só compara tamanho) e não tem limite

- **Severidade:** média
- **Área:** Drive / cache
- **Arquivos:** `src/main/drive/cache.ts:9-12` · `src/main/drive/files.ts:24-45` · `src/main/db/remote.ts` (`version` guardada e nunca usada) · `src/main/ipc/drive.ts:93-96`

## Problema
- `remoteCachePath` usa só `fileId + extensão`. `ensureLocal` reaproveita o arquivo se `existing.size === file.size`. Um PDF/legenda/anexo **editado no Drive com o mesmo tamanho** (comum: trocar um caractere em `.srt`/`.md`) continua servindo a cópia antiga, mesmo depois de "Revalidar", porque `remote_files.version` (md5/modifiedTime) é gravado e ignorado.
- Nada limita ou poda o cache (`drive-cache` cresce com cada PDF/áudio/legenda aberto; áudios/vídeos que não são `kind === 'video'` — por exemplo aulas de áudio — são baixados inteiros por `ensureLocal`); só o botão "apagar cópias locais".
- `driveClearCache` apaga o diretório inteiro enquanto downloads `.partial` estão em andamento; o `downloads` Map pode devolver um caminho que acabou de ser apagado.
- Verificado: **não há** path traversal (`fileId` é sanitizado por `/[^\w-]/g` e a extensão vem de `extname`), nem injeção na query do Drive (`q()` escapa `\` e `'`; os ids vão por `assertDriveId`/regex).

## Impacto
Conteúdo desatualizado exibido ao usuário; uso ilimitado de disco.

## Como corrigir
1. Incluir `version` no nome do arquivo em cache (`<id>-<hash curto da version>.<ext>`) ou gravar um `.meta` e comparar; apagar versões antigas do mesmo id.
2. Poda LRU com limite configurável (ex.: 2 GB) executada depois de cada download e no início do app.
3. Tornar áudio streamable como vídeo (`streamRemote`) ou limitar o tamanho baixado por `ensureLocal`.
4. `driveClearCache` aguardar/ignorar downloads em curso (parar o Map, rejeitar com mensagem).

## Critério de aceite
- Teste em `tests/unit/drive.test.ts`: dois `RemoteFile` com mesmo id/tamanho e `version` diferente → `ensureLocal` baixa de novo.
- Teste de poda: cache acima do limite → remove os menos usados e mantém o que está em uso.

## Resolução
**Status: resolvida (itens 1, 2 e 4).** O nome da cópia inclui hash da `version` (md5/modifiedTime) — arquivo editado com o mesmo tamanho é baixado de novo e as versões antigas são apagadas; poda LRU (limite padrão 2 GB, `setDriveCacheLimit`) após cada download e no início do app, poupando os arquivos em uso; `clearDriveCache` espera os downloads em andamento. Item 3 (streaming de áudio) não feito: aulas só são classificadas como vídeo para streaming; o limite LRU já contém o custo de disco. Testes em `tests/unit/driveCache.test.ts`.
