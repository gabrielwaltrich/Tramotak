# 007 — Upload (backup e logs) monta o arquivo inteiro em memória, sem upload resumível

- **Severidade:** média
- **Área:** Drive (desktop e Android)
- **Arquivos:** `src/main/drive/client.ts:160-172` · `src/main/drive/backup.ts:90` · `src/main/sync/engine.ts:101-108` · `android/.../drive/DriveApi.kt:150-158`, `UrlConnectionHttp` (linhas 40-60)

## Problema
- `upload` faz `Buffer.concat([cabeçalho, Buffer.from(data), rodapé])` (duas cópias do conteúdo) e envia num único `multipart`. `DriveBackup.write` faz `readFile(local)` do banco inteiro. Um banco de centenas de MB (transcrições, capas, cartas do Anki) consome o triplo em RAM e, se a conexão cair, recomeça do zero (sem `uploadType=resumable`).
- Os logs de sync têm até 2000 operações por arquivo, mas cada operação de carta/anotação pode ser grande (HTML, textos longos); sem limite de bytes por arquivo.
- Android: `UrlConnectionHttp` lê toda resposta com `readBytes()` e monta o corpo todo em memória (`head + data + tail`); `readText` de log grande idem.
- `DriveBackup.download` usa nome fixo `do-drive.db` e `writeFile(dest, '')` antes: dois downloads/inspeções concorrentes se sobrepõem.

## Impacto
Picos de memória/OOM em máquinas modestas e no celular; backups que nunca terminam em conexões instáveis; arquivo corrompido ao restaurar em paralelo.

## Como corrigir
1. Usar upload resumível (`uploadType=resumable`) com stream (`fs.createReadStream` → `fetch` com `duplex: 'half'`) para backups; manter multipart só para arquivos pequenos (< 5 MB).
2. Limitar lote do log por bytes (ex.: 1-2 MB), além de 2000 operações.
3. Nome temporário único por download (`do-drive-<id>-<random>.db`) e apagar depois.
4. Android: streaming com `HttpURLConnection.setFixedLengthStreamingMode` e leitura incremental dos logs.

## Critério de aceite
- Teste com `client.upload` recebendo um stream/arquivo de 50 MB falso e `process.memoryUsage()` limitado (ou verificação de que não há `Buffer.concat` do conteúdo).
- Teste de `engine` com operações grandes: nenhum arquivo de log passa do limite de bytes configurado.
- Teste de `download` concorrente de dois ids: arquivos distintos.

## Resolução
**Status: parcialmente resolvida (desktop/Drive).** Novo `DriveClient.uploadFile`: arquivos < 5 MB vão em multipart; maiores usam upload resumível lido do disco em blocos de 8 MB (cada bloco com retry; memória limitada ao bloco). `DriveBackup` usa `uploadFile`. `download` usa nome temporário único por chamada e os temporários são apagados pelo IPC. Testes em `driveClient.test.ts`/`driveSecurity.test.ts`. **Fora desta sessão:** limite de bytes por arquivo de log (`sync/engine.ts`) e o item Android.
