# 006 — Tokens do Google: cofre `basic_text` no Linux e cópia deles no backup enviado ao Drive

- **Severidade:** média
- **Área:** segurança (Drive/auth)
- **Arquivos:** `src/main/secrets.ts:14-17` · `src/main/drive/auth.ts:108-116,165` · `src/main/drive/backup.ts:88-90` · `src/main/backup/backup.ts` (cópia do banco)

## Problema
1. `setSecret` só testa `safeStorage.isEncryptionAvailable()`. No Linux sem chaveiro (GNOME Keyring/KWallet) o Electron usa o backend `basic_text` (chave fixa), em que `isEncryptionAvailable()` pode ser verdadeiro e a "cifra" é só ofuscação. O `refresh_token` e o `client_secret` ficam, na prática, em texto claro no SQLite.
2. O banco inteiro (inclusive `secret.google.refresh`, `secret.google.clientSecret` e as chaves de IA) é copiado por `createBackup` e **enviado ao Drive** como `Tramotak-auto-*.db`. Quem tiver acesso ao arquivo (a pasta é do próprio usuário, mas pode ser compartilhada/sincronizada) recebe os tokens; no `basic_text`, também consegue decifrá-los.
3. Restaurar um backup em outra máquina traz segredos indecifráveis (silenciosamente `null` em `getSecret`) e o mesmo `sync.deviceId` (ver issue 013).

## Impacto
Vazamento de credenciais com acesso de leitura ao Drive (`drive.readonly` + escopo de arquivos do app); falhas confusas ao restaurar.

## Como corrigir
1. Em `setSecret`, recusar quando `safeStorage.getSelectedStorageBackend?.() === 'basic_text'` (ou 'unknown'), com mensagem orientando a instalar um chaveiro.
2. Excluir `secret.*` e `sync.deviceId/sync.hlc/sync.folderId` do banco que vai para o backup (copiar o banco, rodar `DELETE FROM settings WHERE key LIKE 'secret.%'` na cópia antes de enviar).
3. Ao restaurar, detectar segredos que não decifram e pedir para conectar de novo.

## Critério de aceite
- Teste unitário de `createBackup`/`DriveBackup.write` com banco que tem `secret.google.refresh`: o arquivo enviado (aberto como SQLite) não contém linhas `secret.%` nem `sync.deviceId`.
- Teste de `setSecret` com `safeStorage` simulado em `basic_text`: lança erro.

## Resolução
**Status: resolvida (desktop).** `setSecret` recusa gravar quando `safeStorage.getSelectedStorageBackend()` é `basic_text`/`unknown` (mensagem pede GNOME Keyring/KWallet). Decisão: só a *gravação* é recusada; segredos já salvos continuam legíveis e apagar sempre funciona, para não quebrar quem já tem conexão feita. O backup já removia `internal.secret.%`; agora o backup enviado ao Drive (`createBackup(..., {forUpload:true})`) também remove `internal.sync.deviceId/hlc/folderId`; backups locais mantêm a identidade (decisão: não alterar o restauro local; ver 013). Item 3 (detectar segredos indecifráveis ao restaurar) ficou sem objeto: nenhum backup carrega mais segredos. Testes em `tests/unit/driveSecurity.test.ts`.
