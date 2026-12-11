# 013 — Restaurar backup (ou copiar o banco) mantém o mesmo id de dispositivo e nunca relê o log próprio

- **Severidade:** média
- **Área:** sync / backup
- **Status:** resolvida (desktop). Após restaurar, `startNewSyncIdentity` (chamada em `index.ts`) gera id/pasta novos, zera cursores e reenvia o estado; a pasta antiga é lida como par e devolve as edições posteriores ao backup. Não cobre cópia manual do arquivo do banco (só restauração pelo app); sem opção de UI.
- **Arquivos:** `src/main/sync/driveTransport.ts:35-58` (`peers` pula a própria pasta e `meta.device === self`) · `src/main/sync/state.ts:26-42` · `src/main/ipc/drive.ts:74-80` · `src/main/drive/backup.ts:111-120`

## Problema
- O backup é o banco inteiro, com `sync.deviceId`, `sync.hlc`, `sync.folderId`, `sync_log` e `sync_cursors`. Restaurar numa **outra máquina** produz dois computadores com o mesmo id e a mesma pasta: ambos escrevem em `Tramotak Sync · <id>` e cada um ignora o outro (`peers` exclui o próprio id), então as mudanças deles nunca se encontram.
- Restaurar **na mesma máquina** um backup antigo perde o que foi enviado depois do backup: as operações estão no Drive (na própria pasta), mas o dispositivo nunca lê a própria pasta, e `sync_log` restaurado diz que tudo o que existia no backup foi enviado. As edições posteriores só voltam se outro dispositivo as tiver lido **e** reenviado — o que nunca acontece (cada um só envia as suas).
- `sync.hlc` restaurado pode estar atrás de logs já enviados, mas o relógio de parede o corrige; o risco real é perder dados, não ordenar errado.

## Impacto
Divergência silenciosa entre computadores clonados; perda das edições feitas entre o backup e a restauração.

## Como corrigir
1. Na restauração (`stageRestore`/primeiro boot depois dela), gerar **novo** `sync.deviceId`, nova pasta e `sync_cursors` vazio; limpar `sync_log` marcando tudo como `sent = 0` (ou reenviar o estado completo como um snapshot — ver issue 008).
2. Permitir ler a própria pasta numa "recuperação" (aplicar os logs com `device == self` quando o banco indica restauração), com opção explícita na UI.
3. Excluir do backup (ou ignorar ao restaurar) as chaves de identidade de sync (alinhar com a issue 006).

## Critério de aceite
- Teste: A faz backup, edita, sincroniza; restaura o backup num banco novo B (mesmo arquivo) e sincroniza → B tem `deviceId` diferente de A, recebe as edições de A e não reaplica ou duplica nada.
- Teste: restauração na mesma máquina recupera as edições posteriores ao backup a partir do log próprio.
