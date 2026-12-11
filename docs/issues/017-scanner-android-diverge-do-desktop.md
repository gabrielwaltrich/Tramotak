# 017 — Scanner do Android pode divergir do desktop (regex `\s`, collator JVM vs ICU) e os vetores não cobrem

- **Severidade:** média
- **Área:** Android / scanner
- **Arquivos:** `android/.../scanner/Files.kt:47-81` (`NaturalSort`, `Titles`) · `src/main/scanner/naturalSort.ts` · `src/main/scanner/titles.ts` · `tests/scan-vectors/courses.json`

## Problema
A sincronização casa aulas por `rel_path` e curso; se os dois lados escolhem **títulos/ordem/arquivos** de forma diferente, notas e progresso ficam "soltos" (adiados para sempre) ou aparecem na aula errada. Diferenças encontradas:
1. `\s` do Java/Kotlin só casa ASCII (`[ \t\n\x0B\f\r]`); `\s` do JavaScript inclui NBSP (U+00A0), U+FEFF, espaços Unicode. Nomes como `1. Introdução.mp4` perdem o prefixo no desktop e não no Android (`Titles.DOT/DASH`). Use `(?U)`/`UNICODE_CHARACTER_CLASS` ou `[\s ﻿…]` explícito.
2. `NaturalSort` usa `java.text.Collator` (nos testes Robolectric roda na JVM; no aparelho usa ICU do Android), enquanto o desktop usa `Intl.Collator('pt-BR', {numeric:true, sensitivity:'base'})`. Regras de empate/pontuação/zeros à esquerda e agrupamento de dígitos "internos" ao chunk podem diferir; o teste só prova o comportamento da JVM.
3. Os vetores não têm casos de borda de nome (`a.`, `.oculto`, ponto no final) nem de espaços Unicode, então nada garante a igualdade.
4. A varredura do Drive tem de aplicar a mesma regra para nomes duplicados na pasta (desktop: `seen` mantém a **primeira** entrada em `orderBy=name`) e para erros de listagem de subpasta; o `DriveTree.kt` precisa de teste com esses casos.

## Impacto
Notas/progresso que não casam entre computador e celular; ordem diferente das aulas.

## Como corrigir
1. Corrigir as regex com classes Unicode equivalentes às do JS e criar utilitário `jsTrim`.
2. Preferir `android.icu.text.Collator` (ICU, API 24+) com `setNumericCollation`/`CollationKey` para igualar o `Intl.Collator`; testar também em instrumentação, não só na JVM.
3. Estender `tests/scan-vectors/courses.json` com: NBSP, `a.`, `..x`, nomes iguais com maiúsculas diferentes, acentos, zeros à esquerda, duplicatas no Drive (a ordem de entrada decide), sufixos de legenda `pt_BR`/`PT-br`.

## Critério de aceite
- Novos casos em `tests/scan-vectors/courses.json` passam em `tests/unit/scanVectors.test.ts` **e** em `ScanVectorsTest.kt`.
- Teste específico: `Titles.clean("1. Intro.mp4", DOT)` → `"Intro"` nos dois lados.

**Status: resolvida.** `Titles` usa as classes de espaço do JS (`JsText.WS`, inclui NBSP/BOM/espaços Unicode) e `JsText.trim`; `NaturalSort` usa `android.icu.text.Collator` com ordenação numérica (mesmo motor do `Intl.Collator`). 5 casos novos em `tests/scan-vectors/courses.json` (`out` regerado e conferido à mão) passam no vitest e em `ScanVectorsTest`; `TitlesTest` cobre `Titles.clean`. Efeito: `ScanVectorsTest`/`DriveTest` agora rodam sob Robolectric (ICU não existe na JVM pura). Duplicatas no Drive já eram cobertas; novo teste garante que falha ao listar subpasta aborta a leitura (não devolve árvore parcial). Fora: execução em instrumentação no aparelho (precisa de emulador).
