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

## 4. Operações e arquivos

Pasta `Tramotak Sync` (criada por cada dispositivo na raiz do seu Drive, com o nome `Tramotak Sync · <apelido do aparelho>`):

- `log-000001.jsonl`, `log-000002.jsonl`… — só acrescenta linhas; roda para um novo arquivo a cada ~2 MB.
- `snapshot.json.gz` — estado completo até uma posição, gerado de vez em quando para um aparelho novo começar rápido.
- `meta.json` — `{ device_id, apelido, versao_do_protocolo, versao_do_app, ultimo_log, ultimo_snapshot }`.

Cada linha de log:

```json
{"hlc":"1763500000000-0003-a1b2","dev":"a1b2…","e":"note","k":"<sync_id>","op":"put","d":{…}}
```

- `op`: `put` (cria ou substitui a linha inteira) ou `del` (marca de exclusão; guardada por 90 dias).
- Resolução: **por linha, a maior `hlc` vence.** `del` vence `put` mais antigo; um `put` mais novo "ressuscita".
- Exceções por entidade na §5 (união de eventos, máximo, etc.).

Leitura: para cada outra pasta `Tramotak Sync · *` visível, lê `meta.json`, compara com o cursor guardado
(`sync_cursors(device_id, arquivo, byte)`), baixa só o que falta (Range) e aplica **em uma transação**.
Escrita: cada envio cria um arquivo novo `log-<hlc da primeira operação>.jsonl` (no Drive não há *append* e arquivos já
enviados nunca mudam). O cursor de quem lê é só a lista de nomes já aplicados. A compactação dos arquivos pequenos e o
*snapshot* ficam para depois.

## 5. Entidades

| `e` | Origem (tabela) | Regra de conflito |
|---|---|---|
| `course` | `courses` (só Drive) | desktop publica; título/descrição/estrutura: maior `hlc`; capa: `put` à parte |
| `lesson_progress` | `lesson_progress` | linha inteira: maior `hlc` (quem desmarca "concluída" espera que isso valha nos dois lados) |
| `note` | `notes` | maior `hlc` |
| `pdf_highlight` | `pdf_highlights` | maior `hlc` |
| `deck`, `card` | `decks`, `cards` | conteúdo (frente/verso/opções): maior `hlc`. **Agendamento (estado FSRS) não viaja como campo**: é recalculado das revisões |
| `review` | `reviews` | **união** por `sync_id` (imutável); ao aplicar, reaplica as revisões da carta em ordem e atualiza o estado |
| `task`, `study_plan`, `plan_lesson` | `tasks`, `study_plans`, `plan_lessons` | maior `hlc` |
| `lesson_review` | `lesson_reviews` | maior `hlc` |
| `question_bank`, `question` | `question_banks`, `questions` | maior `hlc` |
| `exam`, `attempt`, `attempt_answer` | `exams`, `attempts`, `attempt_answers` | tentativas são imutáveis depois de enviadas: união |
| `notebook`, `notebook_page` | `notebooks`, `notebook_pages` | maior `hlc` por página (o texto inteiro; v1 sem fusão de texto) |
| `mindmap` | `mindmaps` | maior `hlc` (documento inteiro) |
| `study_session` | `study_sessions` | **união** (imutável); alimenta metas e progresso |
| `setting` | meta diária, Pomodoro, revisão, aparência (lista fixa, **sem** chaves e caminhos) | maior `hlc` |
| `ai_chat`, `course_chat` | conversas | maior `hlc` |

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

- Operações desconhecidas (versão nova do protocolo) são guardadas e ignoradas, não descartadas; `meta.versao_do_protocolo`
  maior que a suportada pausa a sincronização com aviso "atualize o app".
- Download interrompido: o cursor só avança depois de aplicar com sucesso (transação).
- Token expirado/revogado: sincronização para com mensagem clara, nunca apaga dados locais.
- Exclusão remota de uma pasta de sync: o dispositivo recria o seu log a partir do estado local (um `snapshot` completo).
- Nada sai do Drive da própria pessoa; o conteúdo dos logs não é cifrado além do que o Google já faz (decisão a rever: opção
  de senha para cifrar os logs).

## 8. Estado da implementação (desktop)

Feito: relógio, migrações, gatilhos, aplicação com conflitos e *replay* de revisões, motor de rodada (`runSync`), transporte pelo
Drive, painel em Configurações → Google Drive, vetores compartilhados. Entidades já sincronizadas: anotações, progresso,
baralhos, cartas, revisões e sessões de estudo. Faltam as demais (§5) e a compactação.

## 9. Fases de implementação (desktop)

1. HLC, `device_id`, migração e tabelas de controle (+ testes).
2. `toOp/applyOp` das entidades de estudo (progresso, notas, flashcards e revisões) + motor aplicar/enviar sobre uma "pasta
   falsa" (testes de convergência entre dois bancos).
3. Transporte pelo Drive (pasta, arquivos, cursor, compactação) + interface em Configurações.
4. Demais entidades (planner, questões, cadernos, mapas, configurações, conversas).
