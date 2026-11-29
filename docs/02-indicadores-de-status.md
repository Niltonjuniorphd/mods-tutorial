# 2. Indicadores de status abaixo do prompt

Neste capítulo você vai construir o mod [`status-sessao`](../mods/status-sessao). Ele acrescenta dois indicadores no fim da linha de dicas que o Claude Code já desenha abaixo do prompt (a do `? for shortcuts` e do modo de permissão). O Claude Code separa o que já estava na linha dos indicadores com `·`, e os dois indicadores são separados entre si por `|`:

```
? for shortcuts · sessão 23% | contexto 41.2k/200k (21%)
```

1. **sessão**: quanto da janela de uso de 5 horas da sua assinatura já foi gasto.
2. **contexto**: quantos tokens a conversa ocupa na janela de contexto do modelo, do total disponível.

## Passo 1: criar as pastas

```bash
mkdir -p mods/status-sessao/.claude-plugin mods/status-sessao/hooks mods/status-sessao/types
```

## Passo 2: o manifesto

`mods/status-sessao/.claude-plugin/plugin.json`:

```json
{
  "name": "status-sessao",
  "version": "0.2.0",
  "license": "MIT",
  "description": "Mostra na linha de dicas abaixo do prompt o uso da sessão (limite de 5h) e o uso da janela de contexto.",
  "types": "./types/index.d.ts"
}
```

O campo `types` aponta para o contrato do Passo 3b.

## Passo 3: o ponto de entrada

`mods/status-sessao/hooks/hooks.json`:

```json
{ "modules": ["./register.ts"] }
```

## Passo 3b: o contrato do estado

O texto dos indicadores é calculado num hook e desenhado em outro. Para passar o valor de um para o outro, o mod o guarda em `$.state`. Todo valor em `$.state` precisa de um contrato, `mods/status-sessao/types/index.d.ts`:

```ts
// Contrato dos valores que o mod guarda em $.state.

declare module 'claude-code' {
  interface PluginState {
    'status-sessao': {
      texto: string // "sessão 23% | contexto 41.2k/200k (21%)", ou '' antes dos números
    }
  }
}
```

O `validate` confere cada chave de `$.state` que o código usa contra esse contrato. O arquivo só pode declarar tipos.

## Passo 4: o código

O arquivo completo está em [`mods/status-sessao/hooks/register.ts`](../mods/status-sessao/hooks/register.ts). Ele tem quatro partes.

### 4a. De onde vêm os números

`$.session.usage()` devolve os mesmos números que a status line do Claude Code usa:

```ts
const { context, rateLimits } = await $.session.usage()
```

| Campo | Significado |
|-------|-------------|
| `context.tokens` | tokens que a conversa ocupa agora (vazio antes da primeira resposta) |
| `context.window` | tamanho da janela de contexto do modelo |
| `context.percent` | `tokens / window` em %, de 0 a 100 |
| `rateLimits` | lista de janelas de uso. Cada uma tem `kind` (`five_hour`, `seven_day`) e `percentUsed` |

A lista `rateLimits` fica vazia se você não usa uma assinatura ou se nenhuma resposta chegou ainda. Por isso o mod mostra `--` nesses casos.

### 4b. Funções que montam o texto

```ts
const indicadorSessao = (limites: SessionRateLimit[]) => {
  const sessao = limites.find(l => l.kind === 'five_hour')
  return sessao ? `sessão ${sessao.percentUsed}%` : 'sessão --'
}

const indicadorContexto = (ctx: SessionContextUsage) =>
  ctx.tokens === undefined
    ? `contexto --/${curto(ctx.window)}`
    : `contexto ${curto(ctx.tokens)}/${curto(ctx.window)} (${ctx.percent ?? 0}%)`
```

São funções comuns, sem nada do Claude Code. Separar o texto assim deixa os hooks curtos.

### 4c. O átomo que guarda o texto

```ts
import { atom, read, update } from 'claude-code'

const texto = atom({ plugin: 'status-sessao', key: 'texto' } as const, '')

const montar = (limites: SessionRateLimit[], ctx: SessionContextUsage) =>
  `${indicadorSessao(limites)} | ${indicadorContexto(ctx)}`
```

- **`atom(ref, inicial)`** dá nome a um valor em `$.state`: o plugin, a chave (a mesma do contrato) e o valor antes da primeira escrita (`''`).
- **`update($, atom, fn)`** grava um valor novo. Tudo o que leu esse átomo é desenhado de novo.
- **`read($, atom)`** lê o valor dentro de um desenho.

As duas devolvem uma `Promise`: o hook que as chama precisa ser `async` e usar `await`. Sem o `await`, `read` entrega a `Promise` em vez do texto, e a linha mostra `[object Promise]`.

### 4d. Os três hooks

```ts
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const { context, rateLimits } = await $.session.usage()
    await update($, texto, () => montar(rateLimits, context))
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, texto, () => montar(e.rateLimits, e.context))
    return next(e)
  })

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const t = await read($, texto)
    return t ? next({ ...e, props: { ...e.props, tail: t } }) : next(e)
  })
}
```

- **`session.start`** roda quando a sessão começa e a cada recarga do mod. O hook *pede* os números com `$.session.usage()` e guarda o texto.
- **`session.measure`** é disparado pelo Claude Code quando os números mudam: depois de cada turno, ou quando uma janela de uso sobe um ponto inteiro. Os números já chegam em `e`, então o hook não precisa pedir nada.
- **`ui.render` em `PromptHint`** é chamado quando o Claude Code desenha a linha de dicas abaixo do prompt. `e.props.tail` é um texto que o Claude Code desenha, apagado, no fim dessa linha, sem trocar o que ela já mostra. O hook copia `e` com um `tail` novo e o passa para `next`, que desenha a linha. O Claude Code põe um `·` entre a linha e o `tail`, então o texto não precisa começar com separador. Antes dos primeiros números, `t` é `''` e o hook passa `e` sem mudança.

> Na versão 0.1.0 o mod usava `$.ui.status(texto)`. Essa chamada é mais simples, mas desenha uma linha própria, acima da linha de dicas. Com `tail`, tudo fica numa linha só.

## Passo 5: conferir e rodar

```bash
claude plugin validate mods/status-sessao
claude --plugin-dir mods/status-sessao
```

O `validate` deve listar:

```
./register.ts hooks: session.start, session.measure, ui.render{component=PromptHint}
./register.ts calls: $.session.usage, $.state.get, $.state.set
./register.ts state writes: status-sessao.texto
./register.ts state reads: status-sessao.texto
```

`read` e `update` aparecem como `$.state.get` e `$.state.set`, que são as chamadas que eles fazem por baixo.

Na sessão aberta, mande qualquer mensagem. Quando a resposta terminar, os números são atualizados.

## Para experimentar

- Troque `'five_hour'` por `'seven_day'` para ver a janela semanal.
- Use `$.ui.toast(...)` dentro de `session.measure` para avisar quando `context.percent` passar de 80.

Próximo: [3. Painel lateral com a árvore de arquivos](03-painel-arvore-de-arquivos.md).
