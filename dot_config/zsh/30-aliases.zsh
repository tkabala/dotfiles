# Aliases and small functions

# eza instead of ls
if (( $+commands[eza] )); then
  alias ls='eza -lh --group-directories-first --icons=auto'
  alias lsa='ls -a'
  alias lt='eza --tree --level=2 --long --icons --git'
  alias lta='lt -a'
fi

# ff: fuzzy-find a file with a bat preview; eff: open the picked file in $EDITOR
if (( $+commands[fzf] )); then
  if (( $+commands[bat] || $+commands[batcat] )); then
    _ff_preview="${${commands[bat]:-$commands[batcat]}:t} --style=numbers --color=always {}"
  else
    _ff_preview="cat {}"
  fi
  ff() { fzf --preview "$_ff_preview" "$@"; }
  eff() {
    local file
    file=$(ff) && [[ -n $file ]] && $EDITOR "$file"
  }
fi

# Short names for everyday tools
if (( $+commands[nvim] )); then
  alias vim=nvim
  # n: nvim, or with no arguments open the current folder
  n() { if (( $# )); then nvim "$@"; else nvim .; fi; }
fi
(( $+commands[claude] )) && alias c=claude
# Shift+Enter in herdr: Hermes only asks for the kitty keyboard protocol when it
# recognises the terminal by TERM/TERM_PROGRAM, and it doesn't know herdr.
# An alias, not an export: a global KITTY_WINDOW_ID would make other tools
# think they're in real kitty.
[[ $TERM_PROGRAM == herdr ]] && (( $+commands[hermes] )) \
  && alias hermes='KITTY_WINDOW_ID=1 hermes'
(( $+commands[lazygit] )) && alias lg=lazygit
# ld is also the name of the linker; this alias only affects what you type,
# builds still call the real ld
(( $+commands[lazydocker] )) && alias ld=lazydocker
# z: same as cd (which zoxide took over), for zoxide muscle memory
alias z=cd

# o: open a file, folder or URL in its default app (the current folder if none given)
if [[ $OSTYPE == darwin* ]]; then
  o() { open "${@:-.}"; }
elif (( $+commands[xdg-open] )); then
  o() { xdg-open "${1:-.}" &>/dev/null &! }
fi
