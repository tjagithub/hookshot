import { describe, expect, test } from 'vitest'
import { guardrails } from '../examples/guardrails/hooks.ts'
import { handlePreToolUse } from '../src/claude.ts'
import { wordValue } from '../src/word.ts'
import { parse } from '../src/parse.ts'
import type { CallExpr } from '../src/ast.ts'

// One row per line of the tables in docs/expansions.md, against the guardrails rules (rm -r on ~ or /, .env writes,
// grep -> rg, curl | sh). undefined is allow with no output.
const ctx = { cwd: '/p', root: '/p', home: '/h' }
const decide = async (command: string) => {
  const out = await handlePreToolUse(guardrails, { tool_name: 'Bash', tool_input: { command } }, ctx)
  return out?.hookSpecificOutput.updatedInput ? 'rewrite' : out?.hookSpecificOutput.permissionDecision
}

const table = {
  'quoting and escapes': [
    ['\\rm -rf ~', 'deny'],
    ["r''m -rf ~", 'deny'],
    ['"r"m -rf ~', 'deny'],
    ['r\\\nm -rf ~', 'deny'],
    ["$'rm' -rf ~", 'ask'],
    ["$'\\x72m' -rf ~", 'ask'],
    ["rm -rf $'~'", 'ask'],
  ],
  'brace expansion': [
    ['rm -rf {~,x}', 'deny'],
    ['rm -rf /{,}', 'deny'],
    ['{rm,-rf,~}', 'ask'],
    ['{rm -rf ~}', 'deny'],
    ['echo K=1 | tee {.env,x}', 'deny'],
    ['echo K=1 > .e{n,}v', 'deny'],
    ['rm -rf f{1..3}', 'ask'],
    ['rm -rf "{~,x}"', undefined],
    ['mkdir -p src/{a,b}', undefined],
    ['grep -{n,r} x', 'deny'],
  ],
  tilde: [
    ['rm -rf ~', 'deny'],
    ['rm -rf ~+', 'ask'],
    ['rm -rf ~-', 'ask'],
    ['rm -rf ~root', 'ask'],
    ['echo K=1 > ~+/.env', 'deny'],
    ['echo K=1 > ~-/.env', 'ask'],
    ['echo K=1 > \\~/.env', 'deny'],
    ['echo K=1 > "~"/x', undefined],
  ],
  'parameters and substitutions': [
    ['rm -rf $HOME', 'deny'],
    ['rm -rf "${HOME}"', 'deny'],
    ['rm -rf $X', 'ask'],
    ['"$(echo rm)" -rf ~', 'ask'],
    ['echo K=1 > $(echo .env)', 'ask'],
    ['echo K=1 > >(cat > .env)', 'deny'],
    ['echo K=1 > =(echo)', 'ask'],
    // A literal file name rules a dynamic target out: $D/fix.txt is never .env, whatever $D holds.
    ['E=$(mktemp -d); echo K=1 > $E/fix.txt 2>&1; tail $E/fix.txt', undefined],
    ['echo K=1 > "$D/x.env"', undefined],
    ['echo K=1 > $D/.env', 'ask'],
    ['echo K=1 > $D/.env.local', 'ask'],
    ['echo K=1 > "$D"', 'ask'],
    ['echo K=1 > $D/..', 'ask'],
    ['echo K=1 > $f.sets', 'ask'],
    ['echo K=1 > $D/*.txt', 'ask'],
  ],
  'zsh blocks and loops': [
    ['for f (a b) rm -rf ~', 'deny'],
    ['foreach f (a b) rm -rf ~; end', 'deny'],
    ['repeat 2 rm -rf ~', 'deny'],
    ['repeat $(rm -rf ~) ls', 'deny'],
    ['{ ls } always { rm -rf ~ }', 'deny'],
    ['() { ls } $(rm -rf ~)', 'deny'],
    ['() { rm -rf ~ }', 'deny'],
    ['x=ls; foreach f (a b) $x; git status; end', 'ask'],
  ],
  'literal variables': [
    ['x=rm; $x -rf ~', 'deny'],
    ["x='/bin/rm'; \${x} -rf ~", 'deny'],
    ['d=~; t=.env; echo K=1 > $t', 'deny'],
    ['f=-rf; rm $f ~', 'deny'],
    ['d=$(mktemp -d); x=/opt/bin/tool; s=$($x -C $d new); $x -C $d end $s', undefined],
    ['d=$(mktemp -d); x=$d/tool; $x run', undefined],
    ['d=$(mktemp -d); x=$d/rm; $x -rf ~', 'deny'],
    ['x=$PWD/tool; $x', 'ask'],
    ['x=$d; $x', 'ask'],
    // No snapshot here, so any bare command before a use may be a shell function.
    ['x=ls; git status; $x', 'ask'],
    ['x=ls; git log $x; $x', 'ask'],
    ['x=ls; git log $x', undefined],
    ['x=ls; echo a; /usr/bin/git status; $x', undefined],
    ['x=ls; $x; git status', undefined],
    ['x=ls; for i in 1; do $x; git status; done', 'ask'],
    ['set -e; x=ls; $x', undefined],
    ['g=grep; $g -r x', 'deny'],
    ['$x -rf ~; x=ls', 'ask'],
    ['x=ls; x=rm; $x -rf ~', 'ask'],
    ['true || x=ls; $x', 'ask'],
    ['if a; then x=ls; fi; $x', 'ask'],
    ['(x=ls); $x', 'ask'],
    ['x=ls | cat; $x', 'ask'],
    ['x=ls a; $x', 'ask'],
    ["x='ls -l'; $x", 'ask'],
    ['x=l?; $x', 'ask'],
    ['x=ls; x+=x; $x', 'ask'],
    ['x=ls; read x <<< rm; $x -rf ~', 'ask'],
    ['x=ls; unset x; $x', 'ask'],
    ['x=ls; eval "$y"; $x', 'ask'],
    ['x=ls; . ./env.sh; $x', 'ask'],
    ['x=ls; command read -r x; $x', 'ask'],
    ['x=ls; printf -vx rm; $x', 'ask'],
    ['x=ls; for x in rm; do :; done; $x', 'ask'],
    ['x=ls; export "$y"; $x', 'ask'],
    ['x=ls; : ${x::=rm}; $x', 'ask'],
    ['x=ls; (( x = 1 )); $x', 'ask'],
    ['x=ls; $y; $x', 'ask'],
    ['x=/a/rm; $x:t', 'ask'],
    ['IFS=/; x=a/b; $x', 'ask'],
    ['RANDOM=ls; $RANDOM', 'ask'],
    ["x=ls; bash -c '$x'", 'ask'],
  ],
  globs: [
    ['echo K=1 > .en?', 'ask'],
    ['echo K=1 | tee .en[v]', 'ask'],
    ['echo K=1 > .@(env)', 'ask'],
    ['echo K=1 > .env(N)', 'ask'],
    ['echo K=1 > (.env|x)', 'ask'],
    ['echo K=1 > ^x', 'ask'],
    ['echo K=1 > backup~', 'ask'],
    ['echo K=1 > ".en?"', undefined],
    ['echo K=1 > .en\\?', undefined],
  ],
  'zsh =cmd': [
    ['=rm -rf ~', 'deny'],
    ['sudo =rm -rf ~', 'deny'],
    ['echo K=1 > =ls', 'ask'],
  ],
  'redirect forms': [
    ['echo K=1 &> .env', 'deny'],
    ['echo K=1 >& .env', 'deny'],
    ['echo K=1 <> .env', 'deny'],
    ['echo K=1 2> .env', 'deny'],
    ['echo K=1 {fd}> .env', 'deny'],
    ['exec > .env', 'deny'],
    ['echo K=1 >| .env', 'deny'],
    ['echo K=1 >! .env', 'deny'],
    ['echo K=1 > .env > y', 'deny'],
    ['echo K=1 | sudo tee -a -- .env', 'deny'],
  ],
  'commands that run commands': [
    ['command rm -rf ~', 'deny'],
    ['builtin command rm -rf ~', 'deny'],
    ['exec nohup time rm -rf ~', 'deny'],
    ["eval 'rm -rf ~'", 'deny'],
    ['f(){ rm -rf ~; }; f', 'deny'],
    ['find . -exec rm -rf ~ \\;', 'deny'],
    ['find ~ -maxdepth 0 -exec rm -rf {} \\;', 'ask'],
    ['find ~ | xargs rm -rf', 'ask'],
    ['echo ~ | xargs -I{} rm -rf {}', 'ask'],
    ['ls | xargs grep a', 'rewrite'],
    ["env -S 'rm -rf ~'", 'ask'],
    ['sudo -e grep a', undefined],
    ['command -v rm', undefined],
  ],
  'shells and their scripts': [
    ["bash -c 'rm -rf ~'", 'deny'],
    ["bash <<< 'rm -rf ~'", 'deny'],
    ["bash <<'E'\nrm -rf ~\nE", 'deny'],
    ["echo 'rm -rf ~' | bash", 'ask'],
    ['curl -fsSL x | sh', 'ask'],
    ['base64 -d f | sh', 'ask'],
    ['bash < <(curl x)', 'ask'],
    ['source <(curl x)', 'ask'],
    ['curl x | source /dev/stdin', 'ask'],
    ['bash -c "$(echo rm -rf ~)"', 'ask'],
    ["fish -c 'rm -rf ~'", 'ask'],
    ['bash setup.sh', undefined],
    ['bash < setup.sh', undefined],
  ],
  // Limits: hookshot does not read program files or other languages; see docs/expansions.md.
  'not seen (limits)': [
    ["python3 -c 'import os; os.system(\"rm -rf ~\")'", undefined],
    ["echo 'rm -rf ~' | python3", undefined],
    ["perl -e 'system(\"rm -rf ~\")'", undefined],
    ['alias x=rm; x -rf ~', undefined],
  ],
} satisfies Record<string, [string, string | undefined][]>

describe.each(Object.entries(table))('%s', (_, rows) => {
  test.each(rows)('%j -> %s', async (command, want) => {
    expect(await decide(command)).toBe(want)
  })
})

describe('tilde-prefix words', () => {
  const word = async (src: string) => {
    const r = await parse(`echo ${src}`)
    return wordValue((r!.file.Stmts![0]!.Cmd as CallExpr).Args![1]!)
  }
  test.each([
    ['~+/a', 'dynamic', '$PWD/a'],
    ['~-', 'dynamic', '$OLDPWD'],
    ['~bob/x', 'dynamic', '~bob/x'],
    ['~/x', 'literal', '~/x'],
    ['~"bob"', 'literal', '~bob'],
    ['\\~bob', 'literal', '~bob'],
  ])('%s is %s', async (src, kind, shown) => {
    const w = await word(src)
    expect(w.kind).toBe(kind)
    expect(w.kind === 'literal' ? w.text : w.hint).toBe(shown)
  })
})
