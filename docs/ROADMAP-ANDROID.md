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
| P2 | **Flashcards completos:** opções do baralho (retenção, novas/dia, etapas, máximo), desfazer, estudo por gestos, importar/exportar Anki `.apkg` | Flashcards |
| P3 | **Progresso:** sessões de estudo, meta diária, sequência, mapa de atividade, últimos 30 dias | Início + Progresso |
| P4 | **Pomodoro** (notificação persistente, conta na meta) | Foco |
| P5 | **Planner:** tarefas, planos de estudo, replanejar, avisos | Planner |
| P6 | **Questões e simulados** (5 tipos, LaTeX, JSON/CSV/GIFT) | Questões |
| P7 | **Cadernos** (Markdown, fórmulas, caneta) | Cadernos |
| P8 | **Mapas mentais** | Mapas mentais |
| P9 | **PDF como aula** (grifos, notas por página) + busca global | Player PDF, Ctrl+K |
| P10 | **IA**, transcrição na nuvem, aparência (5 temas, 8 cores), notificações, PiP, widget, offline | IA, Configurações |
| P11 | **Google Drive e sincronização** (retomar M2/M3 marcados [S]: flashcards, sessões, planner… sincronizando) | Google Drive |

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
| Testes | 64 unitários (Robolectric + vetores compartilhados com o desktop) |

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

### M2 — fechar o essencial (em andamento)
- [ ] Corrigir os "Problemas conhecidos" acima.
- [x] **Sincronização em segundo plano** (WorkManager): periódica (≥ 15 min, só com rede) + ao abrir o app + ao sair de uma aula.
      Respeitar `SyncGate`. Indicador de última sincronização e erros em Ajustes.
- [x] **Capa personalizada do curso** (só neste aparelho, não sincroniza) (galeria/câmera) e remover capa; igual ao desktop. [S] (campo `cover` no `course`, decidir se a
      imagem viaja pelo Drive ou fica local — hoje o desktop a guarda local).
- [x] **Legendas** `.srt`/`.vtt` do curso no player (assets `subtitle` já importados) e seletor de faixa.
- [x] **Próxima aula automática** com contagem regressiva; retomar de onde parou ao abrir a aula.
- [ ] Anotação com **horário clicável** em qualquer lista; teclado não cobre o campo; editar anotação dentro da aula.
- [x] Revalidar a pasta do curso (acha aulas novas sem perder progresso), como no desktop.
- [ ] Login: tela de erro amigável, "Sair" limpa dados sensíveis, tratar revogação (já trata `invalid_grant`).
- [ ] Release: keystore própria [D], cliente OAuth Android para ela [D], APK assinado no CI nas tags, verificação de versão nas Releases.

### M3 — estudo diário completo (**desbloqueia a 1.0**)
- [ ] **Flashcards sincronizados** [S]: `deck`, `card`, `review` (união imutável), recálculo do agendamento a partir de `base` +
      revisões posteriores (`SYNC.md` §6 e `tests/sync-vectors/flashcards.json`, que já traz `"requires": "flashcards"`). Passar o vetor no
      Android. Migrar os baralhos locais atuais (UUIDs já são compatíveis).
- [ ] Opções de baralho: retenção desejada, novas/revisões por dia, etapas, intervalo máximo (hoje só os limites diários existem).
- [ ] Estudo por **gestos** (deslizar) e teclado de volume opcional; desfazer última resposta.
- [ ] **Anki**: importar/exportar `.apkg` (pode ficar para M5; decidir).
- [ ] **Sessões de estudo** [S]: gravar tempo estudado (vídeo e cartas) e aplicar `study_session` vindo do desktop → **Início/Progresso**
      reais: meta diária de minutos, sequência de dias, mapa de atividade, últimos 30 dias, progresso por curso.
- [ ] **Planner** [S]: tarefas do dia (leitura primeiro; depois criar/concluir), planos de estudo (uma tarefa por dia), replanejar.
- [ ] **Notificações**: revisão do dia e blocos de estudo (`AlarmManager` exato, permissão `POST_NOTIFICATIONS` e `SCHEDULE_EXACT_ALARM`),
      toque abre a tela certa.
- [ ] **Picture-in-picture**, áudio em segundo plano e controles na notificação de mídia (`MediaSession`); toque duplo para pular ±10 s.
- [ ] **Widget** na tela inicial: "continuar assistindo" e cartas do dia; atalhos do launcher ("Revisar cartas", "Continuar").
- [ ] Tema: os 5 temas e 8 cores de destaque do desktop + Material You; tamanho de fonte e animações reduzidas.
- [ ] **Teste em aparelho real** do fluxo completo, com o desktop, por 1 semana de uso.

### M4 — questões, PDF, cadernos, mapas
- [ ] **PDF como aula**: leitor (`PdfRenderer`), zoom, busca, grifos em 4 cores e anotações por página [S] (`note.page`/`asset` já existem
      na entidade); conclui na última página; modo escuro.
- [ ] **Questões e simulados** [S]: 5 tipos, LaTeX, simulado cronometrado, desempenho por tópico, importar/exportar JSON, CSV, GIFT.
- [ ] **Cadernos** [S]: Markdown, fórmulas, links para aulas (com horário), caneta/stylus com pressão, exportar PDF.
- [ ] **Mapas mentais** [S]: editor por toque, layouts (árvore, organograma, radial), cores, anexos; exportar PNG/JSON.
- [ ] Busca global (equivalente ao `Ctrl+K`): cursos, aulas, anotações, cartas, questões, cadernos, mapas.

### M5 — IA, foco, offline
- [ ] **IA** (gerar cards/questões/resumos, chat do curso, revisão rápida ao concluir): mesmos provedores do desktop; **chaves só no
      Keystore**, cada aparelho informa a sua; a IA recebe só o conteúdo, nunca título/curso/nome de arquivo.
- [ ] **Transcrição** na nuvem (Groq/OpenAI-compatível); transcrições do desktop baixáveis (versão futura).
- [ ] **Pomodoro** com contador em notificação persistente; conta na meta diária sem duplicar o que o app já mediu.
- [ ] **Offline por curso:** baixar aulas escolhidas (Media3 `DownloadManager`), só Wi-Fi por padrão, gerenciar espaço, apagar cache.
- [ ] Formatos sem suporte (AVI/WMV…): avisar e sugerir converter no computador (sem FFmpeg no celular).
- [ ] Backup/restauração do banco para o Drive (igual ao do desktop, em pasta própria).

### M6 — acabamento
- [ ] Acessibilidade: TalkBack testado, contraste, alvos de toque ≥ 48 dp, rótulos de ícones.
- [ ] Desempenho e bateria: listas grandes (curso com 1000+ aulas), leitura do Drive com paginação e cache, sync incremental.
- [ ] Tablets e dobráveis: layouts adaptativos (lista + detalhe).
- [ ] Guia de uso do app (`docs/GUIA-ANDROID.md`), tela de introdução e curso de exemplo (já existe local).
- [ ] Atualização automática pelas Releases, política de privacidade, ícone e splash definitivos.

## 4. Mapa desktop → Android (o que ainda falta ligar)

| Entidade (SYNC.md) | Desktop | Android |
|---|---|---|
| `lesson_progress` | envia/aplica | envia/aplica |
| `note` | envia/aplica | envia/aplica |
| `deck`, `card` | envia/aplica | **falta** (M3) |
| `review` | envia/aplica (união) | **falta** (M3) |
| `study_session` | envia/aplica (união) | **falta** (M3) |
| `lesson_review` | envia/aplica | **falta** (M3) |
| planner/tarefas, planos | ver `SYNC.md` | **falta** (M3) |
| questões, cadernos, mapas | ver `SYNC.md` | **falta** (M4) |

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
