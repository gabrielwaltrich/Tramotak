# 008 — Sem compactação nem poda: log do Drive, `sync_log` e `sync_cursors` crescem para sempre; primeira leitura é sequencial

- **Severidade:** média
- **Área:** sync
- **Status:** resolvida (desktop; Android parcial). Snapshot/compactação (`snapshot-*`, >50 logs), leitura de snapshot + logs recentes, `d` nulo em revisões/sessões enviadas, limites de tamanho/volume, poda de cursores e downloads em paralelo. Android lê snapshots e respeita os limites, mas não escreve snapshot nem apaga logs (a `DriveApi.kt` não tem `remove` e é de outra sessão).
- **Arquivos:** `src/main/sync/engine.ts:73-96,101-108` · `src/main/sync/state.ts:92-96` (`markSent`) · `src/main/db/syncTriggers.ts` (`sync_log`) · `docs/SYNC.md:51` (compactação prometida)

## Problema
- Cada rodada com mudanças cria um novo arquivo `log-*.jsonl` na pasta do dispositivo. Progresso do vídeo muda a cada poucos segundos e a sincronização roda a cada 5 min (`index.ts:389`): são centenas de arquivos por semana. Nenhum é jamais apagado ou compactado, apesar de `docs/SYNC.md` prever compactação.
- Um dispositivo novo (ou após restaurar backup) baixa **todos** os arquivos de todos os pares, um por vez, sem concorrência, e guarda um registro em `sync_cursors` por arquivo.
- Linhas `sent = 1` ficam eternamente em `sync_log` (são a "versão" de cada linha) com o JSON completo `d`; o teste "o que já foi enviado sai do log" só verifica `pending`. Cada revisão de flashcard duplica seus dados no banco (e no backup) e no log do Drive.
- A listagem da pasta (`client.files`) a cada `announce` e a cada par cresce com o número de arquivos.

## Impacto
Primeira sincronização cada vez mais lenta (milhares de requisições), estouro de cota de requisições do Drive, banco inchado e custo de armazenamento sem benefício.

## Como corrigir
1. Implementar a compactação do `SYNC.md`: periodicamente (ex.: > 50 arquivos ou > 7 dias) o dono da pasta grava `snapshot-<hlc>.jsonl` com o estado atual de cada `(e,k)` (última operação) e apaga os `log-*` já cobertos por ele; leitores aplicam o snapshot mais novo e só os logs posteriores. Definir no protocolo como o leitor decide que um log está "coberto" (hlc do snapshot).
2. Guardar em `sync_log` só `hlc/op` para linhas imutáveis já enviadas (revisões, sessões) — o `d` pode ser nulo depois de `sent = 1`.
3. Baixar logs de pares com concorrência limitada.
4. Proteger o leitor: limite de tamanho por arquivo e de total por rodada com continuação na próxima.

## Critério de aceite
- Teste do motor: 200 rodadas com uma mudança de progresso cada → a pasta do dispositivo tem ≤ N arquivos depois da compactação; um dispositivo novo converge para o mesmo estado lendo só snapshot + logs recentes.
- Teste: após `markSent`, linha de revisão não mantém `d`.
