#!/bin/sh
set -e
mkdir -p /app/data /data/kb

PDF_PATH="/app/data/材料科学研究方法合集.pdf"
PDF_URL="https://github.com/asbaniaworld-ui/sheep-study-studio/raw/main/data/%E6%9D%90%E6%96%99%E7%A7%91%E5%AD%A6%E7%A0%94%E7%A9%B6%E6%96%B9%E6%B3%95%E5%90%88%E9%9B%86.pdf"

if [ ! -f "$PDF_PATH" ] || [ ! -s "$PDF_PATH" ]; then
  echo "Downloading course PDF..."
  curl -fsSL --retry 5 --retry-delay 2 -o "$PDF_PATH" "$PDF_URL"
  echo "PDF ready: $(wc -c < "$PDF_PATH") bytes"
fi

exec node --experimental-sqlite dist/index.js
