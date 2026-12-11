# 016 — Operações adiadas que nunca poderão ser aplicadas ficam eternamente em `sync_deferred`

- **Severidade:** baixa
- **Área:** sync
- **Status:** resolvida (desktop; Android parcial). `del` de baralho/carta limpa dependentes adiados e dependente tardio é descartado; `status().waitingByCourse` + `discardWaiting`. Android: consulta direta por `(e,k)` e mesma limpeza em `RawSync`. A UI para descartar (IPC/renderer) não foi ligada.
- **Arquivos:** `src/main/sync/apply.ts:131,166-186,206-226` · `src/main/sync/controller.ts:31-32` · `android/.../data/RoomSync.kt:19-22`

## Problema
`review` de uma carta que **foi apagada** em outro dispositivo (ou nunca existirá aqui), `note`/`lesson_progress` de um curso que o usuário nunca vai importar, e `card` de um baralho apagado viram `deferred` e ficam para sempre. `status().waiting` mostra "N itens esperam o curso ser importado" sem como resolver ou descartar. `retryDeferred` re-parseia e reaplica **todas** a cada rodada (4 passadas), e no Android `defer` lê toda a tabela e procura linearmente.

## Impacto
Contador de "aguardando" que nunca zera; custo crescente por rodada; confusão do usuário.

## Como corrigir
1. Ao aplicar `del` de carta/baralho, também apagar de `sync_deferred` as revisões/cartas dependentes (já temos a chave: `d.card`/`d.deck`).
2. Agrupar o contador por curso na UI ("espera o curso X") e permitir "descartar".
3. Android: consulta direta por `(e,k)` (`@Query` com `WHERE e=:e AND k=:k`) em vez de carregar tudo.

## Critério de aceite
- Teste: revisão adiada de uma carta cujo `del` chega depois → `sync_deferred` fica vazio.
- Teste: `waiting` agrupado por curso aparece em `status()`.
