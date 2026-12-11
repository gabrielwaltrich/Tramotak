# Tramotak para Android

App nativo (Kotlin, Jetpack Compose) que continua os estudos do Tramotak no celular, sincronizando com o computador
pelo Google Drive. Plano e marcos: [`docs/PLANO-ANDROID.md`](../docs/PLANO-ANDROID.md). Protocolo: [`docs/SYNC.md`](../docs/SYNC.md).

## Estado

Marco M2 em andamento. **Funciona hoje** (testado num aparelho real, Android 16): navegação inferior, Início, Cursos (com capa
colorida e progresso), página do curso, aula com player Media3 (velocidade, retoma, anotar no ponto, concluir, favoritar),
Anotações (buscar, editar, apagar), Flashcards com **FSRS-6 idêntico ao do desktop** (`tests/srs-vectors/`) e Ajustes.
Há um **curso de exemplo** local para conhecer o app sem Drive. Cursos locais nunca entram no log de sincronização.

**Login com o Google** (AppAuth + PKCE, token cifrado no Keystore), seletor de pastas do Drive, importar como curso, streaming
no player e "Sincronizar agora" estão implementados, e **foram testados num aparelho real** (login, importar 109 aulas do Drive, streaming, sincronizar). O ID do cliente OAuth
Android está em `android/gradle.properties` (`googleAndroidClientId`); no Google Cloud o cliente precisa ter "Ativar esquema de
URI personalizado" ligado.

**Prioridade atual:** igualar o app ao desktop sem depender do Drive (ver `docs/ROADMAP-ANDROID.md` §0). Cursos de uma
**pasta do aparelho** (seletor do Android) já funcionam: importar, tocar vídeo com legenda, revalidar e excluir.

**Ainda falta:** sincronizar baralhos/cartas/revisões (hoje os flashcards ficam só no aparelho); agendamento em segundo plano
(WorkManager); capa personalizada; PDF; planner, questões, cadernos, mapas, IA e o restante do `docs/PLANO-ANDROID.md`.

## Compilar

Precisa de JDK 17, Gradle 8.10+ e do Android SDK (API 35); crie `android/local.properties` com `sdk.dir=<caminho do SDK>`. Não há Gradle wrapper no repositório.

```bash
gradle -p android testDebugUnitTest   # testes (JVM, sem aparelho)
gradle -p android assembleDebug       # APK em android/app/build/outputs/apk/debug/
```

O CI (`.github/workflows/android.yml`) faz o mesmo e guarda o APK de depuração como artefato.

## Estrutura

- `app/src/main/java/.../sync/` — `Hlc.kt` (porta de `src/shared/hlc.ts`), `Ops.kt` (formato do log), `SyncApplier.kt`.
- `app/src/main/java/.../ui/` — tema (mesmas cores de destaque do desktop).
- `app/src/test/` — testes JUnit; os vetores JSON vêm de `../tests/sync-vectors`.
