# Tramotak para Android

App nativo (Kotlin, Jetpack Compose, Room, Media3, WorkManager) com paridade completa ao desktop, funcionando 100% offline e com sincronização/backup opcionais pelo Google Drive.
Guia de uso: [`docs/GUIA-ANDROID.md`](../docs/GUIA-ANDROID.md). Roteiro: [`docs/ROADMAP-ANDROID.md`](../docs/ROADMAP-ANDROID.md). Protocolo: [`docs/SYNC.md`](../docs/SYNC.md).

## Estado

Todas as entregas **P1–P11** e os marcos de código **M2–M6** estão implementados e cobertos por **84 testes unitários** (Robolectric + vetores compartilhados com o desktop, incluindo `flashcards.json` com replay FSRS, `scan-vectors` e `srs-vectors`) + `lintDebug` limpo + APK de depuração gerado no CI:

- **Cursos locais (P1) e do Drive:** seletor de pasta do aparelho (SAF), seletor do Drive, capas personalizadas, revalidação, filtro de aulas, streaming Media3, legendas `.srt`/`.vtt`, toque duplo ±10 s, tela cheia, **Picture-in-Picture (PiP)**, download offline por curso (só Wi-Fi por padrão) e aviso de formatos sem suporte (AVI/WMV).
- **Flashcards FSRS-6 (P2):** opções completas por baralho (retenção 70–97%, novas/dia, revisões/dia, etapas de aprendizado/reaprendizado, intervalo máximo), edição de cartas, origem clicável, **desfazer** resposta, estudo por gestos (← Errei · Bom →) e **importar/exportar Anki `.apkg` e `.txt`**.
- **Progresso (P3) e Pomodoro (P4):** registro automático de sessões (vídeo, PDF, cartas, simulados, Pomodoro com `focusCredit`), meta diária, sequência, mapa de atividade (16 semanas), gráfico de 30 dias e serviço em primeiro plano com notificação persistente.
- **Planner e Planos de Estudo (P5):** tarefas, calendário, planos por data-alvo ou ritmo/dia com replanejamento automático de atrasos e lembretes (`AlarmManager`).
- **Questões e Simulados (P6):** 5 tipos, LaTeX, simulado cronometrado, desempenho por tópico, importar/exportar **JSON, CSV e GIFT (Moodle)**.
- **Cadernos (P7) e Mapas Mentais (P8):** Markdown, links clicáveis `#/lesson/...`, caneta/stylus com pressão, exportar PDF; editor de mapas mentais com layouts Árvore/Organograma/Radial e exportar PNG/JSON.
- **PDF nativo e Busca Global (P9):** leitor `PdfRenderer` (aulas e anexos PDF, zoom, modo escuro, grifos em 4 cores, notas por página, conclui na última página) e busca global sem acentos em todas as entidades.
- **IA, Aparência, Widget e Acabamento (P10):** provedores Gemini/OpenRouter/Claude/OpenAI/Ollama com chaves cifradas no Keystore (nunca sincronizam), transcrição na nuvem (Groq/OpenAI Whisper), 5 temas × 8 cores + Material You + 5 estilos prontos + serifa + densidade, layout adaptativo (`NavigationRail` em tablets), Widget na tela inicial, atalhos do launcher, onboarding inicial e verificação de atualizações nas Releases.
- **Sincronização completa e Backup no Drive (P11):** anotações, progresso, baralhos, cartas (com `base`), revisões (união + replay FSRS), sessões, grifos, tarefas, cadernos, mapas e configurações seguras; compactação de snapshots (>50 logs), filtro `ownedByMe`, `parkCourse` ao remover curso e backup/restauração do banco no Drive com rotação de `deviceId`.

## Compilar

Precisa de JDK 17 e Android SDK (API 35); configure `sdk.dir=<caminho do SDK>` em `android/local.properties`. O Gradle Wrapper (`./android/gradlew`) está no repositório.

```bash
./android/gradlew -p android testDebugUnitTest   # testes unitários (JVM + Robolectric + vetores)
./android/gradlew -p android lintDebug           # Android Lint
./android/gradlew -p android assembleDebug       # APK em android/app/build/outputs/apk/debug/
```

O CI (`.github/workflows/android.yml`) executa os três passos e publica o APK de depuração como artefato.
