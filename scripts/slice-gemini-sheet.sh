#!/usr/bin/env bash
# Converte uma folha 2x2 gerada no Gemini em 4 texturas de partícula para a biblioteca.
#
# Uso:
#   scripts/slice-gemini-sheet.sh <folha.jpg|png> <pasta_saida> <nome1> <nome2> <nome3> <nome4>
#   (ordem das células: superior esquerda, superior direita, inferior esquerda, inferior direita)
#
# Saída: PNG 512x512, RGB branco, alpha = luminância (tingível pela cor da camada),
#        ruído de JPEG no fundo zerado e esmaecimento de 30 px nas bordas.
#        Para fumaça/poeira NÃO aditiva com sombreado, use FLAT_ALPHA=1: mantém os
#        tons de cinza no RGB e usa alpha sólido (luminância × 4).
#
# Requer ffmpeg/ffprobe no PATH (ex.: winget install Gyan.FFmpeg).
#
# Prompt usado no Gemini (ajuste só a descrição das 4 células):
#   "Gere uma imagem quadrada 1:1: uma folha de texturas de partículas para VFX de jogo,
#    em grade 2x2 com 4 células do mesmo tamanho, SEM linhas divisórias, só espaço preto
#    entre elas. Fundo PRETO PURO (#000000). Cada textura em BRANCO e tons de cinza apenas
#    (sem cor), centralizada na sua célula, com bordas suaves e margem preta de pelo menos
#    10% em volta, sem tocar a borda da célula. Estilo anime cel-shaded limpo, sem texto,
#    sem moldura, sem sombras. Célula 1: ... Célula 2: ... Célula 3: ... Célula 4: ..."
#
# Depois: copie os PNGs para roblox-vfx-frontend/public/vfx-assets/gemini/<categoria>/
# e adicione as entradas no catalog.json (pack "gemini", id "gemini_<categoria>_<nome>").
set -euo pipefail

if [ $# -lt 3 ]; then
  sed -n '2,8p' "$0"; exit 1
fi

SHEET="$1"; OUT="$2"; shift 2
mkdir -p "$OUT"

probe() {
  ffprobe -v error -select_streams v:0 -show_entries "stream=$1" -of default=nw=1:nk=1 "$SHEET" | tr -dc '0-9'
}
W=$(probe width); H=$(probe height)
CW=$((W / 2)); CH=$((H / 2))
INSET=$((CW * 3 / 100))          # 3% de margem: remove divisórias e vazamentos da célula vizinha
SW=$((CW - 2 * INSET)); SH=$((CH - 2 * INSET))
EDGE="min(1,min(min(X,W-1-X),min(Y,H-1-Y))/30)"

if [ "${FLAT_ALPHA:-0}" = "1" ]; then
  PIX="geq=r='r(X,Y)':g='r(X,Y)':b='r(X,Y)':a='min(255,r(X,Y)*4)*${EDGE}'"
  LEVELS="lut=y='if(lt(val,10),0,val)'"
else
  PIX="geq=r=255:g=255:b=255:a='r(X,Y)*${EDGE}'"
  LEVELS="lut=y='if(lt(val,10),0,min(255,(val-10)*255/235))'"
fi

i=0
for name in "$@"; do
  X=$(( (i % 2) * CW + INSET )); Y=$(( (i / 2) * CH + INSET ))
  ffmpeg -v error -y -i "$SHEET" -vf \
    "crop=${SW}:${SH}:${X}:${Y},scale=512:512:flags=lanczos,format=gray,${LEVELS},format=rgba,${PIX}" \
    "$OUT/${name}.png"
  echo "$OUT/${name}.png"
  i=$((i + 1))
done
