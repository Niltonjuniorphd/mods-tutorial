# 2. Indicadores de status abaixo do prompt

Neste capítulo você vai construir o mod [`status-sessao`](../mods/status-sessao). Ele mostra uma linha abaixo do prompt:

```
sessão 23% · contexto 41.2k/200k (21%)
```

1. **sessão**: quanto da janela de uso de 5 horas da sua assinatura já foi gasto.
2. **contexto**: quantos tokens a conversa ocupa na janela de contexto do modelo, do total disponível.

## Passo 1: criar as pastas

```bash
mkdir -p mods/status-sessao/.claude-plugin mods/status-sessao/hooks
```

## Passo 2: o manifesto

`mods/status-sessao/.claude-plugin/plugin.json`:

```json
{
  "name": "status-sessao",
  "version": "0.1.0",
  "license": "MIT",
  "description": "Mostra abaixo do prompt o uso da sessão (limite de 5h) e o uso da janela de contexto."
}
```

## Passo 3: o ponto de entrada

`mods/status-sessao/hooks/hooks.json`:

```json
{ "modules": ["./register.ts"] }
```

## Passo 4: o código

O arquivo completo está em [`mods/status-sessao/hooks/register.ts`](../mods/status-sessao/hooks/register.ts). Ele tem três partes.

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

### 4c. Os dois hooks

```ts
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const { context, rateLimits } = await $.session.usage()
    $.ui.status(`${indicadorSessao(rateLimits)} · ${indicadorContexto(context)}`)
    return next(e)
  })

  on('session.measure', ($, e, next) => {
    $.ui.status(`${indicadorSessao(e.rateLimits)} · ${indicadorContexto(e.context)}`)
    return next(e)
  })
}
```

- **`session.start`** roda quando a sessão começa e a cada recarga do mod. O hook *pede* os números com `$.session.usage()` e desenha a linha.
- **`session.measure`** é disparado pelo Claude Code quando os números mudam: depois de cada turno, ou quando uma janela de uso sobe um ponto inteiro. Os números já chegam em `e`, então o hook não precisa pedir nada.
- **`$.ui.status(texto)`** fixa uma linha abaixo do prompt. Cada mod tem uma linha só, e cada chamada substitui a anterior. `$.ui.status(undefined)` apaga a linha.

## Passo 5: conferir e rodar

```bash
claude plugin validate mods/status-sessao
claude --plugin-dir mods/status-sessao
```

O `validate` deve listar:

```
./register.ts hooks: session.start, session.measure
./register.ts calls: $.session.usage, $.ui.status
```

Na sessão aberta, mande qualquer mensagem. Quando a resposta terminar, os números são atualizados.

## Para experimentar

- Troque `'five_hour'` por `'seven_day'` para ver a janela semanal.
- Use `$.ui.toast(...)` dentro de `session.measure` para avisar quando `context.percent` passar de 80.

Próximo: [3. Painel lateral com a árvore de arquivos](03-painel-arvore-de-arquivos.md).
