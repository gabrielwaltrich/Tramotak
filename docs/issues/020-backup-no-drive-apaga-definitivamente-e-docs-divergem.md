# 020 — Poda do backup apaga em definitivo (comentário diz "lixeira") e documentação diverge do código

- **Severidade:** baixa
- **Área:** Drive / documentação
- **Arquivos:** `src/main/drive/backup.ts:21-22,102-105` · `src/main/drive/client.ts:198-201` · `docs/SYNC.md:32` · `src/main/sync/driveTransport.ts:7`

## Problema
- O comentário de `DriveBackup` diz que os backups antigos "vão para a lixeira do Drive", mas `client.remove` usa `DELETE /files/{id}`, que **apaga permanentemente** (sem lixeira). Uma falha que gere backup vazio/corrompido por 7 dias remove os bons.
- `prune` ordena por nome (`localeCompare`) assumindo que `stamp` é cronológico; funciona hoje, mas depende do formato do nome em vez da data de modificação.
- `docs/SYNC.md` descreve a pasta como `Tramotak Sync · <apelido do aparelho>`; o código usa o início do id (`folderName`). Docs e Android (`DriveSyncTransport.kt`) precisam concordar com isso.

## Impacto
Perda irrecuperável de backups; confusão na documentação do protocolo.

## Como corrigir
1. Trocar `remove` por `PATCH {trashed:true}` (precisa só de `drive.file`) e documentar; ou validar o backup novo (tamanho > 0) antes de podar.
2. Ordenar por `modifiedTime` retornado pelo Drive (`modifiedAt`) em vez do nome.
3. Atualizar `docs/SYNC.md` (nome da pasta e regra do `announce`).

## Critério de aceite
- Teste em `tests/unit/drive.test.ts`: o fake do Drive registra `trashed` (não delete) para backups podados; backup novo de 0 bytes não dispara a poda.
- Teste: a poda mantém os 7 mais novos por `modifiedAt`, mesmo com nomes fora de ordem.

## Resolução
**Status: resolvida.** Poda agora manda para a lixeira (`DriveClient.trash`, PATCH `trashed:true`), ordena por `modifiedAt`, e só poda depois de conferir que o backup novo existe no Drive com tamanho > 0 (backup local vazio nem é enviado). Comentário corrigido; `docs/SYNC.md` descreve o nome da pasta com o início do `device_id`. A conferência do Android (`DriveSyncTransport.kt`) fica com a sessão Android. Testes em `driveSecurity.test.ts`.
