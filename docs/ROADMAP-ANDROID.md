# Roteiro de desenvolvimento do app Android

Documento de trabalho para continuar o app a partir do que já existe. Visão e decisões: [`PLANO-ANDROID.md`](PLANO-ANDROID.md).
Protocolo de sincronização: [`SYNC.md`](SYNC.md). Como compilar: [`../android/README.md`](../android/README.md).

Meta: **paridade com o desktop** (primeiro, sem Drive: ver §0) (ver [`GUIA-DE-USO.md`](GUIA-DE-USO.md)) mais extras de celular. A 1.0 só sai quando o marco **M3**
estiver pronto e testado em aparelho real.

## 0. Prioridade atual (decisão de 18/11/2026)

**O Google Drive e a sincronização ficam para o fim.** Agora o objetivo é **igualar o app ao do computador**, funcionando 100 % offline,
com os dados só no aparelho. Tudo que o Drive já tem (login, importar do Drive, streaming, "Sincronizar agora", segundo plano)
continua no código e funcionando, mas não recebe trabalho novo até a fase P11. Itens marcados **[S]** abaixo (sincronização) só são
feitos na P11; até lá as entidades novas nascem **locais** com UUID (já compatível com o protocolo).

Ordem de trabalho (cada item só fecha com teste unitário + conferência no emulador/aparelho):

| # | Entrega | Equivale no desktop |
|---|---|---|
| P1 ✅ | **Cursos de uma pasta do aparelho** (seletor de pasta do Android, scanner igual ao do desktop, player com arquivos locais) | Importar curso |
| P2 ✅ | **Flashcards completos:** opções do baralho (retenção, novas/dia, etapas, máximo), desfazer, estudo por gestos, importar/exportar Anki `.apkg` | Flashcards |
| P3 ✅ | **Progresso:** sessões de estudo, meta diária, sequência, mapa de atividade, últimos 30 dias | Início + Progresso |
| P4 ✅ | **Pomodoro** (notificação persistente, conta na meta com `focusCredit`) | Foco |
| P5 ✅ | **Planner:** tarefas, planos de estudo, replanejar, avisos (`AlarmManager`) | Planner |
| P6 ✅ | **Questões e simulados** (5 tipos, LaTeX, JSON/CSV/GIFT) | Questões |
| P7 ✅ | **Cadernos** (Markdown, fórmulas, caneta/stylus, exportar PDF) | Cadernos |
| P8 ✅ | **Mapas mentais** (Árvore, Organograma, Radial, exportar PNG/JSON) | Mapas mentais |
| P9 ✅ | **PDF como aula** (`PdfRenderer`, grifos 4 cores, notas por página) + busca global | Player PDF, Ctrl+K |
| P10 ✅ | **IA**, transcrição na nuvem, aparência (5 temas, 8 cores + Material You), notificações, PiP, widget, atalhos, offline | IA, Configurações |
| P11 ✅ | **Google Drive e sincronização** (flashcards + replay FSRS, sessões, grifos, tarefas, cadernos, mapas, compactação, `ownedByMe` e backup/restauração no Drive) | Google Drive |

Os marcos M2–M6 abaixo continuam valendo como lista detalhada de tarefas; leia-os nessa ordem de prioridade.

## 1. Onde estamos (verificado em aparelho real, Android 16)

| Área | Estado |
|---|---|
| Login Google (AppAuth + PKCE), token cifrado no Keystore | pronto |
| Seletor de pastas do Drive e importação como curso | pronto |
| Streaming do Drive (Media3, token renovado por requisição) | pronto (vídeo); PDF e outros anexos não |
| Progresso, anotações e conclusão | pronto e sincronizando com o desktop (testado nos dois sentidos) |
| Início, Cursos, Curso, Aula, Anotações, Ajustes | telas básicas |
| Flashcards com FSRS-6 (vetores iguais ao desktop) | pronto, **só local** |
| Sincronização "Sincronizar agora" | pronta; **sem** execução em segundo plano |
| Cursos de uma pasta do aparelho (P1) | pronto: importar, tocar vídeo/legenda, revalidar; testado no emulador |
| Testes | 84 unitários (Robolectric + vetores compartilhados: sync, flashcards FSRS, scan, SRS) + `lintDebug` + `assembleDebug` |

### Problemas conhecidos
- [x] ~~Ordem das aulas~~ — conferido no banco do aparelho: módulos e aulas estão na ordem certa (pastas sem mídia, como "01. Como passar
      nas provas", não aparecem porque não têm aulas). Não era bug.
- [x] **PDF/texto listado como aula:** agora aparece marcado como "Documento" e abre pelo Drive ("Abrir no Drive"). O leitor próprio entra no M4.
- [ ] **"Continuar assistindo"** só considera vídeos tocados (decisão: vale como está; reavaliar com as sessões de estudo no M3).
- [x] **"Anotar em 0:14"** agora atualiza ao vivo.
- [x] **Excluir curso:** opção "apagar também nas anotações dos outros aparelhos".
- [ ] **Sessões de estudo do desktop** (`study_session`): ver M3.
- [x] **Banco com migração:** versão 2 (`MIGRATION_1_2`, coluna `coverPath`), com teste. Toda mudança de esquema nova exige `Migration` + teste.
- [x] Título longo da barra com reticências. [ ] Tablets/paisagem: M6.

## 2. Regras de trabalho

1. **Cada funcionalidade tem os mesmos números do desktop.** Algoritmos (FSRS, agenda, simulados) são portados com **vetores de teste
   compartilhados** em `tests/<nome>-vectors/` lidos por vitest e por JUnit (como `sync-vectors` e `srs-vectors`).
2. **Chaves naturais iguais nos dois lados** (curso = `gdrive:<id>`; aula = curso + caminho relativo; resto = UUID). Nunca ids inteiros
   do banco na sincronização.
3. **Nada sincroniza sem entrada em `docs/SYNC.md`:** entidade, chave, regra de conflito e vetor. Cursos só locais nunca sincronizam.
4. **Offline primeiro:** toda tela funciona sem rede com o que já está no aparelho; erros do Drive viram mensagem, nunca fechamento.
5. **Teste no aparelho antes de dizer "pronto"** (login real, Drive real). Unitário não pega falhas de Keystore, rede e Compose.
6. **Privacidade:** sem telemetria; chaves de IA só no Keystore e **não** sincronizam; `allowBackup` continua falso.
7. PRs/commits pequenos, um por item de checklist, em português, com a issue ou o item deste arquivo citado.

## 3. Marcos e tarefas

Legenda: **[S]** envolve sincronização (atualizar `SYNC.md` + desktop + vetor) · **[D]** depende de decisão do usuário.

### M2 — fechar o essencial ✅ (falta apenas keystore/OAuth de release do dono)
- [x] Corrigir os "Problemas conhecidos" acima (`parkCourse`, rotação `rememberSaveable`, `imePadding`, O(1) em `Course`, banco v3 `MIGRATION_2_3`).
- [x] **Sincronização em segundo plano** (WorkManager): periódica (≥ 15 min, só com rede) + ao abrir o app + ao sair de uma aula.
- [x] **Capa personalizada do curso** (só neste aparelho, não sincroniza) e remover capa.
- [x] **Legendas** `.srt`/`.vtt` do curso no player e seletor de faixa.
- [x] **Próxima aula automática** com contagem regressiva; retomar de onde parou ao abrir a aula.
- [x] Anotação com **horário clicável** em qualquer lista; teclado não cobre o campo (`imePadding`); editar anotação e criar flashcard dentro da aula.
- [x] Revalidar a pasta do curso (local e Drive).
- [x] Login: tela de erro amigável, "Sair" limpa tokens e dados sensíveis de sync, trata revogação (`invalid_grant`).
- [x] Verificação de versão nas Releases do GitHub (`UpdateChecker`); [ ] Release assinada: keystore própria [D] e cliente OAuth Android para ela [D].

### M3 — estudo diário completo ✅ (código concluído; falta teste de 1 semana em aparelho físico pelo dono)
- [x] **Flashcards sincronizados** [S]: `deck`, `card` (com `base`), `review` (união imutável + replay FSRS determinístico), passando `tests/sync-vectors/flashcards.json` no Android (`APPLIERS_VERSION = 2`).
- [x] Opções de baralho completas: retenção 70–97%, novas/revisões por dia, etapas aprendizado/reaprendizado, intervalo máximo.
- [x] Estudo por **gestos** (deslizar ← Errei / Bom →) e **desfazer** última resposta.
- [x] **Anki**: importar e exportar `.apkg` (esquema 11) e `.txt`/`.tsv`.
- [x] **Sessões de estudo** [S]: vídeo, flashcards, PDF, simulados e Pomodoro → **Início/Progresso** reais (meta diária, sequência, mapa de atividade 16 semanas, últimos 30 dias, progresso por curso).
- [x] **Planner** [S]: tarefas, calendário, planos de estudo (data-alvo e ritmo), replanejamento automático.
- [x] **Notificações**: revisão diária e tarefas (`AlarmManager` + `ReminderReceiver`, toque abre a aba certa).
- [x] **Picture-in-picture**, tela cheia e toque duplo para pular ±10 s.
- [x] **Widget** na tela inicial ("Continuar assistindo" + cartas do dia) e atalhos do launcher.
- [x] Tema: 5 temas, 8 cores, 5 estilos prontos + Material You + tamanho de fonte, serifa e animações reduzidas.
- [ ] **Teste em aparelho real** do fluxo completo, com o desktop, por 1 semana de uso (depende do dono).

### M4 — questões, PDF, cadernos, mapas ✅
- [x] **PDF como aula**: leitor nativo (`PdfRenderer`), zoom por pinça, modo escuro invertido, grifos em 4 cores, anotações por página e conclusão na última página.
- [x] **Questões e simulados**: 5 tipos, LaTeX, simulado cronometrado, desempenho por tópico, importar/exportar JSON, CSV e GIFT.
- [x] **Cadernos**: Markdown, fórmulas, links clicáveis `#/lesson/...`, caneta/stylus com pressão, exportar PDF.
- [x] **Mapas mentais**: editor por toque, layouts Árvore/Organograma/Radial, cores, recolher ramos, desfazer, exportar PNG/JSON.
- [x] Busca global sem acentos em cursos, aulas, anotações, cartas, questões, cadernos e mapas.

### M5 — IA, foco, offline ✅
- [x] **IA** (gerar cards/questões/resumos, chat/perguntas, revisão rápida): Gemini, OpenRouter, Claude, OpenAI-compatível e Ollama; chaves só no Keystore, nunca sincronizam; só envia conteúdo.
- [x] **Transcrição** na nuvem (Groq/OpenAI Whisper).
- [x] **Pomodoro** com notificação persistente (`PomodoroService`); soma na meta sem duplicar (`focusCredit`).
- [x] **Offline por curso:** baixar aulas do Drive (só Wi-Fi por padrão), gerenciar espaço e limpar cache.
- [x] Formatos sem suporte (AVI/WMV/FLV/MPG): aviso claro sugerindo converter no computador.
- [x] Backup/restauração do banco para o Drive (`Tramotak Backups`, rotação de `deviceId` ao restaurar).

### M6 — acabamento ✅ (código concluído)
- [x] Navegação adaptativa (`NavigationRail` em tablets/telas ≥ 600 dp), rotação preservando pilha (`rememberSaveable`), `O(1)` na lista de aulas.
- [x] Guia de uso do app ([`docs/GUIA-ANDROID.md`](GUIA-ANDROID.md)), introdução guiada (`OnboardingDialog`) e curso de exemplo local.
- [x] Verificação de atualizações nas Releases (`UpdateChecker`), compactação de snapshots no Android (`> 50` logs) e filtro `ownedByMe`.
- [ ] Teste manual com TalkBack + assinatura final de release com keystore própria [D].

## 4. Mapa desktop → Android (o que ainda falta ligar)

| Entidade (SYNC.md) | Desktop | Android |
|---|---|---|
| `lesson_progress` | envia/aplica | envia/aplica |
| `note` | envia/aplica | envia/aplica |
| `deck`, `card` | envia/aplica | envia/aplica (com `base`) |
| `review` | envia/aplica (união) | envia/aplica (união + replay FSRS) |
| `study_session` | envia/aplica (união) | envia/aplica (união) |
| `pdf_highlight`, `task`, `notebook`, `notebook_page`, `mindmap`, `setting` | ver `SYNC.md` | aplica (Android P11) |
| demais (`ai_chat`, `course_chat`, `question*`, `study_plan`…) | ver `SYNC.md` | guardadas em `sync_deferred` |

Entidade desconhecida/não suportada no Android é guardada em `sync_deferred` e aplicada quando o applier existir (já implementado;
ao ligar um applier novo, subir `APPLIERS_VERSION` para reler o histórico).

## 5. Como começar uma tarefa

1. Ler a seção do desktop equivalente (`src/main/...`, `src/shared/...`) e o trecho de `SYNC.md`.
2. Se há algoritmo/regra: gerar o **vetor** pelo código TypeScript (veja `tests/srs-vectors/fsrs.json`, gerado com esbuild + Electron
   como Node, fuso UTC) e portar para Kotlin com o teste comparando.
3. Entidade Room + `Migration` + DAO + repositório (escrita e registro de operação **na mesma transação**, como `Repository.save`).
4. Tela em `ui/screens/`; estado com `Flow`/`collectAsState`; nada de trabalho pesado na thread principal.
5. `gradle -p android testDebugUnitTest assembleDebug` e **instalar no aparelho** (`adb install -r`); conferir `adb logcat -b crash`.
6. Atualizar este arquivo (marcar o item), `android/README.md` e, se mudou o protocolo, `SYNC.md` + o desktop.

Ambiente: `. ~/android-dev/env.sh`; desktop e vitest usam o Electron como Node (ver memória do projeto).

## 6. Pendências que dependem de você
- Keystore de release e cliente OAuth Android para o SHA-1 dela (o atual usa a chave de depuração).
- Versão mínima do Android (hoje 8.0 / API 26).
- Decidir: capa personalizada viaja pelo Drive ou fica local; Anki no M3 ou M5; publicar na Play Store ou só APK nas Releases.
- Aparelhos para teste (celular e, se possível, tablet).
- Verificação do app no Google (só necessária se for distribuir para outras pessoas; uso pessoal funciona em "teste").
