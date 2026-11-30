# 1. Anatomia de um mod

Um mod é um **plugin do Claude Code** que traz um *módulo de hooks*: código TypeScript que o Claude Code executa para mudar o que aparece na tela ou o comportamento dele.

## As pastas e os arquivos

O mod mínimo tem três arquivos:

```
meu-mod/
├── .claude-plugin/
│   └── plugin.json      ← identidade do mod (nome, versão, descrição)
└── hooks/
    ├── hooks.json       ← diz qual arquivo de código carregar
    └── register.ts      ← o código: a função register
```

### `.claude-plugin/plugin.json`: o manifesto

```json
{
  "name": "meu-mod",
  "version": "0.1.0",
  "author": { "name": "Seu nome" },
  "description": "Uma linha dizendo o que o mod faz."
}
```

- `name` identifica o mod. É também o nome usado para instalar (capítulo 4).
- `version` muda a cada versão que você publica.
- `author` diz quem fez o mod. É opcional, mas sem ele o `validate` avisa `No author information provided`.

### `hooks/hooks.json`: o ponto de entrada

```json
{ "modules": ["./register.ts"] }
```

Esse arquivo lista o módulo de código a carregar. O caminho é relativo à pasta `hooks/`.

### `hooks/register.ts`: o código

```ts
import type { Register } from 'claude-code'

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    $.ui.toast('olá do meu mod!')
    return next(e)
  })
}
```

O `import type` só traz os tipos do TypeScript. Na hora de rodar, esse import está vazio.

## As três peças de um hook

`on(evento, hook)` registra uma função que roda quando o evento acontece. Todo hook recebe três argumentos:

| Argumento | O que é |
|-----------|---------|
| `$` | a interface do Claude Code. Cada chamada é *substantivo.método*: `$.ui.status(...)`, `$.session.usage()` |
| `e` | os dados do evento (só leitura) |
| `next` | `next(e)` deixa o Claude Code seguir com o comportamento normal e devolve o resultado do evento |

Um hook que só observa sempre termina com `return next(e)`.

O módulo **não** tem DOM nem Node.js (`fs`, `require`...). Tudo o que fica fora dele é acessado pelo `$`.

## Ferramentas para conferir o mod

```bash
claude plugin validate mods/<mod>     # lê o manifesto e o código como o Claude Code vai ler
claude --plugin-dir mods/<mod>        # abre uma sessão com o mod carregado
```

O `validate` lista os eventos que o mod usa (`hooks:`) e as chamadas que ele faz (`calls:`). Rode-o sempre depois de mudar alguma coisa.

Próximo: [2. Indicadores de status](02-indicadores-de-status.md).
