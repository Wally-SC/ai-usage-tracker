#!/usr/bin/env bash
# PostToolUse: o Claude Code envia o JSON da ferramenta no stdin.
# Extrai tool_input.file_path e roda gofmt só se for arquivo .go. Nunca bloqueia.
file=$(sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
file=${file//\\//}   # C:\a\b.go -> C:/a/b.go
case "$file" in
  *.go) gofmt -w "$file" 2>/dev/null ;;
esac
exit 0
