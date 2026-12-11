# 004 — Um arquivo ilegível de outro dispositivo bloqueia toda a sincronização; Drive sem retry/backoff/timeout

- **Severidade:** alta
- **Área:** sync / Drive client (desktop e Android)
- **Status:** resolvida (parte do motor). Erro em um arquivo de par não aborta a rodada nem o envio; vira `failed`/`warnings` e é tentado de novo (desktop e Android); leitura com concorrência 4. Retry/backoff/timeout do `DriveClient`/`DriveApi` ficam com a outra sessão.
- **Arquivos:** `src/main/sync/engine.ts:86-97,101-108` · `src/main/drive/client.ts:64-73` · `android/.../drive/DriveApi.kt:71-77` · `android/.../sync/SyncRunner.kt:67-72`

## Problema
1. Em `runSync`, qualquer exceção em `readLog` (403/404 de um arquivo, 429, 5xx, arquivo apagado entre a listagem e a leitura) interrompe a rodada **antes da fase de envio**. Um único arquivo problemático de um par impede também o envio das mudanças locais, para sempre (o arquivo ruim continua na listagem). Reproduzido: com `readLog` lançando, `sync_log` fica com 1 pendente e `runSync` rejeita.
2. `DriveClient.request` só tenta de novo em 401. Não há retry com backoff para 429/403 `rateLimitExceeded`/5xx, nem `Retry-After`, nem timeout de `fetch` (uma conexão pendurada trava `SyncController.running` e o backup, pois a Promise nunca resolve). Na primeira sincronização (centenas de arquivos) o limite de taxa é provável.
3. No Android, `UrlConnectionHttp` tem timeout, mas também não tem retry.

## Impacto
Sincronização parada sem saída para o usuário; mudanças locais nunca saem; app "travado" em "sincronizando".

## Como corrigir
1. Separar as fases: erro de leitura de um arquivo/par é registrado (`sync_cursors` com `failed`/contador) e a rodada **continua**; a fase de envio sempre roda. Reportar "N arquivos não puderam ser lidos" em `SyncSummary`/`status().error`.
2. Em `DriveClient.request` (e `DriveApi.send`): `AbortSignal.timeout` (ex.: 30 s metadados, mais para mídia); retry exponencial com jitter (até 5 tentativas) para 429, 500-504 e 403 de `rateLimitExceeded/userRateLimitExceeded`, respeitando `Retry-After`.
3. Ler os arquivos dos pares com concorrência limitada (3-4), sem violar a ordem de aplicação (aplicar em ordem de nome depois de baixar).

## Critério de aceite
- Teste do motor: transporte cujo `readLog` falha para um arquivo → `runSync` envia as pendências, `pulled` conta os outros arquivos e `error`/aviso menciona o arquivo.
- Teste do `DriveClient` com `fetch` simulado: 429 → 429 → 200 resulta em sucesso; timeout vira erro em português em vez de ficar pendurado.

## Resolução
**Status: parcialmente resolvida (parte do cliente do Drive).** `DriveClient.request` agora tem timeout por tentativa (30 s até os cabeçalhos; 120 s em uploads), retry exponencial com jitter (até 5 tentativas) para 429, 500-504, 403 `rateLimitExceeded/userRateLimitExceeded` e falhas de rede/timeout, respeitando `Retry-After`, e erros em português. Assinatura de `request` compatível. Testes em `tests/unit/driveClient.test.ts`. **Pendente (outra sessão):** separar fases no motor (`readLog` falho não pode abortar o envio), concorrência de leitura e o retry no Android.
