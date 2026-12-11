# 011 — Android: login, armazenamento de token, agendamento e exclusão mútua do sync ainda não existem

- **Severidade:** média
- **Área:** Android
- **Arquivos:** `android/app/build.gradle.kts:20-27` · `android/app/src/main/AndroidManifest.xml` · `android/.../MainActivity.kt` · `android/.../sync/SyncRunner.kt` · `docs/PLANO-ANDROID.md` (M2)

## Problema
- A dependência `appauth` e o placeholder `appAuthRedirectScheme` existem, mas **nenhum código** usa `AuthorizationService`/`TokenProvider` real; `GOOGLE_CLIENT_ID` vem vazio em builds sem a variável (o esquema de redirect vira `unset`, e o login "fica desligado"). Não há onde guardar o `refresh_token`: quando for implementado, precisa de proteção (Keystore + `EncryptedSharedPreferences`/DataStore com Tink), não de `SharedPreferences` em claro.
- `MainActivity` só mostra "(em construção)" nas 5 abas. Faltam as partes de M2 prometidas: biblioteca do Drive, player (Media3 está nas dependências sem uso), progresso e anotações na UI. O texto do desktop ("Sincronizar com outros dispositivos (celular Android)… flashcards") promete mais do que o Android entrega.
- Não há agendamento (WorkManager) nem `ConnectivityManager` checks; `SyncRunner.run()` não tem mutex: duas execuções simultâneas (manual + periódica) leem os mesmos pendentes e gravam dois arquivos (agravado pela issue 001).
- Manifest: `exported="true"` só no launcher (correto); falta confirmar que o `RedirectUriReceiverActivity` do AppAuth entra mesclado com o esquema certo (teste de manifesto mesclado) e `networkSecurityConfig` com `cleartextTrafficPermitted=false`.
- `allowBackup=false` está certo (evita vazar o banco), mas falta `dataExtractionRules` (Android 12+) para `device-transfer`.

## Impacto
Hoje o app Android não consegue autenticar nem sincronizar de ponta a ponta; quando for implementado, há riscos de segurança (token) e de concorrência.

## Como corrigir
1. Implementar `TokenProvider` com AppAuth: `AuthorizationService`, PKCE, escopos iguais aos do desktop; guardar o `AuthState` cifrado (Keystore). Revogar no logout.
2. Criar `SyncWorker` (WorkManager, restrição de rede, backoff exponencial) e um `Mutex` único em torno de `SyncRunner.run`.
3. Adicionar `network_security_config.xml` e `data_extraction_rules.xml`.
4. Atualizar `docs/PLANO-ANDROID.md`/`android/README.md` com o estado real e ajustar o texto da UI do desktop.

## Critério de aceite
- Teste unitário: duas chamadas concorrentes a `SyncRunner.run` produzem **um** `writeLog`.
- Teste de instrumentação/Robolectric: o manifesto mesclado declara o `RedirectUriReceiverActivity` com o esquema `com.googleusercontent.apps.<id>`.
- Teste: o `AuthState` não aparece em texto claro nas `SharedPreferences`.

**Status: parcialmente resolvida (rodada Android 1).** Feito: `auth/TokenStore.kt` (AuthState cifrado com AES-GCM + Android Keystore; teste prova que não há texto claro nas SharedPreferences), `background/SyncGate.kt` (mutex único para botão/WorkManager; teste: duas execuções concorrentes → um `writeLog`), `network_security_config.xml` (sem cleartext), `data_extraction_rules.xml` e atributos no manifesto (`ManifestTest`). **Fora desta rodada:** login com AppAuth (`AuthorizationService`/PKCE/`TokenProvider`), `SyncWorker` com WorkManager (nova dependência), telas, e o teste do manifesto mesclado com `RedirectUriReceiverActivity` (só existe após o login). Ligar o `SyncGate` dentro de `SyncRunner.run` fica para quem edita `sync/`.
