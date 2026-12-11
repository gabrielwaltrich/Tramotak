# 001 — Arquivo de log reenviado com o mesmo nome faz o outro dispositivo perder operações

- **Severidade:** crítica
- **Área:** sync (desktop e Android)
- **Status:** resolvida. Nome de log único por envio (`log-<hlc>-<8 hex>.jsonl`) e cursor por id do arquivo, nos dois lados; testes em `syncHardening.test.ts` (inclui propriedade com falhas aleatórias) e `SyncHardeningTest.kt`.
- **Arquivos:** `src/main/sync/engine.ts:88-96,101-108` · `src/main/sync/driveTransport.ts:64-66` · `src/main/drive/client.ts:160-172` · `android/.../sync/SyncRunner.kt:67-72,76-82` · `android/.../sync/DriveSyncTransport.kt:62-64`

## Problema
O arquivo de log é nomeado `log-<hlc da primeira operação pendente>.jsonl` e o leitor guarda como "já lido" apenas o **nome** (`sync_cursors (device_id, file)`).
O envio é "gravar no Drive" e só depois `markSent`. Se o upload termina no Drive mas a resposta se perde (queda de rede, app fechado, timeout do `fetch`, exceção em `markSent`), as operações continuam `sent = 0`.
Na rodada seguinte, o primeiro pendente é o mesmo, então o **nome é igual**, mas o conteúdo agora tem também as operações novas. O Drive aceita dois arquivos com o mesmo nome na pasta (`upload` sempre cria; não há `files.update`).
Quem já leu o primeiro arquivo (ou lê os dois na mesma rodada, pois `seen` é consultado depois de `markSeen`) **pula o segundo por causa do nome** e nunca vê as operações novas.

## Cenário reproduzido (teste descartável fora do repositório)
1. A cria a anotação `n1`; `writeLog` grava o arquivo e lança erro ("resposta perdida").
2. A cria a anotação `n2` e sincroniza de novo → Drive tem `log-X.jsonl` (1 op) e `log-X.jsonl` (2 ops).
3. B sincroniza → B tem só `n1`. `n2` nunca chega (e não há erro algum).

O `MemoryDrive` dos testes atuais usa um `Map` por nome (sobrescreve), por isso nenhum teste vê isso.

## Impacto
Perda silenciosa e permanente de anotações, progresso, cartas e revisões no outro dispositivo. O mesmo defeito existe no Android (`SyncRunner`).

## Como corrigir
1. Tornar o nome único por envio e independente do conteúdo: `log-<hlc primeira>-<hlc última>-<seq do lote>.jsonl` ou, mais simples, incluir um sufixo aleatório (`-<8 hex>`). Atualizar a regex `^log-.+\.jsonl$` se necessário (já aceita).
2. Alternativa/complemento: antes de enviar, listar a pasta própria e, se já existir arquivo com esse nome, apagar/atualizar (`files.update`) em vez de criar outro.
3. No leitor, trocar o cursor por `(device_id, file_id)` (id do Drive) em vez de nome, ou manter o nome mas tratar duplicatas lendo todos os arquivos de mesmo nome (aplicar é idempotente).
4. Fazer o mesmo no Android (`SyncRunner.kt`, `DriveSyncTransport.kt`) e documentar a regra em `docs/SYNC.md §4`.

## Critério de aceite
- Novo teste em `tests/unit/syncEngine.test.ts` com um transporte em memória que **aceita nomes repetidos** (lista, não `Map`) e falha depois de gravar: após o reenvio, o dispositivo B recebe `n1` **e** `n2`.
- Teste equivalente no Android (`SyncRunnerTest`) com `SyncTransport` falso que lança após gravar.
- Teste de propriedade simples: enviar N lotes com falhas aleatórias entre `writeLog` e `markSent` e comparar o estado final de A e B.
