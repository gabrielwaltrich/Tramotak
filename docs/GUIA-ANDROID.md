# Guia de uso — Tramotak para Android

O Tramotak para Android leva a mesma experiência de estudos do desktop para o celular e tablet, funcionando **100% offline** e com **sincronização opcional pelo seu Google Drive** (sem servidor próprio e sem telemetria).

## Navegação

Em celulares, a barra inferior traz 5 abas (em tablets/telas largas vira barra lateral):

1. **Início:** saudação, botão rápido do **Pomodoro**, cartão de **Meta diária e sequência** (toque para abrir **Progresso**), **Continuar assistindo** (com curso e barra de progresso), **Flashcards de hoje**, **Planner de hoje** e contadores gerais.
2. **Cursos:** importe cursos de uma **pasta do aparelho** (seletor do Android, com vídeo, legendas e PDFs), **do Google Drive** (streaming e downloads offline) ou crie o **curso de exemplo**.
3. **Revisar (Flashcards FSRS-6):** crie e edite baralhos/cartas, ajuste opções FSRS (retenção de 70% a 97%, novas/dia, revisões/dia, etapas de aprendizado/reaprendizado e intervalo máximo), estude com botões ou **gestos de deslizar** (← Errei · Bom →), **desfaça** a última resposta e **importe/exporte Anki `.apkg` e `.txt`**.
4. **Estudar (Central de ferramentas):**
   - **Busca global:** pesquisa sem acentos em cursos, aulas, anotações, flashcards, questões, cadernos e mapas mentais.
   - **Planner e Planos de Estudo:** tarefas, calendário, planos automáticos por data-alvo ou minutos/dia com replanejamento automático de atrasos e lembretes.
   - **Questões e Simulados:** 5 tipos de questão (múltipla escolha, múltipla resposta, V/F, resposta curta e dissertativa), fórmulas LaTeX, simulado cronometrado com desempenho por tópico e importação/exportação em **JSON, CSV e GIFT (Moodle)**.
   - **Cadernos:** páginas em Markdown com fórmulas, links clicáveis para o ponto da aula, **caneta/stylus** com sensibilidade à pressão e exportação para **PDF**.
   - **Mapas Mentais:** editor por toque com zoom/pan, layouts **Árvore, Organograma e Radial**, cores, recolher ramos, desfazer e exportação em **PNG e JSON**.
   - **Pomodoro:** blocos de foco e pausas com notificação persistente; soma na meta diária sem duplicar tempo já medido em vídeo, PDF ou cartas.
   - **Progresso:** meta diária editável, sequência atual e recorde, mapa de atividade (16 semanas), gráfico dos últimos 30 dias e progresso por curso.
   - **Anotações:** todas as notas reunidas, busca, edição, envio para caderno e criação de flashcard.
   - **Assistente de IA:** Gemini, OpenRouter, Claude, OpenAI-compatível ou Ollama (chaves guardadas só no Android Keystore, nunca sincronizam) + transcrição na nuvem (Groq/OpenAI Whisper). Apenas o conteúdo estudado vai para a IA, nunca títulos de cursos ou arquivos.
5. **Ajustes:** aparência (5 estilos prontos, 5 temas + Sistema, 8 cores, Material You, tamanho de fonte, serifa, reduzir animações), lembrete diário de revisão, modo offline (só Wi-Fi + limpar cache), conta Google, sincronização, backup/restauração no Drive e verificação de atualizações nas Releases do GitHub.

## Aula e Leitor de PDF

- **Player de vídeo (Media3/ExoPlayer):** velocidade de 0,75× a 2×, legendas `.srt`/`.vtt`, toque duplo nas laterais para pular **±10 s**, **tela cheia**, **Picture-in-Picture (PiP)**, próxima aula automática (5 s), download offline (cursos do Drive) e anotações no ponto do vídeo (criar, editar, apagar e transformar em flashcard).
- **Leitor de PDF nativo (`PdfRenderer`):** abre aulas em PDF e anexos PDF direto no app com zoom por pinça, modo escuro invertido, grifos em 4 cores (com atalho de 1 toque para flashcard), anotações por página e conclusão automática na última página.

## Widget e Atalhos

- Adicione o **Widget Tramotak** na tela inicial do Android para ver a última aula em andamento e quantas cartas há para revisar hoje.
- Pressione e segure o ícone do Tramotak para atalhos rápidos: **Revisar flashcards** e **Continuar assistindo**.
