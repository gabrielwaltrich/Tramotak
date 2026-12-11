# 003 — Relógio lógico (HLC) aceita carimbos no futuro: um dispositivo com a hora errada "envenena" todos

- **Severidade:** alta
- **Área:** sync (desktop e Android)
- **Status:** resolvida. `HLC_MAX_DRIFT_MS` = 24 h: `observe` e o applier recusam carimbo no futuro/malformado (contado em `rejected`, vira aviso); relógio persistido envenenado é descartado. Vetor `hardening.json` nos dois lados + `hlc.test.ts`/`HlcTest.kt`.
- **Arquivos:** `src/shared/hlc.ts:57-65` (`observe`) · `src/main/sync/apply.ts:197` · `android/.../sync/Hlc.kt:45-54` · `android/.../sync/SyncApplier.kt:35`

## Problema
`observe(remote)` adota `max(agora, último, remoto.ms)` sem limite. Qualquer operação com `ms` absurdo (relógio do celular em 2099, pasta compartilhada maliciosa, arquivo corrompido com 13 dígitos válidos) faz o relógio local saltar para lá, é **persistido** (`sync.hlc`) e todo carimbo local futuro fica acima dele. Resultado: o que esse dispositivo editar "vence" para sempre e o relógio nunca volta.

## Reproduzido (teste descartável)
`applyRemoteOps` com `hlc: '9999999999999-0000-bbbb'` → o relógio fica em `9999999999999-0002-…` e a próxima anotação local recebe esse prefixo.

## Impacto
Conflitos resolvidos errado de forma permanente; o dispositivo com hora certa passa a perder todas as disputas contra o `put` do dispositivo errado (ou vice-versa); impossível "consertar" sem apagar `sync.hlc` e o log.

## Como corrigir
1. Em `observe` (desktop e Android), limitar o salto: se `r.ms > agora + DRIFT_MAX` (ex.: 24 h), **rejeitar** o carimbo (não adiantar o relógio). No `applyRemoteOps`/`SyncApplier`, tratar a operação como inválida (ignorar e contar em `summary`), com aviso na UI ("o relógio do dispositivo X está errado").
2. Mesmo limite para operações com `hlc` malformado (`parseHlc` nulo hoje passa por `compareHlc` como texto).
3. Adicionar os mesmos casos aos vetores `tests/sync-vectors/` (valem para os dois lados).

## Critério de aceite
- `tests/unit/hlc.test.ts`: `observe('9999999999999-0000-bbbb')` com `now` normal **não** muda `current()` (ou lança/rejeita).
- Vetor compartilhado `future-clock` nos dois lados: operação 1 ano no futuro é ignorada e uma edição local posterior ainda vence a anterior.
- `HlcTest.kt` equivalente.
