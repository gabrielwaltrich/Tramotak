# 014 — Qualquer pasta "Tramotak Sync · …" visível é lida e aplicada, sem validar autoria nem conteúdo

- **Severidade:** média
- **Área:** segurança / sync
- **Status:** resolvida (parcial). Descarte de operação com `dev` ≠ dono da pasta, limites de tamanho/ops, validação de `meta.json` (device/protocolo/apelido) e normalização de `options` do deck, nos dois lados. O filtro `ownedByMe` está no transporte, mas `DriveClient.foldersNamed`/`DriveApi.foldersNamed` (outra sessão) ainda precisam pedir e devolver `ownedByMe` — sem isso o filtro não age.
- **Arquivos:** `src/main/sync/driveTransport.ts:35-58` · `src/main/drive/client.ts:185-188` · `src/main/sync/engine.ts:50-64` · `src/main/sync/apply.ts:54-153` · `android/.../sync/DriveSyncTransport.kt:40-58`

## Problema
`foldersNamed` usa `drive.readonly` e `includeItemsFromAllDrives`, portanto enxerga **pastas compartilhadas por terceiros** com esse prefixo. Qualquer pessoa que compartilhe uma pasta `Tramotak Sync · xxxx` (com `meta.json`) com o usuário passa a ser um "dispositivo": suas operações são aplicadas — notas com `body` arbitrário, `del` de qualquer `sync_id` conhecido, `put` de decks/cartas. Não há:
- verificação de que o dono da pasta é o próprio usuário (`owners`/`ownedByMe` no `list`);
- validação de `dev` (campo do log) contra o `meta.device` da pasta;
- limite de tamanho do arquivo ou do número de operações;
- validação de tipos (`d.body` etc. são lidos com `str()/num()`, ok, mas `options` do deck é gravado como JSON cru em `options_json`).
Também se confia em `meta.protocol` sem validação de faixa.

## Impacto
Injeção/destruição de dados por pasta compartilhada maliciosa (ou por engano em Drives de organização), e DoS por arquivo gigante (`readText` carrega tudo em memória).

## Como corrigir
1. Pedir `ownedByMe`/`owners(emailAddress)` em `foldersNamed` e só aceitar pastas do próprio usuário (comparar com `client.account()`), ou aceitar apenas após confirmação explícita na UI.
2. Descartar operações cujo `dev` ≠ `meta.device`; limitar `size` do arquivo (ex.: 20 MB) usando o campo `size` da listagem antes de baixar; validar `options` do deck com o esquema do app.
3. Mesma regra no Android (`DriveApi.foldersNamed`).

## Critério de aceite
- Teste do `DriveClient` com listagem simulada contendo uma pasta `ownedByMe=false`: não aparece em `peers()`.
- Teste do motor: arquivo com `dev` diferente ou maior que o limite é ignorado e contabilizado.
