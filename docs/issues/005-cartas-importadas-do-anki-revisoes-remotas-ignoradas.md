# 005 — Cartas importadas do Anki: revisões vindas de outro dispositivo não alteram o agendamento

- **Severidade:** média
- **Área:** sync / flashcards
- **Status:** resolvida (desktop). `cards.sched_base_json` (migração 20) + `base` no `put` da carta; replay sempre a partir do base e só das revisões posteriores a `base.at`. Vetor `flashcards.json` (o Android o ignora via `requires`; ele ainda não aplica cartas).
- **Arquivos:** `src/main/sync/apply.ts:132-140` (`reps === before.n`) · `src/main/sync/apply.ts:40-52` (`replayCard`) · `src/main/db/syncTriggers.ts:165-172` (carga inicial)

## Problema
Depois de inserir a revisão remota, o agendamento só é refeito se `reps === número de revisões` da carta **antes** da inserção. Carta importada do Anki tem `reps > 0` sem linhas em `reviews` (ou, depois de uma revisão local, `reps` ≠ nº de revisões para sempre). A condição fica falsa e a revisão remota entra na tabela mas **não** muda `state/interval/due/lapses` aqui; já no outro lado (carta "nova") o replay acontece. Os dois aparelhos passam a ter agendamentos diferentes para a mesma carta, contra a promessa de "agendamento igual nos dois lados".

Reproduzido (teste descartável): carta `reps=5, state=review, interval=30` + revisão remota "errei" (rating 1) → carta continua `reps=5, lapses=0, state=review, interval=30`; `reviews` tem 1 linha.

Além disso, a carga inicial (`SYNC_SEED_SQL`) coloca **todas** as cartas/revisões do Anki no log de uma vez no primeiro sync, sem aviso (ver issue 012).

## Impacto
Cartas importadas deixam de refletir o estudo feito no celular; os dois lados divergem silenciosamente.

## Como corrigir
1. Definir no protocolo um ponto de partida de agendamento por carta: ao importar do Anki, gravar uma "revisão sintética" de base (ou campos `base_state/base_interval/base_due` na carta, enviados no `put` da carta) e fazer o replay sempre a partir dela.
2. Trocar a condição `reps === before.n` por "carta tem base conhecida" (ex.: `cards.sched_base_json`), de modo que replay seja sempre determinístico dos dois lados.
3. Documentar em `docs/SYNC.md §5` e adicionar vetor `tests/sync-vectors/` de flashcards (hoje só há notas e progresso).

## Critério de aceite
- Teste em `tests/unit/syncApply.test.ts`: carta importada (reps>0) recebe revisão remota → `lapses`/`due` mudam como no replay; e um segundo dispositivo parte do mesmo estado e chega aos mesmos valores.
- Teste de convergência: A (importada) e B (recebida pelo sync) com revisões nos dois lados terminam com o mesmo `due`.
