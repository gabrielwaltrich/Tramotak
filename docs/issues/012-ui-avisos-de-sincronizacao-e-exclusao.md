# 012 — Interface não avisa o que a sincronização/exclusão fazem nos outros dispositivos

- **Severidade:** baixa
- **Área:** UI (desktop)
- **Arquivos:** `src/renderer/src/components/DeleteCourseDialog.tsx:30-34` · `src/renderer/src/components/drive/DriveSettings.tsx:119-134` · `src/main/ipc/drive.ts:83-86` · `src/main/sync/engine.ts:43-48`

## Problema
- O diálogo "Excluir curso" não menciona que, com sincronização ligada, as anotações somem também no celular (issue 002).
- Ligar "Sincronizar com outros dispositivos" executa `sync.run()` imediatamente, e o primeiro `runSync` faz a carga inicial de **todos** os baralhos, cartas e revisões (inclusive acervos grandes do Anki) sem aviso nem estimativa. O texto promete "flashcards" no celular, que o Android ainda não entrega (issue 010/011).
- `announce` só grava `meta.json` uma vez (`driveTransport.ts:31`): renomear o dispositivo (`setNickname`) nunca chega aos outros.
- Controles de sincronização: o botão fica desabilitado por `isPending`, mas não há `aria-live` para o status/erro; o `<label>` do checkbox cobre o bloco todo (aceitável) mas a lista de dispositivos e o erro não têm `role="status"/"alert"`.

## Impacto
Decisões do usuário sem informação; apelidos errados nos pares; leitores de tela não anunciam falhas.

## Como corrigir
1. Texto do diálogo (e checkbox "também apagar nos outros dispositivos", default desligado) conforme a política da issue 002.
2. Antes de ligar a sincronização, mostrar contagem (cursos do Drive, cartas, revisões) e confirmar.
3. `announce` deve regravar `meta.json` quando o apelido mudar (nome do arquivo estável + update, ou `meta-<hlc>.json` lendo o mais novo).
4. `role="status"` na linha de última sincronização/erro.

## Critério de aceite
- Teste de componente (ou e2e Playwright) do diálogo: o texto de aviso aparece quando `sync.enabled` é verdadeiro.
- Teste do transporte: renomear o apelido atualiza o `meta.json` lido pelo par.

**Status: resolvida (parcial no que depende do sync/UI).** Avisos extraídos para `src/shared/syncNotices.ts` (testável sem DOM, `tests/unit/syncNotices.test.ts`): o diálogo de excluir avisa dos outros dispositivos quando a sincronização está ligada (curso do Drive); ligar a sincronização pede confirmação explicando a carga inicial; o texto não promete mais flashcards no celular; `role="status"/"alert"` nas linhas de status/erro. **Fora:** checkbox "também apagar nos outros dispositivos" e contagem de cursos/cartas/revisões (exigem IPC/`src/main/ipc`), e regravar `meta.json` ao renomear o apelido (`driveTransport`, em `sync/`).
