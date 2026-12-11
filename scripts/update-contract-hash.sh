#!/usr/bin/env bash
# Regrava android/contract.sha256: hash dos vetores compartilhados entre desktop e Android (issue 019).
# Mudar um vetor exige rodar este script; o arquivo fica em android/, então o workflow do Android roda junto.
set -euo pipefail
cd "$(dirname "$0")/.."
LC_ALL=C sha256sum tests/sync-vectors/*.json tests/scan-vectors/*.json > android/contract.sha256
echo "android/contract.sha256 atualizado"
