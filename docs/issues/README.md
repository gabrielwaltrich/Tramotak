# Issues da revisão do código (Drive, sincronização e Android)

Revisão independente dos commits `a07158d`, `9f921f7`, `d661817` e `86b2f6f` (HEAD `86b2f6f`). Cada arquivo traz arquivos/linhas, cenário, impacto, **como corrigir** e **critério de aceite**. Os itens 001–004 e 005 foram **reproduzidos** com testes descartáveis (fora do repositório); os demais foram confirmados lendo o código.

Verificado e **sem problema**: escape das consultas do Drive (`q()` e `quote()`), caminho do cache (sem path traversal), validação de `state` e PKCE no loopback OAuth, `allowBackup=false` no Android, e a suíte do desktop (57 arquivos, 572 testes) passa.

| # | Título | Severidade | Área |
|---|--------|-----------|------|
| [001](001-log-mesmo-nome-perde-operacoes.md) | Log reenviado com o mesmo nome faz o outro dispositivo perder operações | crítica | sync (desktop+Android) |
| [002](002-excluir-curso-apaga-anotacoes-em-todos-os-dispositivos.md) | Excluir curso / reler pasta parcial apaga anotações em todos os dispositivos | crítica | sync / banco / Drive |
| [003](003-hlc-aceita-carimbo-no-futuro.md) | HLC aceita carimbos no futuro e "envenena" o relógio | alta | sync (desktop+Android) |
| [004](004-sync-aborta-por-arquivo-de-par-e-sem-retry.md) | Arquivo ilegível de um par bloqueia o sync; Drive sem retry/backoff/timeout | alta | sync / Drive client |
| [005](005-cartas-importadas-do-anki-revisoes-remotas-ignoradas.md) | Cartas do Anki: revisões remotas não alteram o agendamento | média | sync / flashcards |
| [006](006-segredos-no-linux-e-backup-no-drive.md) | Tokens: cofre `basic_text` no Linux e cópia no backup do Drive | média | segurança |
| [007](007-upload-e-backup-carregam-arquivo-inteiro-na-memoria.md) | Upload monta o arquivo inteiro em memória, sem upload resumível | média | Drive |
| [008](008-sem-compactacao-e-crescimento-ilimitado.md) | Sem compactação/poda: logs, `sync_log` e cursores crescem sem limite | média | sync |
| [009](009-android-persistencia-nao-transacional-e-delete-divergente.md) | Android: `store` não transacional e `deleteCourse` diverge do desktop | média | Android |
| [010](010-android-descarta-operacoes-de-entidades-nao-implementadas.md) | Android descarta operações de baralhos/cartas/revisões já marcadas como lidas | média | Android / sync |
| [011](011-android-sem-login-token-agendamento-e-controle-de-concorrencia.md) | Android: sem login, token protegido, WorkManager e mutex do sync | média | Android |
| [013](013-restaurar-backup-reusa-id-do-dispositivo-e-ignora-log-proprio.md) | Restaurar backup mantém o id do dispositivo e perde edições posteriores | média | sync / backup |
| [014](014-pastas-de-sync-de-terceiros-sao-confiaveis.md) | Pastas "Tramotak Sync" de terceiros são lidas e aplicadas sem validação | média | segurança / sync |
| [015](015-cache-do-drive-nunca-invalida-nem-e-limitado.md) | Cache do Drive só compara tamanho e não tem limite | média | Drive / cache |
| [017](017-scanner-android-diverge-do-desktop.md) | Scanner Android pode divergir do desktop (`\s`, collator) | média | Android / scanner |
| [018](018-lacunas-de-teste-no-drive-e-transporte.md) | Lacunas de teste: transporte do Drive, streaming, auth, vetores de flashcards | média | testes |
| [012](012-ui-avisos-de-sincronizacao-e-exclusao.md) | UI não avisa o efeito da sincronização/exclusão nos outros dispositivos | baixa | UI |
| [016](016-operacoes-adiadas-orfas-acumulam-para-sempre.md) | Operações adiadas órfãs acumulam para sempre | baixa | sync |
| [019](019-ci-android-nao-dispara-nem-valida-tudo.md) | CI do Android não dispara quando o contrato compartilhado muda | baixa | CI |
| [020](020-backup-no-drive-apaga-definitivamente-e-docs-divergem.md) | Poda do backup apaga em definitivo; docs divergem do código | baixa | Drive / docs |

Ordem sugerida de correção: 001 → 002 → 003 → 004 → 013 → 005 → 018 (testes acompanham cada correção).
