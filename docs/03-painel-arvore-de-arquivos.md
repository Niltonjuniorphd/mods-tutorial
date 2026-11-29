# 3. Painel lateral com a árvore de arquivos

Neste capítulo você vai construir o mod [`arvore-arquivos`](../mods/arvore-arquivos). Ele tem duas partes:

- um **botão** azul à direita, na linha abaixo do prompt: `≡ arquivos` abre o painel e vira `✕ arquivos` enquanto ele está aberto;
- um **painel** à direita do terminal com a árvore de diretórios da pasta onde a sessão roda:

```
mods-tutorial/
├── docs/
│   ├── 01-anatomia-de-um-mod.md
│   └── ...
├── mods/
│   ├── arvore-arquivos/
│   └── status-sessao/
├── CLAUDE.md
└── README.md
[Atualizar]
```

O comando `/arvore` também abre e fecha o painel.

> O painel fica ao lado da conversa quando o terminal tem pelo menos 110 colunas (no modo tela cheia). Em um terminal mais estreito, ele aparece acima do prompt.

## O que há de novo em relação ao capítulo 2

| Novidade | Para quê |
|----------|----------|
| `register.tsx` (com **x**) | o arquivo usa JSX (`<Box>`, `<Text>`) para desenhar |
| `tests/botao.test.tsx` | um teste que aperta o botão sem abrir o Claude Code |
| `types/index.d.ts` | declara os valores que o mod guarda em `$.state` |
| `atom`, `read`, `update` | guardar valores e redesenhar a tela quando eles mudam |
| `ui.render` | desenhar o botão (`SessionMode`) e o painel (`Pane`) |
| `$.ui.open` / `$.ui.close` | abrir e fechar o painel |
| `$.fs.list` | listar o conteúdo de uma pasta |
| `$.command.register` | criar o comando `/arvore` |

## Passo 1: as pastas

```
mods/arvore-arquivos/
├── .claude-plugin/
│   └── plugin.json
├── hooks/
│   ├── hooks.json
│   └── register.tsx
├── tests/
│   └── botao.test.tsx
├── types/
│   └── index.d.ts
└── tsconfig.json
```

O `tsconfig.json` (uma linha, `"extends": "./.claude-plugin/types/tsconfig.json"`) é criado pelo Claude Code na primeira vez que carrega o mod. Ele serve para o editor e o `tsc` entenderem os tipos.

## Passo 2: o manifesto

```json
{
  "name": "arvore-arquivos",
  "version": "0.2.0",
  "license": "MIT",
  "description": "Um botão azul abaixo do prompt abre um painel à direita com a árvore de arquivos do projeto.",
  "types": "./types/index.d.ts"
}
```

O campo novo é `types`: ele aponta para o contrato de estado (passo 4). O `license` diz sob qual licença o mod é distribuído (o texto completo está no [`LICENSE`](../LICENSE) da raiz).

## Passo 3: o ponto de entrada

```json
{ "modules": ["./register.tsx"] }
```

## Passo 4: o contrato de estado

`types/index.d.ts`:

```ts
export type Linha = { prefixo: string; nome: string; ehPasta: boolean }

declare module 'claude-code' {
  interface PluginState {
    'arvore-arquivos': {
      estaAberto: boolean
      raiz: string
      linhas: Linha[]
    }
  }
}
```

O mod guarda três valores: se o painel está aberto, qual é a pasta raiz e as linhas da árvore. O `claude plugin validate` confere que o código só lê e escreve as chaves declaradas aqui.

### Por que guardar em `$.state`, e não numa variável?

1. **Redesenho automático.** Um hook de desenho que leu um valor com `read()` roda de novo sozinho quando outro código muda esse valor com `update()`. É assim que o botão troca de texto e o painel mostra a árvore nova.
2. **Sobrevive à recarga.** Quando você salva o arquivo, o mod recarrega e as variáveis comuns voltam ao valor inicial. O que está em `$.state` continua.

## Passo 5: o código

O arquivo completo está em [`hooks/register.tsx`](../mods/arvore-arquivos/hooks/register.tsx). Vamos por partes.

### 5a. Os átomos

```ts
const estaAberto = atom({ plugin: 'arvore-arquivos', key: 'estaAberto' } as const, false)
const raiz = atom({ plugin: 'arvore-arquivos', key: 'raiz' } as const, '')
const linhas = atom({ plugin: 'arvore-arquivos', key: 'linhas' } as const, [])
```

Um átomo é o endereço de um valor (`plugin` + `key`, as mesmas chaves do contrato) com o valor inicial dele.

### 5b. Montar a árvore

```ts
async function montarArvore($, pasta, prefixo = '', nivel = 0) {
  if (nivel >= PROFUNDIDADE) return []
  const itens = (await $.fs.list(pasta))
    .filter(item => !IGNORAR.has(item.name))
    .sort(/* pastas primeiro, depois ordem alfabética */)
  // para cada item: uma linha com ├── ou └──, e se for pasta, chama a si mesma
}
```

- `$.fs.list(pasta)` devolve `{ name, kind, ... }` para cada item. `kind` vale `'file'`, `'dir'` ou `'other'`.
- A função é **recursiva**: para cada pasta, ela chama a si mesma com um prefixo maior (`│   ` ou `    `). Isso desenha as linhas verticais da árvore.
- `PROFUNDIDADE = 4` limita até onde ela desce, e `IGNORAR` pula `.git` e `node_modules`.

O módulo não tem acesso ao `fs` do Node.js. Arquivos e pastas são lidos pelo `$.fs`.

### 5c. Abrir, fechar e atualizar

```ts
async function atualizar($) {
  const pasta = await $.session.cwd()
  const novas = await montarArvore($, pasta)
  await update($, raiz, () => pasta)
  await update($, linhas, () => novas)
}

async function abrir($) {
  await atualizar($)
  await $.ui.open({ id: PAINEL, title: TITULO })
  await update($, estaAberto, () => true)
}

async function fechar($) {
  await $.ui.close({ id: PAINEL })
  await update($, estaAberto, () => false)
}
```

`$.ui.open` só *pede* o painel. Quem desenha o conteúdo é o hook do passo 5e. Os dois se encontram pelo `id`.

### 5d. O botão

```tsx
on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
  const { Box, Button, Text } = $.ui.resolve(e)
  const aberto = await read($, estaAberto)

  return (
    <Box gap={1}>
      {await next(e)}
      <Button key="alternar" plain onPress={() => (aberto ? fechar($) : abrir($))}>
        <Text color="white" backgroundColor="blue">
          {aberto ? ' ✕ arquivos ' : ' ≡ arquivos '}
        </Text>
      </Button>
    </Box>
  )
})
```

**Onde o botão aparece.** Abaixo do prompt há três lugares onde um mod pode desenhar, mas só um deles aceita botão:

| Lugar (`component`) | Onde fica | Aceita `Button`? |
|---------------------|-----------|------------------|
| `StatusLine` | linha de status, abaixo do prompt | não: só `Box`, `Text` e `Link` |
| `BesidePrompt` | à direita do prompt | não: só `Box`, `Text` e `Client` |
| `SessionMode` | à direita, na linha de baixo, onde aparecem os modos (`focus`, ...) | **sim** |

Se você tentar pôr um `Button` num lugar que não aceita, o Claude Code pula o hook e escreve o motivo na conversa, por exemplo: `Button in a StatusLine, which draws only Box, Text and Link: take it out`.

**Detalhes do código:**

- **`{await next(e)}`** desenha o que o Claude Code já mostraria ali (os modos). Sem isso, o mod esconderia os modos e os desenhos de outros mods nesse lugar.
- **`plain`** tira os colchetes do botão (`[ label ]`), e o `<Text>` de dentro define a aparência: branco sobre fundo azul.
- **`key="alternar"`** é o endereço do botão. O teste do passo 6 usa esse endereço para apertá-lo.
- Os elementos (`Box`, `Button`, `Text`) **não são globais**. Eles vêm de `$.ui.resolve(e)`, porque cada superfície (terminal, desktop, ...) tem os seus.
- Clique na etiqueta para abrir ou fechar o painel.

### 5e. O painel

```tsx
on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
  const { Box, Button, Text } = $.ui.resolve(e)
  const pasta = await read($, raiz)
  const lista = await read($, linhas)
  // ...desenha o nome da raiz, uma <Text> por linha e o botão Atualizar
})
```

- `requestId: PAINEL` faz o hook desenhar só o painel com esse `id`.
- As pastas aparecem em negrito e azul, e os traços da árvore em cinza (`dimColor`).
- O botão `Atualizar` tem `hotkey="r"`: com o painel em foco, a tecla `r` aperta o botão.

### 5f. Manter tudo em dia

```ts
on('ui.close', async ($, e, next) => {
  if (e.id === PAINEL) await update($, estaAberto, () => false)
  return next(e)
}).catch(($, e, next) => next(e))

on('turn.complete', async ($, e, next) => {
  if (await read($, estaAberto)) await atualizar($)
  return next(e)
})
```

- **`ui.close`** roda sempre que o painel fecha, inclusive pelo X do próprio painel, que não passa pelo `fechar()`. Assim o botão sabe que deve voltar a `≡ arquivos`.
- O **`.catch`** é uma rede de segurança. Se o hook der erro, `next(e)` deixa o painel fechar mesmo assim. O `validate` avisa (`gating hook without .catch`) quando um hook que pode bloquear uma ação não tem essa rede.
- **`turn.complete`** roda no fim de cada resposta do Claude. Ele pode ter criado ou apagado arquivos, então o mod relê a árvore.

### 5g. O comando `/arvore`

```ts
on('session.start', async ($, e, next) => {
  await $.command.register({ name: 'arvore', description: 'Abre ou fecha o painel com a árvore de arquivos' })
  return next(e)
})

on('command.run', { command: 'arvore' }, async $ => {
  if (await read($, estaAberto)) { await fechar($); return { text: 'Painel de arquivos fechado.' } }
  await abrir($)
  return { text: 'Painel de arquivos aberto.' }
})
```

O comando é registrado no `session.start` e respondido pelo hook `command.run`. O `text` devolvido aparece na conversa.

## Passo 6: conferir e rodar

```bash
claude plugin validate mods/arvore-arquivos
claude --plugin-dir mods/arvore-arquivos --plugin-dir mods/status-sessao
```

O `--plugin-dir` pode ser repetido para carregar os dois mods juntos.

O `validate` deve listar, entre outras linhas:

```
./register.tsx hooks: session.start, command.run{command=arvore}, ui.render{component=SessionMode}, ui.render{component=Pane, requestId=arvore} ..., ui.close, turn.complete
./register.tsx state writes: arvore-arquivos.estaAberto, arvore-arquivos.linhas, arvore-arquivos.raiz
```

### Testar o botão sem abrir o Claude Code

`tests/botao.test.tsx` monta o botão, aperta e confere o texto:

```tsx
import { expect, test } from 'claude-code/testing'

const BOTAO = {
  plugin: 'arvore-arquivos',
  surface: 'terminal',
  component: 'SessionMode',
  props: { modes: ['focus'] },
} as const

test('o botão abre e fecha o painel', async ($, on) => {
  // No teste não há disco: respondemos as chamadas que o mod faz com dados de mentira.
  on('session.cwd', () => ({ value: '/projeto' }))
  on('fs.list', () => ({ value: [{ name: 'README.md', kind: 'file', size: 10, mtimeMs: 0, isLink: false }] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))

  const ui = await $.ui.mount(BOTAO)
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ≡ arquivos ')

  await ui.press({ key: 'alternar' })
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ✕ arquivos ')

  await ui.press({ key: 'alternar' })
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ≡ arquivos ')
  await ui.unmount()
})
```

- `$.ui.mount(...)` desenha um lugar da tela (aqui o `SessionMode`) só com o seu mod.
- `ui.press({ key })` aperta o botão pelo `key` dele, e `ui.find({ key })` devolve o que está desenhado.
- O teste não tem disco nem tela de verdade. Por isso, cada chamada que o mod faz ao `$` (`session.cwd`, `fs.list`, `ui.open`, `ui.close`) precisa de uma resposta falsa com `on(...)` devolvendo `{ value }`. Sem ela, o teste falha com `no implementation for ui.open`.

Rode os testes com:

```bash
claude plugin test mods/arvore-arquivos
```

```
(pass) o botão abre e fecha o painel
(pass) os modos do Claude Code continuam aparecendo
```

> Foi esse teste que mostrou por que `fechar()` também faz `update($, estaAberto, () => false)`. Quando o `$.ui.close` é respondido por outra coisa (aqui, o teste), o evento `ui.close` não chega ao mod, e o botão ficaria preso em `✕`. Gravar o estado no próprio `fechar()` não depende disso.

## Para experimentar

- Troque o fundo `blue` por `magenta`, ou tire o `backgroundColor` e deixe só `color="blue"` para um botão mais discreto.
- Mude `PROFUNDIDADE` para `2` e salve: o mod recarrega e a árvore fica mais curta.
- Coloque `'docs'` em `IGNORAR` para esconder a pasta do tutorial.
- Mostre o tamanho de cada arquivo: `$.fs.list` já traz `size` em bytes.

Próximo: [4. Distribuir um mod pelo GitHub](04-distribuir-no-github.md).
