# Terminal part of docs/demo.gif. Run through build.sh, not on its own.
Output docs/demo/terminal.mp4
Set Shell "bash"
Set FontFamily "Menlo"
Set FontSize 13
Set LineHeight 1.15
Set Width 824
Set Height 744
Set Padding 22
Set Margin 0
Set MarginFill "#26262a"
Set BorderRadius 12
Set WindowBar Colorful
Set WindowBarSize 34
Set TypingSpeed 55ms
Set CursorBlink false
Set Theme { "name": "binancio", "background": "#0f0f12", "foreground": "#e8e8ee", "cursor": "#f0b90b", "selection": "#3a3a44", "black": "#1c1c22", "red": "#ff6b81", "green": "#4ade80", "yellow": "#f0b90b", "blue": "#7aa2f7", "magenta": "#c792ea", "cyan": "#7fe3c9", "white": "#e8e8ee", "brightBlack": "#80808c", "brightRed": "#ff8fa3", "brightGreen": "#6ee7a0", "brightYellow": "#ffd654", "brightBlue": "#9ab8ff", "brightMagenta": "#dcb2f5", "brightCyan": "#a5f0dc", "brightWhite": "#ffffff" }

Hide
# Fresh state so the interactive menus start clean, and warm caches so they open instantly.
Type "export XDG_CONFIG_HOME=$(mktemp -d) XDG_STATE_HOME=$(mktemp -d) XDG_CACHE_HOME=$(mktemp -d) PS1='\[\e[38;2;240;185;11m\]~ ❯\[\e[0m\] '"
Enter
# Ad tables are hidden so the recording shows no advertiser nicknames.
Type `binancio() { node bin/binancio.js "$@" -n 0; }; npx() { shift; binancio "$@"; }`
Enter
Type "node bin/binancio.js fiats >/dev/null; node bin/binancio.js assets ars >/dev/null; node bin/binancio.js methods ars >/dev/null; clear"
Enter
Sleep 4s
Show

Sleep 600ms
Type "npx binancio"
Sleep 400ms
Enter
Sleep 1.2s
Type "ars"
Sleep 900ms
Enter
Sleep 900ms
Enter
Sleep 900ms
Space
Sleep 500ms
Enter
Sleep 800ms
Enter
Sleep 7s

Type "clear"
Enter
Sleep 300ms
Type "binancio quote 500k ars usdt"
Sleep 500ms
Enter
Sleep 6s

Type "clear"
Enter
Sleep 300ms
Type "binancio usdt ars --by-method 6"
Sleep 500ms
Enter
Sleep 7s
