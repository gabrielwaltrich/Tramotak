# Plano: app Android + sincronização pelo Google Drive

Estado: **decidido** (Kotlin nativo, antes da 1.0, paridade com o desktop, APK direto). Protocolo em `docs/SYNC.md`. Pré-requisito já pronto: Drive conectado no desktop, cursos que moram
no Drive e backup na nuvem (ver `docs/GOOGLE-DRIVE.md`).

## Objetivo

Estudar no celular continuando de onde parou no computador, e vice-versa:

- ver a biblioteca de cursos que estão no Drive e **assistir em streaming**;
- progresso, anotações com horário e favoritos **sincronizados**;
- **revisar flashcards** (FSRS) no celular, com as revisões voltando para o computador;
- tarefas do dia (somente leitura na primeira versão).

**Decisão:** o app final tem as mesmas telas e opções do desktop, mais extras pensados para o celular. Entrega em marcos
(ver "Marcos"), cada um com APK utilizável. Limite inerente: cursos que estão só numa pasta do computador não existem no
celular (sem Drive, não há de onde tocar); a conversão com FFmpeg e a transcrição local (Whisper) são adaptadas (abaixo).

## Decisões de desenho

### 1. Como os dois lados se falam: log de operações por dispositivo no Drive

Copiar o banco inteiro (como o backup) não serve: o último que grava apaga o trabalho do outro. Em vez disso, cada
dispositivo escreve **um arquivo próprio de mudanças** e lê os dos outros.

- Pasta `Tramotak Sync` com um arquivo `<id-do-dispositivo>.jsonl` por dispositivo (só acrescenta linhas; compactado de vez
  em quando num *snapshot*).
- Cada linha é uma operação: `{ id, device, ts, entity, key, op, data }`.
- Ao sincronizar: baixa os arquivos dos outros dispositivos desde a última posição lida, aplica, envia as próprias
  operações novas.
- **Detalhe do Google que desenha tudo isso:** o escopo `drive.file` só enxerga arquivos criados *pelo próprio app*, e o
  desktop e o Android são "apps" diferentes (clientes OAuth diferentes). Então cada lado **escreve só no seu arquivo**
  (`drive.file`) e **lê os dos outros** com `drive.readonly`. Isso casa com o log por dispositivo e evita conflito de escrita.

### 2. O que sincroniza e como resolve conflito

| Dado | Chave natural | Regra |
|---|---|---|
| Cursos do Drive (lista) | id da pasta no Drive | desktop publica; celular só lê |
| Progresso da aula (posição, concluída, favorita) | curso + caminho da aula | o mais recente vence; "concluída" só desfaz de forma explícita |
| Anotações | UUID novo | o mais recente vence; apagar vira marca de exclusão (*tombstone*) |
| Flashcards (cartas e baralhos) | UUID novo | o mais recente vence |
| Revisões de flashcards | UUID da revisão | **união** dos eventos; o estado FSRS da carta é recalculado reaplicando as revisões em ordem |
| Tarefas do dia | UUID | celular só lê (v1) |

### 3. O que muda no desktop

- Migração: `sync_id` (UUID) e `updated_at` nas tabelas sincronizadas + tabela de exclusões + `device_id`.
- Módulo `src/main/sync/` com: registro de mudanças (por *triggers* no SQLite, para não esquecer nenhum ponto de escrita),
  motor de sincronização (baixar, aplicar em transação, enviar), *snapshot* e compactação.
- Aviso e estado em Configurações → Google Drive ("Sincronizar com o celular", última sincronização, dispositivos vistos).
- Testes: dois bancos em memória trocando logs (convergência, conflito, exclusão, reaplicar o mesmo log sem duplicar).

### 4. App Android

- **Kotlin + Jetpack Compose** (nativo), Media3/ExoPlayer para o vídeo, Room (SQLite), WorkManager para sincronizar em segundo
  plano. Escolhido por causa do streaming do Drive com cabeçalho de autorização, notificação de mídia e economia de bateria;
  reaproveitar a interface web do desktop (Capacitor) renderia menos código, mas o vídeo do Drive fica pior.
- Login: Google Identity (Credential Manager + `AuthorizationClient`) no **mesmo projeto do Google Cloud**, com um cliente
  OAuth do tipo Android (nome do pacote + SHA-1). Escopos: `drive.readonly` e `drive.file`.
- FSRS-6 em Kotlin: portar o `src/shared/srs.ts` com os mesmos vetores de teste do desktop (as agendas têm de bater).
- Código em `android/` neste repositório (mesma licença GPL-3.0), com CI de Gradle gerando o APK.
- Distribuição: APK assinado nas Releases do GitHub (instalação manual) primeiro; Play Store depois, se fizer sentido.

### 5. Telas da primeira versão

Entrar com Google → **Cursos** (capas, progresso) → **Curso** (módulos e aulas) → **Player** (retoma, velocidade, legenda,
anotar no ponto atual) → **Anotações** → **Revisar flashcards** → **Ajustes** (conta, sincronizar agora, apagar cache).

## Fases

| Fase | Entrega | Onde |
|---|---|---|
| 0 | Especificação do protocolo (`docs/SYNC.md`) e vetores de teste compartilhados | repo |
| 1 | Sincronização no desktop: UUIDs, log de mudanças, motor, interface, testes de convergência | desktop |
| 2 | Android: projeto, login, biblioteca de cursos do Drive, sincronização lendo/escrevendo | android |
| 3 | Android: player em streaming com progresso e anotações | android |
| 4 | Android: revisão de flashcards (FSRS) | android |
| 5 | Acabamento, APK assinado, guia, testes em aparelhos reais | android |

Recomendação de ordem: **lançar a 1.0 já com Drive e capas** e tratar o Android como a linha **1.1+**, começando pela fase 1
(que também serve para outro computador). Cada fase fecha com testes e uma pré-versão.

## Riscos

- **Cota e limites do Google:** o download de arquivos muito acessados pode ser bloqueado temporariamente; o celular precisa
  tratar o erro e tentar depois.
- **Escopo `drive.readonly` é restrito:** para uso pessoal funciona com o app "Em produção" sem verificação (só com aviso de
  app não verificado); para publicar para outras pessoas na Play Store exigiria verificação do Google.
- **Formatos de vídeo:** o ExoPlayer toca HEVC no Android, mas não AVI/WMV; o celular avisa em vez de converter.
- **Relógios diferentes:** "o mais recente vence" depende da hora do aparelho; usar a hora do Drive como referência quando
  possível e tolerar pequenas diferenças.
- **Esforço:** é um segundo produto (outra linguagem, outro ciclo de release). Estimativa honesta: fase 1 é de tamanho médio;
  fases 2 a 5 juntas são o grosso do trabalho.

## Perguntas para você decidir

1. O Android entra **depois da 1.0** (recomendado) ou antes?
2. Nativo em Kotlin (recomendado) ou aproveitar a interface web com Capacitor?
3. A primeira versão do celular é **só estudar** (assistir, anotar, revisar) como acima, ou já precisa criar/editar mais coisas?
4. Distribuição: **APK nas Releases** primeiro (recomendado) ou direto Play Store?


## Decisões tomadas

- Android **antes da 1.0**: a 1.0 só sai quando o app Android atingir o marco 3 (abaixo) e passar em aparelho real.
- **Kotlin nativo** (Compose, Media3, Room, WorkManager).
- **Paridade** com o desktop, mais extras para Android.
- Distribuição por **APK assinado nas Releases do GitHub** (o app verifica novas versões nas Releases, como o desktop).

## Paridade: tela por tela

| Desktop | Android |
|---|---|
| Início, Progresso, metas, sequência | igual; **widget** na tela inicial com "continuar assistindo" e cartas do dia |
| Cursos (Drive), capas, excluir | igual; importar pasta do Drive pelo seletor; capa do celular (câmera/galeria) |
| Player (retoma, velocidade, legendas, anotar no ponto) | ExoPlayer; **picture-in-picture** nativo (substitui a janela flutuante), controles na notificação, áudio em segundo plano, gestos de tocar duas vezes para pular |
| PDF como aula (grifos, anotações por página) | leitor com `PdfRenderer`/PDFium, grifos e notas; modo escuro |
| Anotações | igual, com ditado por voz como extra |
| Flashcards (FSRS, Anki .apkg) | igual; **notificação de revisão do dia**; estudo por gestos (deslizar) |
| Questões, simulados, GIFT/CSV/JSON | igual |
| Cadernos (Markdown, fórmulas, caneta) | igual; **caneta/stylus** nativa (melhor que no desktop em tablets) |
| Mapas mentais | editor por toque; exporta PNG/JSON |
| Planner, planos de estudo, avisos | igual; notificações exatas pelo `AlarmManager` |
| IA (gerar cards/questões/resumos, chat do curso) | igual, usando as mesmas chaves (campo cifrado no Keystore; chaves **não** sincronizam, cada aparelho informa a sua) |
| Pomodoro | igual; contador em notificação persistente |
| Transcrição | Groq/OpenAI-compatível na nuvem; Whisper local fica fora (peso e bateria); transcrições do desktop podem ser baixadas como arquivo (versão futura) |
| Conversão de vídeo (FFmpeg) | não; avisa o formato e sugere converter no computador |
| Backup (pasta, Drive) e restauração | backup no Drive igual; a **sincronização** substitui a necessidade de restaurar entre aparelhos |
| Aparência (temas, cores) | mesmos 5 temas e 8 cores + tema dinâmico do Android (Material You) |
| Acessibilidade | TalkBack testado, contraste verificado como no desktop |

Extras só do celular: modo offline por curso (baixar aulas escolhidas para o aparelho), economia de dados (só Wi-Fi para baixar),
widget, notificações, PiP, áudio em segundo plano, atalhos do launcher ("Revisar cartas", "Continuar").

## Marcos (substituem as "fases" iniciais)

| Marco | Entrega | APK utilizável? |
|---|---|---|
| M0 | `docs/SYNC.md` aprovado e vetores de teste compartilhados | não |
| M1 | **Sincronização no desktop** (fases 1 a 3 do SYNC.md): progresso, anotações, flashcards, revisões — **feito** | não |
| M2 | App Android: login, biblioteca do Drive, player com progresso e anotações sincronizados — **em andamento** (esqueleto e núcleo de sync prontos; veja `android/README.md`) | sim (assistir e anotar) |
| M3 | + flashcards FSRS, Início/Progresso, planner, notificações, PiP, widget | sim (estudo diário completo) → **desbloqueia a 1.0** |
| M4 | + questões/simulados, PDF, cadernos, mapas mentais | sim |
| M5 | + IA, Pomodoro, transcrição na nuvem, offline por curso, Anki | sim |
| M6 | Acabamento: acessibilidade, desempenho, bateria, guia, APK assinado e atualização automática | sim (final) |

## Estrutura do repositório

- `android/` (Gradle multi-módulo: `app`, `core-db`, `core-sync`, `core-srs`, `feature-*`), licença GPL-3.0.
- `tests/sync-vectors/` compartilhado entre `vitest` (desktop) e JUnit (Android).
- CI: job `android` (Gradle build + testes unitários + APK debug em PR; APK assinado nas tags).
- Assinatura do APK: chave guardada fora do repositório (segredo do GitHub Actions); **você** precisa gerar e guardar a keystore.

## O que depende de você

- Criar o cliente OAuth do tipo **Android** no mesmo projeto do Google Cloud (nome do pacote + SHA-1 da keystore).
- Gerar e guardar a keystore de assinatura do APK (perdê-la impede atualizar o app instalado).
- Aparelhos reais para testar (e dizer qual versão mínima do Android quer suportar; sugestão: Android 8.0, API 26).
