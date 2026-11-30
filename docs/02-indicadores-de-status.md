# 2. Indicadores de status abaixo do prompt

Neste capítulo você vai construir o mod [`status-sessao`](../mods/status-sessao). Ele acrescenta cinco indicadores no fim da linha de dicas que o Claude Code já desenha abaixo do prompt (a do `? for shortcuts` e do modo de permissão). O Claude Code separa o que já estava na linha dos indicadores com `·`, e os indicadores são separados entre si por `|`:

```
? for shortcuts · sessão 23% | semana 9% | contexto 41.2k/200k (21%) | tarefa ~$0.38 | cache-hit 99.6% (+150)
```

1. **sessão**: quanto da janela de uso de 5 horas da sua assinatura já foi gasto.
2. **semana**: quanto da janela de uso semanal (7 dias) já foi gasto.
3. **contexto**: quantos tokens a conversa ocupa na janela de contexto do modelo, do total disponível.
4. **tarefa**: quanto a tarefa atual custou desde o último `/clear`, em dólares. É uma estimativa (por isso o `~`): em assinatura, é o quanto o mesmo uso custaria na API, não o que você paga. Serve para comparar uma tarefa com outra: tarefas parecidas com custos muito diferentes pedem atenção.
5. **cache-hit**: quanto da entrada do último turno veio do cache de prompt, que custa uma fração do preço normal. Entre parênteses, quantos tokens o turno gravou no cache (`+150`, `+18k`); sem gravação, os parênteses somem. Perto de 100% é o normal no meio de uma tarefa. Um número baixo quer dizer que o contexto foi pago de novo por inteiro: depois de uma pausa de mais de 5 minutos, de uma troca de modelo no meio da tarefa ou logo depois de um `/clear`.

## Passo 1: criar as pastas

```bash
mkdir -p mods/status-sessao/.claude-plugin mods/status-sessao/hooks mods/status-sessao/types mods/status-sessao/tests
```

No fim, a pasta fica assim:

```
mods/status-sessao/
├── .claude-plugin/
│   └── plugin.json
├── hooks/
│   ├── hooks.json
│   └── register.ts
├── tests/
│   └── indicadores.test.tsx
├── types/
│   └── index.d.ts
└── tsconfig.json
```

O `tsconfig.json` tem uma linha só, `{ "extends": "./.claude-plugin/types/tsconfig.json" }`. Ele serve para o editor e o `tsc` entenderem os tipos da API. A pasta `.claude-plugin/types/` para onde ele aponta é escrita pelo Claude Code quando carrega o mod com `--plugin-dir` (Passo 5).

## Passo 2: o manifesto

`mods/status-sessao/.claude-plugin/plugin.json`:

```json
{
  "name": "status-sessao",
  "version": "0.5.3",
  "author": { "name": "Nilton" },
  "license": "MIT",
  "description": "Mostra na linha de dicas abaixo do prompt o uso da sessão (limite de 5h), o uso semanal, o uso da janela de contexto, o custo da tarefa desde o /clear e o cache-hit com os tokens gravados no cache.",
  "types": "./types/index.d.ts"
}
```

O campo `types` aponta para o contrato do Passo 3b. O `author` diz quem fez o mod; sem ele, o `validate` avisa `No author information provided`.

## Passo 3: o ponto de entrada

`mods/status-sessao/hooks/hooks.json`:

```json
{ "modules": ["./register.ts"] }
```

## Passo 3b: o contrato do estado

Os números chegam em hooks diferentes e são desenhados em outro. Para passar os valores de um para o outro, o mod os guarda em `$.state`. Todo valor em `$.state` precisa de um contrato, `mods/status-sessao/types/index.d.ts`:

```ts
// Contrato dos valores que o mod guarda em $.state.

declare module 'claude-code' {
  interface PluginState {
    'status-sessao': {
      texto: string // "sessão 23% | semana 9% | contexto 41.2k/200k (21%)", ou '' antes dos números
      custo: number | null // custo total da sessão em US$ (estimativa), ou null antes do primeiro número
      custoInicio: number // o custo total no último /clear: onde a tarefa atual começou
      cache: number | null // % da entrada do último turno lida do cache (99.6), ou null antes do primeiro turno
      gravado: number | null // tokens que o último turno gravou no cache, ou null antes do primeiro turno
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
const usage = await $.session.usage()
```

| Campo | Significado |
|-------|-------------|
| `context.tokens` | tokens que a conversa ocupa agora (vazio antes da primeira resposta) |
| `context.window` | tamanho da janela de contexto do modelo |
| `context.percent` | `tokens / window` em %, de 0 a 100 |
| `rateLimits` | lista de janelas de uso. Cada uma tem `kind` (`five_hour`, `seven_day`) e `percentUsed` |
| `cost.usd` | custo total da sessão em dólares, o mesmo que `/cost` mostra. É uma estimativa, não a cobrança |

A lista `rateLimits` fica vazia se você não usa uma assinatura ou se nenhuma resposta chegou ainda. Por isso o mod mostra `--` nesses casos.

O cache vem de outro lugar: o evento `turn.complete`, no fim de cada turno, traz em `e.usage` os tokens de entrada do turno, separados em três:

| Campo | Significado |
|-------|-------------|
| `input_tokens` | entrada paga pelo preço normal |
| `cache_read_input_tokens` | entrada lida do cache, com desconto |
| `cache_creation_input_tokens` | entrada gravada no cache agora, para os próximos turnos lerem |

Esses números somam todas as requisições do turno: um turno com chamadas de ferramenta faz várias, e o `e.usage` traz o total delas. O que fica de fora é o que acontece fora de um turno. Se o Claude Code faz alguma requisição entre um turno e outro, a gravação dela não aparece no `(+Nk)` de nenhum turno. Por isso o turno seguinte pode mostrar `cache-hit 100.0% (+9)` mesmo que a conversa tenha crescido mais de mil tokens: o trecho novo já estava no cache quando o turno começou. O custo de `tarefa` também pode não incluí-las: `$.session.usage()` soma as respostas da sessão, as chamadas de `$.model` dos mods e as do classificador do auto mode, mas deixa de fora as outras consultas laterais do engine.

### 4b. Funções que montam o texto

```ts
const curto = (n: number) =>
  n >= 999_500
    ? `${+(n / 1_000_000).toFixed(1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(n >= 99_950 ? 0 : 1)}k`
      : `${n}`

const indicadorJanela = (limites: SessionRateLimit[], kind: string, rotulo: string) => {
  const janela = limites.find(l => l.kind === kind)
  return janela ? `${rotulo} ${janela.percentUsed}%` : `${rotulo} --`
}

const indicadorContexto = (ctx: SessionContextUsage) =>
  ctx.tokens === undefined
    ? `contexto --/${curto(ctx.window)}`
    : `contexto ${curto(ctx.tokens)}/${curto(ctx.window)} (${ctx.percent ?? 0}%)`

const indicadorTarefa = (custo: number | null, inicio: number) =>
  custo === null ? 'tarefa --' : `tarefa ~$${Math.max(0, custo - inicio).toFixed(2)}`

const inicioDaTarefa = (custoAgora: number | null, custoNoClear: number) =>
  custoAgora !== null && custoAgora < custoNoClear ? 0 : custoNoClear

const indicadorCache = (pct: number | null, gravado: number | null) =>
  pct === null ? 'cache-hit --' : `cache-hit ${pct.toFixed(1)}%${gravado ? ` (+${curto(gravado)})` : ''}`

const taxaCache = (u: TurnUsage) => {
  const total = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
  return total === 0 ? null : Math.round((u.cache_read_input_tokens / total) * 1000) / 10
}
```

São funções comuns, sem nada do Claude Code. Separar o texto assim deixa os hooks curtos.

- **`curto`** escreve um número de tokens de forma curta: `150` fica `150`, `41234` fica `41.2k`, `200000` fica `200k` e `1000000` fica `1M`. Acima de 100 mil, o `k` vai sem casa decimal. Os limites `99_950` e `999_500` ficam onde o arredondamento muda de unidade: sem eles, `999_950` viraria `1000k` em vez de `1M`. O `+` na frente de `toFixed(1)` tira o `.0` que sobraria (`"1.0"` vira `1`, e o texto fica `1M`).
- **`indicadorJanela`** serve para as duas janelas de uso: recebe a lista, o `kind` que procura e o rótulo que aparece na tela. `indicadorJanela(limites, 'five_hour', 'sessão')` dá `sessão 23%`, e `indicadorJanela(limites, 'seven_day', 'semana')` dá `semana 9%`.
- **`indicadorTarefa`** subtrai do custo total o início da tarefa. O `Math.max(0, ...)` impede um valor negativo.
- **`inicioDaTarefa`** decide onde a tarefa começa, uma vez só, logo depois do `/clear`. Se o total lido nessa hora é *menor* que o total do fim da tarefa anterior, o Claude Code zerou o total no `/clear`, e a tarefa começa do zero. Senão, ela começa no total do fim da anterior. Até a 0.5.2 essa comparação ficava em `indicadorTarefa` e era refeita a cada desenho. Com o total zerado, ela dava certo só até a tarefa nova passar do custo da anterior: daí em diante a conta voltava a subtrair o início antigo.
- **`indicadorCache`** acrescenta `(+Nk)` só quando o turno gravou alguma coisa: `0` é falso em JavaScript, então `gravado ? ... : ''` some com os parênteses tanto para `0` quanto para `null`.
- **`taxaCache`** é a parte lida do cache dividida pela entrada inteira do turno, com uma casa decimal: multiplicar por 1000, arredondar e dividir por 10 transforma 0.99612 em 99.6. `toFixed(1)` mostra a casa decimal mesmo quando ela é zero (`100.0%`).

### 4c. Os átomos que guardam os valores

```ts
import { atom, read, update } from 'claude-code'

const texto = atom({ plugin: 'status-sessao', key: 'texto' } as const, '')
const custo = atom({ plugin: 'status-sessao', key: 'custo' } as const, null)
const custoInicio = atom({ plugin: 'status-sessao', key: 'custoInicio' } as const, 0)
const cache = atom({ plugin: 'status-sessao', key: 'cache' } as const, null)
const gravado = atom({ plugin: 'status-sessao', key: 'gravado' } as const, null)

const montar = (limites: SessionRateLimit[], ctx: SessionContextUsage) =>
  `${indicadorJanela(limites, 'five_hour', 'sessão')} | ${indicadorJanela(limites, 'seven_day', 'semana')} | ${indicadorContexto(ctx)}`
```

- **`atom(ref, inicial)`** dá nome a um valor em `$.state`: o plugin, a chave (a mesma do contrato) e o valor antes da primeira escrita.
- **`update($, atom, fn)`** grava um valor novo. Tudo o que leu esse átomo é desenhado de novo.
- **`read($, atom)`** lê o valor guardado.

As duas devolvem uma `Promise`: o hook que as chama precisa ser `async` e usar `await`. Sem o `await`, `read` entrega a `Promise` em vez do valor, e a linha mostra `[object Promise]`.

`custo`, `custoInicio`, `cache` e `gravado` guardam números, não texto: o texto de `tarefa` e `cache-hit` é montado na hora do desenho. Assim, quando um `/clear` muda o início da tarefa, a linha mostra `tarefa ~$0.00` na hora, sem esperar os próximos números.

### 4d. Os seis hooks

```ts
// Lê os números atuais e guarda: usado no início da sessão e depois de um /clear.
async function guardarAgora($: EngineInterface) {
  const usage = await $.session.usage()
  const usd = usage.cost?.usd ?? null
  await update($, texto, () => montar(usage.rateLimits, usage.context))
  await update($, custo, () => usd)
  return usd
}

// O $.state é da conversa: o /clear começa outra e os valores voltam ao inicial.
// Esta variável do módulo sobrevive ao /clear e leva o início da tarefa para a conversa nova.
let inicioDaProxima = 0

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await guardarAgora($)
    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear') {
      const usd = await guardarAgora($)
      await update($, custoInicio, () => inicioDaTarefa(usd, inicioDaProxima))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    await update($, texto, () => montar(e.rateLimits, e.context))
    await update($, custo, () => e.cost?.usd ?? null)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const u = e.usage
    if (u) {
      await update($, cache, () => taxaCache(u))
      await update($, gravado, () => u.cache_creation_input_tokens)
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      inicioDaProxima = (await read($, custo)) ?? 0
      await update($, custoInicio, () => inicioDaProxima)
      await update($, cache, () => null)
      await update($, gravado, () => null)
    }
    return next(e)
  })

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const t = await read($, texto)
    if (!t) return next(e)
    const tarefa = indicadorTarefa(await read($, custo), await read($, custoInicio))
    const c = indicadorCache(await read($, cache), await read($, gravado))
    const nosso = `${t} | ${tarefa} | ${c}`
    return next({ ...e, props: { ...e.props, tail: e.props.tail ? `${e.props.tail} | ${nosso}` : nosso } })
  })
}
```

`EngineInterface`, o tipo do `$`, entra no `import type` do começo do arquivo, ao lado de `Register`.

- **`session.start`** roda quando a sessão começa e a cada recarga do mod. O hook *pede* os números com `$.session.usage()` e os guarda (`guardarAgora`).
- **`classic.SessionStart`** é o evento `SessionStart` dos hooks clássicos (os do `settings.json`), que um mod também pode ouvir. Depois de um `/clear`, ele chega com `e.source === 'clear'`. É a única forma de o mod saber que a conversa nova começou, porque o `session.start` não roda de novo. O `.catch` deixa a conversa nova começar mesmo se o hook falhar: sem ele, o `validate` avisa `gating hook without .catch`. Veja o quadro abaixo.
- **`session.measure`** é disparado pelo Claude Code quando os números mudam: depois de cada turno, quando uma janela de uso sobe um ponto inteiro ou quando o custo cresce. Os números já chegam em `e`, então o hook não precisa pedir nada.
- **`turn.complete`** roda no fim de cada turno e guarda a taxa de acerto do cache e os tokens gravados (`cache_creation_input_tokens`). `e.usage` pode faltar (um turno interrompido antes da resposta, por exemplo), por isso o `if`.
- **`session.end`** roda quando a conversa termina. Um `/clear` chega aqui com `e.reason === 'clear'`. O hook guarda o custo daquele momento como início da próxima tarefa e apaga os números de cache do turno anterior.
- **`ui.render` em `PromptHint`** é chamado quando o Claude Code desenha a linha de dicas abaixo do prompt. `e.props.tail` é um texto que o Claude Code desenha, apagado, no fim dessa linha, sem trocar o que ela já mostra. O hook copia `e` com um `tail` novo e o passa para `next`, que desenha a linha. Se um mod acima deste já pôs um `tail`, os indicadores entram depois dele, separados por `|`, em vez de apagá-lo. O Claude Code põe um `·` entre a linha e o `tail`, então o texto não precisa começar com separador. Antes dos primeiros números, `t` é `''` e o hook passa `e` sem mudança.

> **O que o `/clear` apaga.** O `/clear` encerra a conversa e o processo continua com outro id de sessão. Os valores em `$.state` são da conversa: na nova, todos os átomos voltam ao valor inicial. Sem o hook `classic.SessionStart`, `texto` voltava a `''` e os indicadores sumiam até o `session.measure` do primeiro turno. Por isso o início da tarefa passa por `inicioDaProxima`, uma variável do módulo: ela sobrevive ao `/clear` (o módulo continua carregado), mas não a uma recarga do mod.

> Na versão 0.1.0 o mod usava `$.ui.status(texto)`. Essa chamada é mais simples, mas desenha uma linha própria, acima da linha de dicas. Com `tail`, tudo fica numa linha só.

## Passo 5: conferir e rodar

```bash
claude plugin validate mods/status-sessao
claude --plugin-dir mods/status-sessao
```

O `validate` deve listar:

```
./register.ts hooks: session.start, classic.SessionStart, session.measure, turn.complete, session.end, ui.render{component=PromptHint}
./register.ts gating hook with .catch: classic.SessionStart
./register.ts calls: $.session.usage (via guardarAgora), $.state.get, $.state.set
./register.ts state writes: status-sessao.cache, status-sessao.custo, status-sessao.custoInicio, status-sessao.gravado, status-sessao.texto
./register.ts state reads: status-sessao.cache, status-sessao.custo, status-sessao.custoInicio, status-sessao.gravado, status-sessao.texto
```

`read` e `update` aparecem como `$.state.get` e `$.state.set`, que são as chamadas que eles fazem por baixo.

Depois dessas linhas, o `validate` faz as verificações do diretório de plugins (o catálogo para onde os plugins são enviados) e mostra o aviso `⚠ ... icon: No icon (ICON_MISSING)`. Esse aviso só importa para quem envia o mod a esse catálogo. Ele não muda o resultado, que continua `✔ Validation passed`.

Na sessão aberta, mande qualquer mensagem. Quando a resposta terminar, os números são atualizados. Depois digite `/clear`: os indicadores continuam na linha, `tarefa` volta para `~$0.00` e `cache-hit` para `--`.

### Os testes

`tests/indicadores.test.tsx` faz o papel do motor: responde `$.session.usage()`, desenha a linha de dicas com o `tail` que o mod montou e dispara os eventos (`$.session.measure`, `$.turn.complete`, `$.session.end` e `$.classic.SessionStart`). Dois testes simulam o `/clear`, um com o total mantido e outro com o total zerado:

```bash
claude plugin test mods/status-sessao
```

```
tests/indicadores.test.tsx:
(pass) mostra os cinco indicadores no fim da linha de dicas
(pass) o custo da tarefa recomeça no /clear quando o motor não zera o total
(pass) o custo da tarefa continua certo quando o motor zera o total no /clear
(pass) números perto de um milhão viram "M", não "1000k"
```

## Para experimentar

- Mostre quando a janela semanal recomeça: cada item de `rateLimits` tem `resetsAt`, uma data em ISO 8601.
- Use `$.ui.toast(...)` dentro de `session.measure` para avisar quando `context.percent` passar de 50: sinal de que a tarefa cresceu demais e um `/clear` sai mais barato.

Próximo: [3. Painel lateral com a árvore de arquivos](03-painel-arvore-de-arquivos.md).
