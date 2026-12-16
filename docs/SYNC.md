# Protocolo de sincronização (desktop ↔ Android)

Estado: **especificação para implementar** (fase 0 de `docs/PLANO-ANDROID.md`). Desktop e Android guardam tudo num SQLite
local e trocam *mudanças* pelo Google Drive. Nenhum servidor nosso.

## 1. Princípios

1. **Offline primeiro:** cada dispositivo funciona sozinho; sincronizar só troca mudanças.
2. **Cada dispositivo escreve só no seu arquivo** (limite do escopo `drive.file`: um app não enxerga o que o outro criou;
   leitura dos arquivos alheios é por `drive.readonly`). Sem edição concorrente do mesmo arquivo.
3. **Convergência:** aplicar as mesmas operações, em qualquer ordem e mais de uma vez, leva ao mesmo estado.
4. **Dados do usuário, não do ambiente:** não sincronizam caminhos locais, cache, conversões, índices de busca, chaves de API
   nem a fila de tarefas em segundo plano (ver §6).

## 2. Identidade

- `device_id`: UUID v4 gerado na primeira execução, guardado em `settings` (nunca muda).
- Toda linha sincronizável ganha `sync_id TEXT UNIQUE` (128 bits aleatórios em hexadecimal, 32 caracteres) e `updated_hlc TEXT`.
- Relações entre linhas viajam por `sync_id`, nunca por id inteiro.
- **Curso:** a chave é a pasta do Drive (`gdrive:<id>`). Cursos só locais não sincronizam (o celular não tem os arquivos); a
  lista deles não é publicada.
- **Aula:** `(chave do curso, caminho relativo)`. Anexo: `(aula, caminho relativo)`.

## 3. Relógio

Relógio lógico híbrido (HLC): `<ms físico>-<contador>-<device_id curto>`, comparado como texto. Cada operação recebida
adianta o relógio local, então mudanças feitas "depois" de ver outras sempre ordenam depois, mesmo com a hora do aparelho
errada. Desempate determinístico pelo `device_id`.

**Limite de adiantamento:** um carimbo recebido com `ms` mais de **24 h** à frente do relógio local (ou malformado) é
**recusado**: a operação é ignorada e contada ("N operações ignoradas"), e o relógio **não** salta. Um relógio guardado
(`sync.hlc`) acima desse limite é descartado ao iniciar. Vale igual nos dois lados (`HLC_MAX_DRIFT_MS`); vetores
`tests/sync-vectors/hardening.json`.

## 4. Operações e arquivos

Pasta `Tramotak Sync` (criada por cada dispositivo na raiz do seu Drive, com o nome `Tramotak Sync · <8 primeiros caracteres do device_id>`; o apelido fica só no `meta.json`):

- `log-<hlc da primeira operação>-<8 hex aleatórios>.jsonl` — um arquivo **novo por envio**, nunca sobrescrito. O sufixo
  aleatório garante nome único: um reenvio depois de uma resposta perdida jamais repete o nome de outro arquivo.
- `snapshot-<hlc>-<8 hex>.jsonl` — estado completo (a última operação de cada `(e,k)`), gerado pelo dono da pasta quando ela
  passa de 50 `log-*`. A primeira linha é `{"snapshot":1,"dev":…,"covers":[nomes dos logs que ele substitui]}`; as demais são
  operações com `dev` = dono. Depois de gravá-lo, o dono apaga os logs cobertos e o snapshot anterior.
- `meta.json` — `{ device_id, apelido, versao_do_protocolo, versao_do_app, ultimo_log, ultimo_snapshot }`.

Cada linha de log:

```json
{"hlc":"1763500000000-0003-a1b2","dev":"a1b2…","e":"note","k":"<sync_id>","op":"put","d":{…}}
```

- `op`: `put` (cria ou substitui a linha inteira) ou `del` (marca de exclusão; guardada por 90 dias).
- Resolução: **por linha, a maior `hlc` vence.** `del` vence `put` mais antigo; um `put` mais novo "ressuscita".
- Exceções por entidade na §5 (união de eventos, máximo, etc.).

Leitura: para cada outra pasta `Tramotak Sync · *` do próprio usuário, lê `meta.json` e os arquivos ainda não lidos. O
cursor (`sync_cursors(device_id, file)`) guarda o **id do arquivo no Drive** (não o nome: o Drive aceita nomes repetidos) e
só avança depois de aplicar (transação). Só o **snapshot mais novo** de cada par vale: ele é lido primeiro e os logs que
`covers` lista não precisam ser baixados; os demais logs são lidos em ordem de nome (baixados com até 4 em paralelo, aplicados
em ordem). Cursor de arquivo que sumiu da pasta é apagado. Erro ao ler **um** arquivo é registrado ("N arquivos não puderam
ser lidos"), o arquivo é tentado na rodada seguinte e **a rodada continua** (as outras pastas e o envio acontecem sempre).
Escrita: cada envio cria um arquivo novo (no Drive não há *append*; arquivos já enviados nunca mudam).

Limites de quem lê (um arquivo de outro dispositivo nunca é confiável): arquivo > 32 MB é ignorado sem baixar (usa o `size`
da listagem); no máximo 256 MB por rodada (o resto fica para a próxima); no máximo 250 mil operações por arquivo; linha
cujo `dev` ≠ `meta.device` da pasta é descartada; `meta.json` precisa ter `device` (32 hex) e `protocol` inteiro em 1..1000.
Só são aceitas pastas **do próprio usuário** (`ownedByMe`): pasta compartilhada por terceiros não é um dispositivo.

## 5. Entidades

| `e` | Origem (tabela) | Regra de conflito |
|---|---|---|
| `course` | `courses` (só Drive) | desktop publica; título/descrição/estrutura: maior `hlc`; capa: `put` à parte |
| `lesson_progress` | `lesson_progress` | linha inteira: maior `hlc` (quem desmarca "concluída" espera que isso valha nos dois lados) |
| `note` | `notes` | maior `hlc` |
| `pdf_highlight` | `pdf_highlights` | maior `hlc` |
| `deck`, `card` | `decks`, `cards` | conteúdo (frente/verso/opções): maior `hlc`. **Agendamento (estado FSRS) não viaja como campo**: é recalculado das revisões, a partir do `base` da carta (abaixo). `options` do baralho é normalizado ao aplicar |
| `review` | `reviews` | **união** por `sync_id` (imutável); ao aplicar, **sempre** refaz o agendamento da carta (base + revisões posteriores a ele, em ordem) |
| `task`, `study_plan`, `plan_lesson` | `tasks`, `study_plans`, `plan_lessons` | maior `hlc` |
| `lesson_review` | `lesson_reviews` | maior `hlc` |
| `question_bank`, `question` | `question_banks`, `questions` | maior `hlc` |
| `exam`, `attempt`, `attempt_answer` | `exams`, `attempts`, `attempt_answers` | tentativas são imutáveis depois de enviadas: união |
| `notebook`, `notebook_page` | `notebooks`, `notebook_pages` | maior `hlc` por página (o texto inteiro; v1 sem fusão de texto) |
| `mindmap` | `mindmaps` | maior `hlc` (documento inteiro) |
| `study_session` | `study_sessions` | **união** (imutável); alimenta metas e progresso |
| `setting` | meta diária, Pomodoro, revisão, aparência (lista fixa, **sem** chaves e caminhos) | maior `hlc` |
| `ai_chat`, `course_chat` | conversas | maior `hlc` |

**Ponto de partida do agendamento (`base`).** Carta normal começa "nova" e o estado é a repetição das revisões. Carta cujo
`reps` as revisões não explicam (importada de pacote, reiniciada) ganha `cards.sched_base_json` (migração 20), gravado no
início de cada rodada ou antes de uma revisão remota entrar, e o `put` da carta passa a levar
`d.base = {state, step, interval, due, reps, lapses, last, stability, difficulty, at}`, onde `at` é o `reviewed_at` mais
recente das revisões que o estado já inclui. Todos os lados repetem **só as revisões com `reviewed_at > base.at`**, ordenadas
por `(reviewed_at, sync_id)`, partindo de `base` (ou de carta nova se não houver). Reiniciar a carta apaga o `base` local
(um novo é gravado no próximo sync). Vetor: `tests/sync-vectors/flashcards.json`. O Android ainda não aplica cartas
(§8): guarda as operações (`sync_deferred`) e o vetor traz `"requires": "flashcards"`.

**Exclusões.** `del` vence `put` mais antigo. "Sair da biblioteca deste aparelho" **não é exclusão**: excluir um curso ou uma
aula que sumiu na revalidação **não** registra `del` das anotações; a última versão das anotações/progresso daquele curso
vai para `sync_deferred` e volta sozinha quando o curso é importado de novo (o mesmo carimbo vale de novo nas adiadas). A
revalidação de curso do Drive com qualquer pasta ilegível ou limite estourado é **abortada sem tocar no banco**. Anotação
apagada de propósito pelo usuário continua gerando `del`. Um `del` de baralho/carta apaga das adiadas as cartas/revisões
que dependiam dele, e uma dependente que chega depois da exclusão é descartada (nunca fica esperando).

Não sincronizam: `lessons`/`modules`/`lesson_assets` (reconstruídos pelo scan do Drive de cada lado), `transcripts` (grandes;
cada lado transcreve ou recebe como arquivo opcional numa versão futura), `course_chunks`, `chunk_sources`, `search_index`,
`remote_files`, `converted_*`, segredos.

## 6. Como o desktop registra as mudanças

- Migração: `sync_id`/`updated_hlc` nas tabelas da §5, tabela `sync_log(seq, e, k, op, hlc, d)` de operações ainda não enviadas,
  `sync_tombstones`, `sync_cursors`.
- **Gatilhos (triggers) do SQLite** em INSERT/UPDATE/DELETE de cada tabela sincronizável gravam em `sync_log`; assim nenhum ponto
  de escrita do app esquece de registrar. Ao *aplicar* mudanças vindas de fora o gatilho é desligado (flag em tabela temporária)
  para não ecoar de volta.
- Para a linha sair do banco como um JSON (`d`), cada entidade tem um par `toOp(row)` / `applyOp(op)` em `src/main/sync/entities/`.
- O Android implementa o **mesmo contrato** com Room; os vetores de teste (`tests/sync-vectors/*.json`: sequências de
  operações e o estado esperado) são compartilhados e rodam nos dois lados.

## 7. Falhas e segurança

- **Entidade conhecida mas ainda não suportada** (Android: `deck`, `card`, `review`, `study_session`) é guardada em
  `sync_deferred` sem aplicar e entra quando o applier existir (`retryDeferred`); subir `APPLIERS_VERSION` zera os cursores
  para reler o histórico (aplicar é idempotente). Entidade **desconhecida** (protocolo mais novo) é ignorada.
- **Restaurar backup:** o backup traz `sync.deviceId`/pasta do aparelho de origem. Ao restaurar, o banco vira um dispositivo
  **novo** (id novo, pasta nova, cursores zerados, todo o estado marcado `sent = 0`). A pasta antiga passa a ser lida como a de
  qualquer outro dispositivo, o que devolve as edições feitas depois do backup e permite clonar para outro computador.
- Operações desconhecidas (versão nova do protocolo) são guardadas e ignoradas, não descartadas; `meta.versao_do_protocolo`
  maior que a suportada pausa a sincronização com aviso "atualize o app".
- Download interrompido: o cursor só avança depois de aplicar com sucesso (transação).
- Token expirado/revogado: sincronização para com mensagem clara, nunca apaga dados locais.
- Exclusão remota de uma pasta de sync: o dispositivo recria o seu log a partir do estado local (um `snapshot` completo).
- `sync_log` guarda o conteúdo (`d`) só até o envio nas entidades imutáveis (`review`, `study_session`): depois fica só o
  carimbo, e snapshots/reenvios reconstroem o conteúdo das tabelas próprias.
- Operações adiadas: contador agrupado por curso no `status()` (`waitingByCourse`) e opção de descartar um curso que nunca
  será importado.
- Nada sai do Drive da própria pessoa; o conteúdo dos logs não é cifrado além do que o Google já faz (decisão a rever: opção
  de senha para cifrar os logs).

## 8. Estado da implementação (desktop e Android)

Feito no desktop: relógio, migrações, gatilhos, aplicação com conflitos e *replay* de revisões, motor de rodada (`runSync`), transporte pelo
Drive, painel em Configurações → Google Drive, vetores compartilhados. Entidades sincronizadas: anotações, progresso, baralhos, cartas, revisões e sessões de estudo, com compactação (`snapshot-*`).

Feito no Android (`APPLIERS_VERSION = 2`): anotações, progresso, baralhos, cartas (com `base`), revisões (união + replay FSRS idêntico ao desktop, passando `tests/sync-vectors/flashcards.json`), sessões de estudo, grifos de PDF, tarefas, cadernos, mapas mentais e configurações seguras, além de compactação de snapshots (`> 50` logs), filtro `ownedByMe` e backup/restauração no Drive com rotação de `deviceId`.

## 9. Fases de implementação (desktop)

1. HLC, `device_id`, migração e tabelas de controle (+ testes).
2. `toOp/applyOp` das entidades de estudo (progresso, notas, flashcards e revisões) + motor aplicar/enviar sobre uma "pasta
   falsa" (testes de convergência entre dois bancos).
3. Transporte pelo Drive (pasta, arquivos, cursor, compactação) + interface em Configurações.
4. Demais entidades (planner, questões, cadernos, mapas, configurações, conversas).
