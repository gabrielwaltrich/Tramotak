# 002 — Excluir curso (ou reler pasta do Drive com listagem parcial) apaga as anotações em todos os dispositivos

- **Severidade:** crítica
- **Área:** sync / banco / Drive
- **Status:** resolvida (desktop; Android parcial). `deleteCourse`/aulas removidas na revalidação não geram `del` e guardam anotações/progresso em `sync_deferred` (voltam ao reimportar); revalidação do Drive aborta se a leitura foi incompleta (`unreadable`). Pendente: no Android o helper `RawSync.parkCourse` existe e está testado, mas `Repository.deleteCourse` (arquivo de outra sessão) precisa chamá-lo antes de apagar; também não foi feita a pergunta de UI (item 4 do 'como corrigir').
- **Arquivos:** `src/main/db/syncTriggers.ts:93-95,113-115,125-127` · `src/main/db/courses.ts:285-287,361-367` · `src/main/ipc/courses.ts:126-133` · `src/main/drive/tree.ts:36-43,52-55` · `src/renderer/src/components/DeleteCourseDialog.tsx:30-34` · `android/.../data/Daos.kt` (`deleteCourse`)

## Problema
`notes` tem `ON DELETE CASCADE` de `lessons`, e `lessons` de `courses`. O gatilho `sync_note_ad` registra uma operação `del` para cada anotação removida **por cascata**, sem distinguir "o usuário apagou a anotação" de "a aula saiu da biblioteca deste aparelho". Dois caminhos disparam isso:

1. **Excluir curso** (`deleteCourse`): o diálogo diz "O progresso e as anotações deste curso serão apagados", mas não diz que, com a sincronização ligada, **o celular e qualquer outro dispositivo também perdem as anotações**. O progresso sobrevive no log, mas é apagado localmente e **não volta** ao reimportar (o cursor já marcou os arquivos como lidos; `retryDeferred` só tenta operações adiadas).
2. **Revalidar curso do Drive** (`coursesRevalidate`): `readDriveTree` transforma falha ao listar uma subpasta (`depth > 0`) em apenas um aviso `unreadable`, e também corta pastas além de `MAX_FOLDERS/MAX_DEPTH`. `revalidateCourse` então apaga as aulas "que sumiram" (`deleteLesson`), e a cascata gera `del` das anotações. Um erro 403/429/5xx momentâneo numa subpasta, ou renomear/mover um arquivo no Drive, apaga anotações no desktop **e no celular**.

Também há divergência: o `deleteCourse` do Android não registra `del` (só apaga localmente), então o mesmo gesto tem efeitos diferentes por plataforma.

## Reproduzido (teste descartável)
Curso `gdrive:` com uma anotação → `deleteCourse(db, 1)` → `sync_log` contém `{e:'note', op:'del', sent:0}`.

## Impacto
Perda de dados do usuário em todos os aparelhos a partir de uma ação rotineira ou de uma falha transitória de rede/cota.

## Como corrigir
1. Em `revalidateCourse`/`deleteCourse` (e em qualquer remoção por cascata de aula), executar dentro de `withoutSyncLog` as exclusões que representam "sair da biblioteca", ou mover a decisão para o gatilho: só registrar `del` de nota quando o gatilho disparar com a aula ainda existente (por exemplo, apagar notas explicitamente por código de UI, não por cascata).
2. No `readDriveTree`, **abortar** a revalidação (erro, sem tocar no banco) se houve qualquer pasta ilegível ou limite estourado; só permitir remoção de aulas quando a varredura for completa. Mostrar o aviso ao usuário.
3. Para aulas que somem na revalidação, preferir "aula indisponível" (manter linha + anotações) a apagar; ou exigir confirmação mostrando quantas anotações serão afetadas.
4. Ao excluir um curso do Drive, perguntar se as anotações também devem ser apagadas nos outros dispositivos; por padrão, não propagar.
5. Garantir que, ao reimportar um curso, o progresso e as anotações já recebidos sejam reaplicados (reaplicar a partir de `sync_log` para as aulas novas, ou marcar as operações como adiadas em vez de perdê-las).
6. Alinhar o Android: mesmo comportamento definido acima.

## Critério de aceite
- Teste unitário: curso `gdrive:` com anotações → `deleteCourse` → `sync_log` **não** tem `del` das anotações (ou só tem após confirmação explícita).
- Teste: `revalidateCourse` com scan que omite uma aula por falha de listagem → lança/não altera aulas nem notas; `sync_log` sem `del`.
- Teste: excluir e reimportar o curso restaura progresso e anotações recebidos do outro dispositivo.
- Teste Android equivalente para `deleteCourse`.
