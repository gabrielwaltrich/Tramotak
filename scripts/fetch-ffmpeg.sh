#!/usr/bin/env bash
# Baixa o FFmpeg do Linux (BtbN/FFmpeg-Builds, GPL) para build/ffmpeg. O do pacote ffmpeg-static cai com falha de
# segmentação ao abrir MPEG-TS (.ts). No Windows o ffmpeg-static continua valendo: o script não faz nada.
# Uso: scripts/fetch-ffmpeg.sh
# Para atualizar: escolha um autobuild de FIM DE MÊS (são os que o BtbN mantém no ar; os diários somem em semanas)
# e troque as três linhas abaixo.
set -euo pipefail

TAG="autobuild-2026-11-30-12-45"
NAME="ffmpeg-n8.1.3-1018-g945159fc5b-linux64-gpl-8.1"
SHA256="3bd3f0fbc19de29dc1ab395ca8539cd4f202d6a95be6a7ff7a8e2ddb966f92da"

[ "$(uname -s)" = "Linux" ] || exit 0
if [ "$(uname -m)" != "x86_64" ]; then
  echo "fetch-ffmpeg: só há binário fixado para x86_64" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/build/ffmpeg"
if [ -x "$OUT/ffmpeg" ] && [ "$(cat "$OUT/VERSION" 2>/dev/null)" = "$NAME" ]; then
  echo "FFmpeg já está em $OUT"
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
curl -fsSL --retry 3 -o "$WORK/ffmpeg.tar.xz" "https://github.com/BtbN/FFmpeg-Builds/releases/download/$TAG/$NAME.tar.xz"
echo "$SHA256  $WORK/ffmpeg.tar.xz" | sha256sum -c -
tar -xJf "$WORK/ffmpeg.tar.xz" -C "$WORK" "$NAME/bin/ffmpeg" "$NAME/LICENSE.txt"

mkdir -p "$OUT"
cp "$WORK/$NAME/bin/ffmpeg" "$OUT/ffmpeg"
# Configurações → Sobre abre "<ffmpeg>.LICENSE".
cp "$WORK/$NAME/LICENSE.txt" "$OUT/ffmpeg.LICENSE"
printf '%s' "$NAME" >"$OUT/VERSION"
echo "FFmpeg copiado para $OUT"
