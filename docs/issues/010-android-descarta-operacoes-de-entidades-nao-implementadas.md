# 010 — Android descarta (e marca como lidas) operações de baralhos, cartas, revisões e sessões

- **Severidade:** média
- **Área:** Android / sync
- **Status:** resolvida. Android guarda deck/card/review/study_session em `sync_deferred` sem aplicar (`del` só vira versão) e `APPLIERS_VERSION` zera os cursores quando sobe. Sem entidades/DAOs novos: consultas SQL diretas em `RawSync` (RoomSync.kt).
- **Arquivos:** `android/.../sync/SyncApplier.kt:48` · `android/.../data/RoomSync.kt:28-50` · `android/.../sync/SyncRunner.kt:67-72`

## Problema
Só existem appliers para `note` e `lesson_progress`. Operações de `deck`, `card`, `review`, `study_session` caem em `appliers[op.e] ?: return Result.STALE` — não são guardadas em lugar nenhum — e o arquivo é marcado como lido (`markSeen`). Quando o marco M3 implementar flashcards, todo o histórico anterior já terá sido ignorado e nunca será relido (o cursor é por nome de arquivo).

O desktop trata isso como "entidade de protocolo mais novo: ignorada" (teste `syncApply`), o que está certo para entidades desconhecidas, mas aqui a entidade é **conhecida e ainda não suportada**.

## Impacto
Ao lançar flashcards no Android, o baralho começará vazio/inconsistente e as revisões antigas não aparecerão; só um reset manual dos cursores resolveria.

## Como corrigir
1. Guardar operações de entidades conhecidas e ainda não suportadas em `sync_deferred` (ou tabela `sync_unapplied`), sem aplicar.
2. Ao introduzir cada applier, rodar `retryDeferred` (já existe) para consumi-las.
3. Alternativa mínima: guardar `schemaVersion` dos appliers em `kv` e **zerar `sync_cursor`** quando um applier novo é habilitado (aplicação é idempotente).

## Critério de aceite
- Teste: aplicar `deck`/`card`/`review` no Android sem applier → ficam em `sync_deferred`; após registrar o applier e chamar `retryDeferred`, estão aplicadas.
- Teste de migração: aumentar `appliersVersion` zera os cursores.
