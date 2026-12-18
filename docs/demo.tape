# Regenerate with: vhs docs/demo.tape
Output docs/demo.gif
Set Shell "bash"
Set FontSize 15
Set Width 1000
Set Height 760
Set Padding 18
Set Theme "Dracula"
Set TypingSpeed 45ms

Hide
Type "export BINANCIO_NO_STORE=1 PS1='$ '; alias binancio='node bin/binancio.js'; clear"
Enter
Show

Type "binancio usdt ars -n 0 -b 5"
Sleep 300ms
Enter
Sleep 6s

Type "clear"
Enter
Type "binancio quote 500k ars usdt -n 0"
Sleep 300ms
Enter
Sleep 5s
