# 019 — CI do Android não roda quando o contrato compartilhado muda e não valida o que importa

- **Severidade:** baixa
- **Área:** CI
- **Arquivos:** `.github/workflows/android.yml:4-8,22-28` · `.github/workflows/ci.yml`

## Problema
- `paths:` do workflow Android inclui `tests/sync-vectors/**` mas **não** `tests/scan-vectors/**`, `src/shared/hlc.ts`, `src/main/sync/**`, `src/main/db/syncTriggers.ts` nem `docs/SYNC.md`. Uma mudança do formato do log no desktop não executa os testes do Android — o contrato "idêntico nos dois lados" pode quebrar sem aviso. O CI do desktop, por sua vez, não roda nada do Android.
- Sem cache do Gradle explícito além do `setup-gradle`; sem `lint`/`detekt`/`ktlint`; sem `./gradlew` wrapper (versão do Gradle fixada no workflow e fora do repositório).
- O APK de depuração é publicado como artefato sem `ANDROID_CLIENT_ID` e sem checagem do manifesto mesclado.

## Impacto
Divergências de contrato desktop↔Android detectadas tarde.

## Como corrigir
1. Estender `paths:` do `android.yml` com os caminhos acima (ou rodar sempre).
2. Incluir um job "contrato" no CI do desktop que execute `tests/unit/syncVectors.test.ts` e `scanVectors.test.ts` e verifique que os arquivos JSON de vetores são os mesmos que o Android consome (hash).
3. Adicionar `gradle lintDebug` e o wrapper do Gradle ao repositório.

## Critério de aceite
- PR que altera apenas `src/shared/hlc.ts` dispara o workflow Android (verificável em `gh run list`).
- Job de contrato falha se `tests/scan-vectors/courses.json` mudar sem os testes do Android rodarem.

**Status: resolvida.** `android.yml` dispara também por `tests/scan-vectors/**`, `src/shared/hlc.ts`, `src/main/sync/**`, `syncTriggers.ts` e `docs/SYNC.md`; usa o wrapper do Gradle (`android/gradlew`, 8.10.2, versionado) e roda `lintDebug`. `ci.yml` ganhou o job "contrato" (vitest dos dois vetores + `sha256sum` contra `android/contract.sha256`; regrave com `scripts/update-contract-hash.sh` ao mudar vetores — o arquivo fica em `android/`, então o workflow do Android roda junto). Fora: detekt/ktlint, checagem do manifesto mesclado e `ANDROID_CLIENT_ID` no APK (dependem do login da 011).
