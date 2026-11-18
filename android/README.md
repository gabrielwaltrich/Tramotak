# Tramotak para Android

App nativo (Kotlin, Jetpack Compose) que continua os estudos do Tramotak no celular, sincronizando com o computador
pelo Google Drive. Plano e marcos: [`docs/PLANO-ANDROID.md`](../docs/PLANO-ANDROID.md). Protocolo: [`docs/SYNC.md`](../docs/SYNC.md).

## Estado

Esqueleto do marco M2: tema, navegação inferior e o **núcleo de sincronização** (relógio lógico, leitura do log, aplicação com
resolução de conflitos), testado com os mesmos vetores do desktop (`tests/sync-vectors/`). As telas reais, o login do Google,
o banco local (Room) e o player entram nos próximos passos.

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
