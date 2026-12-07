# 2. Indicadores de status abaixo do prompt

Neste capítulo você vai construir o mod [`status-sessao`](../mods/status-sessao). Ele acrescenta duas linhas (cinco indicadores numa, o modelo e o esforço na outra), logo abaixo da linha de dicas que o Claude Code já desenha abaixo do prompt (a do `? for shortcuts` e do modo de permissão). Os indicadores são separados entre si por `|`, com o nome em azul e o valor colorido como um semáforo:

```
? for shortcuts
sessão 23% (zera 17:00) | semana 9% | contexto 10% de 0.4M | tarefa ~$0.38 | cache-hit 99.6% (+150)
modelo claude-sonnet-5-5 | esforço medium
```

| Indicador | Verde (ok) | Amarelo (atenção) | Vermelho (ruim) |
|-----------|------------|-------------------|-----------------|
| sessão, semana | menos de 50% | de 50% a 79% | 80% ou mais |
| contexto | menos de 60% | de 60% a 79% | 80% ou mais |
| tarefa | até o custo médio das tarefas anteriores | até o dobro da média | mais que o dobro |
| cache-hit | 80% ou mais | de 50% a 79,9% | menos de 50% |

Um valor `--` fica sem cor, e a `tarefa` também, enquanto não há tarefas anteriores para comparar.

Numa linha própria, os indicadores não são empurrados nem cortados quando a linha de dicas cresce (`esc to interrupt`, o modo de permissão, as pílulas de tarefas em segundo plano).

1. **sessão**: quanto da janela de uso de 5 horas da sua assinatura já foi gasto. Entre parênteses, a hora (no fuso da máquina) em que a janela zera.
2. **semana**: quanto da janela de uso semanal (7 dias) já foi gasto.
3. **contexto**: quanto da janela de compactação a conversa ocupa, em %, e o tamanho da janela em milhões de tokens. É a janela em que o Claude Code compacta a conversa, que pode ser menor que a do modelo: `/autocompact 400k` a põe em 400 mil tokens.
4. **tarefa**: quanto a tarefa atual custou desde o último `/clear`, em dólares. É uma estimativa (por isso o `~`): em assinatura, é o quanto o mesmo uso custaria na API, não o que você paga. Serve para comparar uma tarefa com outra: tarefas parecidas com custos muito diferentes pedem atenção.
5. **cache-hit**: quanto da entrada do último turno veio do cache de prompt, que custa uma fração do preço normal. Entre parênteses, quantos tokens o turno gravou no cache (`+150`, `+18k`); sem gravação, os parênteses somem. Perto de 100% é o normal no meio de uma tarefa. Um número baixo quer dizer que o contexto foi pago de novo por inteiro: depois de uma pausa de mais de 5 minutos, de uma troca de modelo no meio da tarefa ou logo depois de um `/clear`.

Na terceira linha, **modelo** é o modelo da conversa principal, e **esforço** é o nível de raciocínio enviado no último pedido a ele. Antes do primeiro pedido, e logo depois de uma troca de modelo, o esforço é `--`. Uma mudança com `/effort` aparece no pedido seguinte.

Os indicadores mostram o agora. Para avaliar o seu jeito de trabalhar (economia de tokens, cuidado com o contexto, custo de cada tarefa), o mod também guarda o passado e avisa na hora certa (Passo 5):

- **avisos**: uma notificação quando o contexto passa de 60% e de 80%, e outra quando o cache expira e um turno regrava muitos tokens;
- **`| compact 1 | agentes 2`** no fim da linha dos indicadores, só quando a tarefa teve compactações ou subagentes;
- **`/relatorio`**: um painel com o que ocupa o contexto agora, os números da tarefa atual e o histórico das anteriores, com o custo por dia e por pasta.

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
│   └── register.tsx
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
  "version": "0.8.0",
  "author": { "name": "Nilton" },
  "license": "MIT",
  "description": "Mostra numa linha abaixo da linha de dicas do prompt o uso da sessão (limite de 5h) e a hora em que zera, o uso semanal, o uso da janela de compactação, o custo da tarefa desde o /clear e o cache-hit, e noutra linha o modelo e o esforço; avisa quando o contexto enche ou o cache expira; /relatorio abre um painel com a composição do contexto e o histórico de custo das tarefas.",
  "types": "./types/index.d.ts"
}
```

O campo `types` aponta para o contrato do Passo 3b. O `author` diz quem fez o mod; sem ele, o `validate` avisa `No author information provided`.

## Passo 3: o ponto de entrada

`mods/status-sessao/hooks/hooks.json`:

```json
{ "modules": ["./register.tsx"] }
```

O `x` de `.tsx` diz que o arquivo usa JSX (`<Box>`, `<Text>`), a forma de desenhar um painel. Só o painel do `/relatorio` (Passo 5b) usa JSX; o capítulo 3 explica essa forma em detalhe. Até a versão 0.5.3, sem painel, o arquivo era `register.ts`.

## Passo 3b: o contrato do estado

Os números chegam em hooks diferentes e são desenhados em outro. Para passar os valores de um para o outro, o mod os guarda em `$.state`. Todo valor em `$.state` precisa de um contrato, `mods/status-sessao/types/index.d.ts`:

```ts
// Contrato dos valores que o mod guarda em $.state.
// O histórico de tarefas fica em $.store (dura entre sessões), na chave 'tarefas', como Tarefa[].

// Uma tarefa encerrada: do /clear (ou do início da sessão) até o /clear seguinte (ou o fim da sessão).
export type Tarefa = {
  inicio: number        // ms desde 1970, quando a tarefa começou
  fim: number           // ms desde 1970, quando terminou
  pasta: string         // a pasta da sessão: separa as tarefas por repositório
  custo: number         // US$ (estimativa)
  turnos: number        // turnos da conversa principal (os dos subagentes não contam)
  cacheHit: number | null // % da entrada de todos os turnos lida do cache
  picoContexto: number  // maior uso da janela de contexto, em %
  compactacoes: number
  agentes: number       // subagentes iniciados
}

// Um indicador da linha: o nome (azul), o valor (na cor do nível) e uma nota opcional (apagada).
// O nível é o semáforo: 'ok' verde, 'atencao' amarelo, 'ruim' vermelho; null deixa o valor sem cor.
export type Nivel = 'ok' | 'atencao' | 'ruim' | null
export type Indicador = { nome: string; valor: string; nivel: Nivel; nota?: string }

// Uma linha da composição do contexto: "Messages 31.2k", "MCP tools 12.4k"...
export type Parte = { nome: string; tokens: number }

declare module 'claude-code' {
  interface PluginState {
    'status-sessao': {
      medidas: Indicador[] // sessão, semana e contexto; [] antes dos números
      custo: number | null // custo total da sessão em US$ (estimativa), ou null antes do primeiro número
      custoInicio: number // o custo total no último /clear: onde a tarefa atual começou
      cache: number | null // % da entrada do último turno lida do cache (99.6), ou null antes do primeiro turno
      gravado: number | null // tokens que o último turno gravou no cache, ou null antes do primeiro turno
      mediaTarefas: number | null // custo médio das tarefas do histórico (US$), ou null sem histórico

      // A tarefa atual, somada turno a turno (o /clear zera tudo).
      inicioEm: number // ms desde 1970; 0 antes do primeiro número
      turnos: number
      entrada: number // tokens de entrada de todos os turnos
      lidoDoCache: number // desses, os lidos do cache
      picoContexto: number // em %
      compactacoes: number
      agentes: number
      avisoContexto: number // o último limite de contexto avisado (60, 80), ou 0

      // A terceira linha.
      modelo: string | null // o modelo da conversa principal, ou null antes da primeira leitura
      esforco: string | null // o esforço do último pedido ('high'...), ou null antes dele ou em modelo sem esforço

      // O painel do /relatorio.
      relatorioAberto: boolean
      composicao: Parte[] // o que ocupa a janela de contexto agora, do maior para o menor
    }
  }
}
```

O `validate` confere cada chave de `$.state` que o código usa contra esse contrato. Os seis primeiros valores servem aos indicadores (Passo 4); os outros, ao Passo 5. O arquivo só pode declarar tipos, e `Indicador`, `Nivel`, `Tarefa` e `Parte` são importados pelo código com `import type { Indicador, Nivel, Parte, Tarefa } from '../types'`.

`medidas` guarda os três primeiros indicadores já prontos, cada um como um `Indicador`: o nome, o valor em texto e o `nivel` do semáforo. Até a 0.6.1 o mod guardava aqui uma string pronta (`texto`), mas uma string não diz que pedaço é o nome e que pedaço é o valor, e cada pedaço agora tem a sua cor.

## Passo 4: o código

O arquivo completo está em [`mods/status-sessao/hooks/register.tsx`](../mods/status-sessao/hooks/register.tsx). Este passo explica os cinco indicadores, em quatro partes; o Passo 5 explica o resto.

### 4a. De onde vêm os números

`$.session.usage()` devolve os mesmos números que a status line do Claude Code usa:

```ts
const usage = await $.session.usage({ breakdown: 'summary' })
```

| Campo | Significado |
|-------|-------------|
| `context.tokens` | tokens que a conversa ocupa agora (vazio antes da primeira resposta) |
| `context.window` | tamanho da janela de contexto do modelo |
| `context.percent` | `tokens / window` em %, de 0 a 100 |
| `context.breakdown.rawMaxTokens` | a janela de compactação, que o mod usa no lugar de `window`. Só vem quando a chamada pede `breakdown` (Passo 5b) |
| `rateLimits` | lista de janelas de uso. Cada uma tem `kind` (`five_hour`, `seven_day`), `percentUsed` e `resetsAt`, a hora em que zera |
| `cost.usd` | custo total da sessão em dólares, o mesmo que `/cost` mostra. É uma estimativa, não a cobrança |

A lista `rateLimits` fica vazia se você não usa uma assinatura ou se nenhuma resposta chegou ainda. Por isso o mod mostra `--` nesses casos.

O cache vem de outro lugar: o evento `turn.complete`, no fim de cada turno, traz em `e.usage` os tokens de entrada do turno, separados em três:

| Campo | Significado |
|-------|-------------|
| `input_tokens` | entrada paga pelo preço normal |
| `cache_read_input_tokens` | entrada lida do cache, com desconto |
| `cache_creation_input_tokens` | entrada gravada no cache agora, para os próximos turnos lerem |

Esses números somam todas as requisições do turno: um turno com chamadas de ferramenta faz várias, e o `e.usage` traz o total delas. O que fica de fora é o que acontece fora de um turno. Se o Claude Code faz alguma requisição entre um turno e outro, a gravação dela não aparece no `(+Nk)` de nenhum turno. Por isso o turno seguinte pode mostrar `cache-hit 100.0% (+9)` mesmo que a conversa tenha crescido mais de mil tokens: o trecho novo já estava no cache quando o turno começou. O custo de `tarefa` também pode não incluí-las: `$.session.usage()` soma as respostas da sessão, as chamadas de `$.model` dos mods e as do classificador do auto mode, mas deixa de fora as outras consultas laterais do engine.

### 4b. Funções que montam os indicadores

```ts
const curto = (n: number) =>
  n >= 999_500
    ? `${+(n / 1_000_000).toFixed(1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(n >= 99_950 ? 0 : 1)}k`
      : `${n}`

const LIMITES_JANELA = [50, 80] as const // % de uso das janelas de 5h e de 7 dias: amarelo, vermelho
const LIMITES_CONTEXTO = [60, 80] as const
const CACHE_BOM = 80 // % de cache-hit de um turno normal
const CACHE_RUIM = 50 // abaixo disto, depois de um turno bom, o cache expirou
const COR = { ok: 'success', atencao: 'warning', ruim: 'error' } as const

const nivelAlto = (v: number, atencao: number, ruim: number): Nivel => (v >= ruim ? 'ruim' : v >= atencao ? 'atencao' : 'ok')
const nivelBaixo = (v: number, atencao: number, ruim: number): Nivel => (v < ruim ? 'ruim' : v < atencao ? 'atencao' : 'ok')

const reinicio = (iso: string | undefined) => (iso ? ` (zera ${hora(Date.parse(iso))})` : undefined)

const indicadorJanela = (limites: SessionRateLimit[], kind: string, nome: string): Indicador => {
  const janela = limites.find(l => l.kind === kind)
  return janela
    ? {
        nome,
        valor: `${janela.percentUsed}%`,
        nivel: nivelAlto(janela.percentUsed, ...LIMITES_JANELA),
        // Só a janela de 5h mostra a hora: a semanal reinicia em outro dia.
        nota: kind === 'five_hour' ? reinicio(janela.resetsAt) : undefined,
      }
    : { nome, valor: '--', nivel: null }
}

const naJanelaDeCompact = (ctx: SessionContextUsage, janela: number | undefined): SessionContextUsage =>
  janela === undefined
    ? ctx
    : {
        tokens: ctx.tokens,
        window: janela,
        percent: ctx.tokens === undefined ? undefined : Math.round((ctx.tokens / janela) * 100),
      }

const emMilhoes = (n: number) => `${+(n / 1_000_000).toFixed(2)}M`

const indicadorContexto = (ctx: SessionContextUsage): Indicador =>
  ctx.tokens === undefined
    ? { nome: 'contexto', valor: `-- de ${emMilhoes(ctx.window)}`, nivel: null }
    : {
        nome: 'contexto',
        valor: `${ctx.percent ?? 0}% de ${emMilhoes(ctx.window)}`,
        nivel: nivelAlto(ctx.percent ?? 0, ...LIMITES_CONTEXTO),
      }

const indicadorTarefa = (custo: number | null, inicio: number, media: number | null): Indicador => {
  if (custo === null) return { nome: 'tarefa', valor: '--', nivel: null }
  const gasto = Math.max(0, custo - inicio)
  const nivel: Nivel = !media ? null : gasto > 2 * media ? 'ruim' : gasto > media ? 'atencao' : 'ok'
  return { nome: 'tarefa', valor: `~$${gasto.toFixed(2)}`, nivel }
}

const inicioDaTarefa = (custoAgora: number | null, custoNoClear: number) =>
  custoAgora !== null && custoAgora < custoNoClear ? 0 : custoNoClear

const indicadorCache = (pct: number | null, gravado: number | null): Indicador =>
  pct === null
    ? { nome: 'cache-hit', valor: '--', nivel: null }
    : {
        nome: 'cache-hit',
        valor: `${pct.toFixed(1)}%`,
        nivel: nivelBaixo(pct, CACHE_BOM, CACHE_RUIM),
        nota: gravado ? ` (+${curto(gravado)})` : undefined,
      }

const porcento = (lido: number, total: number) => (total === 0 ? null : Math.round((lido / total) * 1000) / 10)
const entradaDoTurno = (u: TurnUsage) => u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
```

São funções comuns, sem nada do Claude Code. Cada indicador vira um objeto `{ nome, valor, nivel, nota }`, e o hook que desenha só precisa dar uma cor a cada campo.

- **`curto`** escreve um número de tokens de forma curta: `150` fica `150`, `41234` fica `41.2k`, `200000` fica `200k` e `1000000` fica `1M`. Acima de 100 mil, o `k` vai sem casa decimal. Os limites `99_950` e `999_500` ficam onde o arredondamento muda de unidade: sem eles, `999_950` viraria `1000k` em vez de `1M`. O `+` na frente de `toFixed(1)` tira o `.0` que sobraria (`"1.0"` vira `1`, e o texto fica `1M`).
- **`LIMITES_JANELA`, `LIMITES_CONTEXTO`, `CACHE_BOM`, `CACHE_RUIM`** são os limites do semáforo. Os do contexto e do cache são os mesmos dos avisos (Passo 5c). O `as const` faz o TypeScript saber que a lista tem exatamente dois números, e então `...LIMITES_JANELA` pode preencher os dois últimos argumentos de `nivelAlto`.
- **`COR`** traduz o nível para uma cor do tema do Claude Code: `success` (verde), `warning` (amarelo) e `error` (vermelho). Uma chave do tema acompanha o tema escolhido em `/theme`, claro ou escuro. Uma cor bruta como `'green'` também é aceita, mas fica igual em qualquer tema.
- **`nivelAlto`** e **`nivelBaixo`** são o semáforo. `nivelAlto(85, 50, 80)` dá `'ruim'`: acima do limite de atenção é amarelo, acima do limite ruim é vermelho. `nivelBaixo` é o contrário, para o cache-hit, em que o ruim é o valor baixo.
- **`reinicio`** transforma `resetsAt`, uma data em ISO 8601, em ` (zera 17:00)`. `Date.parse` lê a data, e `hora` (a mesma das datas do relatório) a escreve no fuso da máquina.
- **`emMilhoes`** escreve o tamanho da janela em milhões (`0.4M`, `1M`). O indicador mostra só a porcentagem e esse tamanho, para a linha ficar curta.
- **`naJanelaDeCompact`** troca a janela do modelo pela de compactação e refaz a porcentagem. Até a 0.7.0 o mod usava `context.window`: num modelo com janela de 1M compactando em 400k, o indicador mostrava menos da metade do uso real. As cores e os avisos usam a porcentagem nova.
- **`indicadorJanela`** serve para as duas janelas de uso: recebe a lista, o `kind` que procura e o nome que aparece na tela. `indicadorJanela(limites, 'five_hour', 'sessão')` dá `{ nome: 'sessão', valor: '23%', nivel: 'ok' }`. Só a de 5 horas ganha a nota com a hora: a semanal reinicia em outro dia. Sem a janela na lista, o valor é `--` e o nível é `null`, sem cor.
- **`indicadorTarefa`** subtrai do custo total o início da tarefa. O `Math.max(0, ...)` impede um valor negativo. A cor compara o gasto com `media`, o custo médio das tarefas do histórico (Passo 5a). Uma tarefa custa diferente de outra conforme o trabalho, então não existe um limite fixo em dólares que sirva para todo mundo: a comparação com o seu próprio histórico diz se esta tarefa está saindo mais cara que o seu normal. Sem histórico, `media` é `null` e `!media` deixa o valor sem cor.
- **`inicioDaTarefa`** decide onde a tarefa começa, uma vez só, logo depois do `/clear`. Se o total lido nessa hora é *menor* que o total do fim da tarefa anterior, o Claude Code zerou o total no `/clear`, e a tarefa começa do zero. Senão, ela começa no total do fim da anterior. Até a 0.5.2 essa comparação ficava em `indicadorTarefa` e era refeita a cada desenho. Com o total zerado, ela dava certo só até a tarefa nova passar do custo da anterior: daí em diante a conta voltava a subtrair o início antigo.
- **`indicadorCache`** põe o `(+Nk)` em `nota`, que é desenhada apagada depois do valor, só quando o turno gravou alguma coisa: `0` é falso em JavaScript, então `gravado ? ... : undefined` some com os parênteses tanto para `0` quanto para `null`.
- **`porcento(lido, total)`** dá a taxa de acerto do cache: a parte lida do cache dividida pela entrada inteira, com uma casa decimal. Multiplicar por 1000, arredondar e dividir por 10 transforma 0.99612 em 99.6. `toFixed(1)` mostra a casa decimal mesmo quando ela é zero (`100.0%`). A mesma função serve para um turno e para a tarefa inteira (Passo 5a).
- **`entradaDoTurno`** soma os três tipos de entrada de um turno: a sem cache, a lida e a gravada.

### 4c. Os átomos que guardam os valores

```ts
import { atom, read, update } from 'claude-code'

const medidas = atom({ plugin: 'status-sessao', key: 'medidas' } as const, [])
const custo = atom({ plugin: 'status-sessao', key: 'custo' } as const, null)
const custoInicio = atom({ plugin: 'status-sessao', key: 'custoInicio' } as const, 0)
const cache = atom({ plugin: 'status-sessao', key: 'cache' } as const, null)
const gravado = atom({ plugin: 'status-sessao', key: 'gravado' } as const, null)
const mediaTarefas = atom({ plugin: 'status-sessao', key: 'mediaTarefas' } as const, null)
const modelo = atom({ plugin: 'status-sessao', key: 'modelo' } as const, null)
const esforco = atom({ plugin: 'status-sessao', key: 'esforco' } as const, null)

const montar = (limites: SessionRateLimit[], ctx: SessionContextUsage) => [
  indicadorJanela(limites, 'five_hour', 'sessão'),
  indicadorJanela(limites, 'seven_day', 'semana'),
  indicadorContexto(ctx),
]
```

- **`atom(ref, inicial)`** dá nome a um valor em `$.state`: o plugin, a chave (a mesma do contrato) e o valor antes da primeira escrita.
- **`update($, atom, fn)`** grava um valor novo. Tudo o que leu esse átomo é desenhado de novo.
- **`read($, atom)`** lê o valor guardado.

As duas devolvem uma `Promise`: o hook que as chama precisa ser `async` e usar `await`. Sem o `await`, `read` entrega a `Promise` em vez do valor, e a linha mostra `[object Promise]`.

O Passo 5 acrescenta mais átomos, um para cada chave nova do contrato, escritos da mesma forma.

`custo`, `custoInicio`, `cache`, `gravado` e `mediaTarefas` guardam números, não indicadores prontos: `tarefa` e `cache-hit` são montados na hora do desenho. Assim, quando um `/clear` muda o início da tarefa, a linha mostra `tarefa ~$0.00` na hora, sem esperar os próximos números.

### 4d. Os hooks dos indicadores

Algumas linhas destes hooks servem ao Passo 5 e são explicadas lá; os itens depois do código dizem quais.

```ts
// Lê os números atuais, guarda e devolve o custo: usado no início da sessão e depois de um /clear.
// Também calcula a média do histórico, que a cor da tarefa usa: o /clear acabou de pôr uma tarefa nele.
async function guardarAgora($: EngineInterface) {
  // 'summary' traz a janela de compactação (rawMaxTokens) estimando localmente: não chama a API.
  const usage = await $.session.usage({ breakdown: 'summary' })
  const usd = usage.cost?.usd ?? null
  const ctx = naJanelaDeCompact(usage.context, usage.context.breakdown?.rawMaxTokens)
  await update($, medidas, () => montar(usage.rateLimits, ctx))
  const nomeDoModelo = await $.session.model()
  await update($, modelo, () => nomeDoModelo)
  await update($, custo, () => usd)
  const lista = await lerTarefas($).catch(() => [])
  await update($, mediaTarefas, () => (lista.length ? lista.reduce((s, t) => s + t.custo, 0) / lista.length : null))
  if ((await read($, inicioEm)) === 0) {
    const agora = await $.clock.now()
    await update($, inicioEm, () => agora)
  }
  return usd
}

// O $.state é da conversa: o /clear começa outra e os valores voltam ao inicial.
// Esta variável do módulo sobrevive ao /clear e leva o início da tarefa para a conversa nova.
let inicioDaProxima = 0
// O esforço também atravessa o /clear: ele só é conhecido de novo no próximo pedido ao modelo.
let ultimoEsforco: string | null = null

export const register: Register = on => {
  // Ao iniciar a sessão (e a cada recarga do mod), guarda os valores atuais e registra o /relatorio.
  on('session.start', async ($, e, next) => {
    await guardarAgora($)
    await $.command.register({ name: 'relatorio', description: 'Abre ou fecha o relatório de uso: contexto, tarefa atual e histórico' })
    if (!(await $.ui.panes()).some(p => p.id === PAINEL)) await update($, relatorioAberto, () => false)
    return next(e)
  })

  // Depois de um /clear não vem session.start: vem o SessionStart dos hooks clássicos, com source 'clear'.
  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear') {
      const usd = await guardarAgora($)
      await update($, custoInicio, () => inicioDaTarefa(usd, inicioDaProxima))
      await update($, esforco, () => ultimoEsforco)
    }
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, a conversa nova começa mesmo assim

  // O motor dispara 'session.measure' quando os números mudam (após cada turno).
  on('session.measure', async ($, e, next) => {
    // O evento traz a janela do modelo; a de compactação vem da composição.
    const janela = await $.session
      .usage({ breakdown: 'summary' })
      .then(u => u.context.breakdown?.rawMaxTokens)
      .catch(() => undefined)
    const ctx = naJanelaDeCompact(e.context, janela)
    await update($, medidas, () => montar(e.rateLimits, ctx))
    await update($, custo, () => e.cost?.usd ?? null)
    const pct = ctx.percent
    if (pct !== undefined) {
      await update($, picoContexto, pico => Math.max(pico, pct))
      await avisarContexto($, pct)
    }
    return next(e)
  })

  // Cada pedido ao modelo diz qual modelo e qual esforço vão nele. Os de subagentes não contam.
  // 'turn.step' transmite a resposta aos pedaços: o hook é um gerador, e 'yield* next(e)' os repassa.
  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) {
      ultimoEsforco = e.effort === undefined ? null : String(e.effort)
      await update($, modelo, () => e.model).catch(() => undefined) // o pedido segue mesmo assim
      await update($, esforco, () => ultimoEsforco).catch(() => undefined)
    }
    return yield* next(e)
  })

  // Uma troca de modelo (/model) aparece na hora; o esforço do modelo novo só no próximo pedido.
  on('classic.PostModelSwitch', async ($, e, next) => {
    await guardarAgora($)
    ultimoEsforco = null
    await update($, modelo, () => e.to_model)
    await update($, esforco, () => null)
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, a troca acontece mesmo assim

  // O /autocompact muda a janela de compactação: relê os números depois dele.
  on('command.run', { command: 'autocompact' }, async ($, e, next) => {
    const r = await next(e)
    await guardarAgora($).catch(() => undefined) // o comando já rodou: só o indicador atrasa
    return r
  }).catch(($, e, next) => next(e)) // se o hook falhar, o comando roda mesmo assim

  // Ao fim de cada turno, 'e.usage' traz os tokens de entrada: lidos do cache, gravados nele ou nenhum dos dois.
  // Só os turnos da conversa principal contam: um subagente (e.agentId) tem o cache e o contexto dele.
  on('turn.complete', async ($, e, next) => {
    const u = e.usage
    if (u && !e.agentId) {
      const anterior = await read($, cache)
      const agora = porcento(u.cache_read_input_tokens, entradaDoTurno(u))
      await update($, cache, () => agora)
      await update($, gravado, () => u.cache_creation_input_tokens)
      await update($, turnos, n => n + 1)
      await update($, entrada, n => n + entradaDoTurno(u))
      await update($, lidoDoCache, n => n + u.cache_read_input_tokens)
      // Um turno bom seguido de um ruim, regravando muito: o cache expirou (uma pausa longa, por exemplo).
      if (anterior !== null && anterior >= CACHE_BOM && agora !== null && agora < CACHE_RUIM && u.cache_creation_input_tokens >= REGRAVACAO) {
        $.ui.toast(`Cache expirado: este turno regravou ${curto(u.cache_creation_input_tokens)} tokens no cache, que custam mais que tokens lidos dele.`)
      }
      if (await read($, relatorioAberto)) await lerComposicao($)
    }
    return next(e)
  })

  // Um /clear encerra a conversa com reason 'clear': a tarefa seguinte começa aqui.
  // Em qualquer fim (o /clear, sair do Claude Code), a tarefa que termina vai para o histórico.
  on('session.end', async ($, e, next) => {
    await guardarTarefa($).catch(() => undefined) // sem histórico, a sessão termina mesmo assim
    if (e.reason === 'clear') {
      inicioDaProxima = (await read($, custo)) ?? 0
      await update($, custoInicio, () => inicioDaProxima)
      await update($, cache, () => null)
      await update($, gravado, () => null)
    }
    return next(e)
  })

  // A linha de dicas abaixo do prompt ("? for shortcuts", o modo de permissão...).
  // O hook devolve uma coluna: em cima, a linha do motor como ele a desenha (await next(e));
  // embaixo, a linha dos indicadores e a do modelo. Assim a linha do motor pode crescer sem empurrá-las.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const m = await read($, medidas)
    if (m.length === 0) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const lista = [
      ...m,
      indicadorTarefa(await read($, custo), await read($, custoInicio), await read($, mediaTarefas)),
      indicadorCache(await read($, cache), await read($, gravado)),
    ]
    // Compactações e subagentes só aparecem quando há algum. São contagens: sem semáforo.
    const comp = await read($, compactacoes)
    const ag = await read($, agentes)
    if (comp) lista.push({ nome: 'compact', valor: `${comp}`, nivel: null })
    if (ag) lista.push({ nome: 'agentes', valor: `${ag}`, nivel: null })

    // Cada indicador vira trechos de Text: o nome em azul, o valor na cor do nível, a nota e o "|" apagados.
    // As cores são chaves do tema do Claude Code: acompanham o tema claro ou escuro.
    const trechos = lista.flatMap((ind, i) => [
      ...(i > 0 ? [<Text dimColor>{' | '}</Text>] : []),
      <Text color="suggestion">{ind.nome}</Text>,
      ' ',
      ind.nivel ? <Text color={COR[ind.nivel]}>{ind.valor}</Text> : ind.valor,
      ...(ind.nota ? [<Text dimColor>{ind.nota}</Text>] : []),
    ])
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Text wrap="truncate-end">{trechos}</Text>
        <Text wrap="truncate-end">
          <Text color="suggestion">modelo</Text> {(await read($, modelo)) ?? '--'}
          <Text dimColor>{' | '}</Text>
          <Text color="suggestion">esforço</Text> {(await read($, esforco)) ?? '--'}
        </Text>
      </Box>
    )
  })
}
```

Entre o `session.end` e o `ui.render` o arquivo tem mais hooks (`session.compact`, `agent.spawn`, `command.run`, `ui.close` e o painel), todos do Passo 5.

`EngineInterface`, o tipo do `$`, entra no `import type` do começo do arquivo, ao lado de `Register`.

- **`session.start`** roda quando a sessão começa e a cada recarga do mod. O hook *pede* os números com `$.session.usage()` e os guarda (`guardarAgora`). `guardarAgora` também calcula `mediaTarefas`, o custo médio das tarefas do histórico, para a cor de `tarefa`. Como ela roda de novo depois de cada `/clear`, a média já inclui a tarefa que o `/clear` acabou de encerrar. O `.catch(() => [])` deixa a média de fora se o `$.store` falhar, em vez de impedir os indicadores. As outras duas linhas registram o `/relatorio` e conferem se o painel dele ainda existe (Passo 5b).
- **`classic.SessionStart`** é o evento `SessionStart` dos hooks clássicos (os do `settings.json`), que um mod também pode ouvir. Depois de um `/clear`, ele chega com `e.source === 'clear'`. É a única forma de o mod saber que a conversa nova começou, porque o `session.start` não roda de novo. O `.catch` deixa a conversa nova começar mesmo se o hook falhar: sem ele, o `validate` avisa `gating hook without .catch`. Veja o quadro abaixo.
- **`session.measure`** é disparado pelo Claude Code quando os números mudam: depois de cada turno, quando uma janela de uso sobe um ponto inteiro ou quando o custo cresce. Os números já chegam em `e`; o hook só pede a janela de compactação, que o evento não traz.
- **`turn.step`** roda antes de cada pedido ao modelo, e `e` traz o `model` e o `effort` que vão nele. É a fonte do esforço realmente usado: o `settings.json` pode dizer uma coisa e a sessão usar outra. A resposta chega aos pedaços, então o hook é um gerador (`async function*`), e `yield* next(e)` repassa os pedaços. `ultimoEsforco`, uma variável do módulo, leva o valor através do `/clear`.
- **`classic.PostModelSwitch`** roda depois de uma troca de modelo. O mod mostra o modelo novo (`e.to_model`), relê a janela de compactação, que pode mudar com o modelo, e apaga o esforço.
- **`command.run` em `autocompact`** deixa o comando do Claude Code rodar (`next(e)`) e relê os números, para o total do `contexto` mudar na hora.
- **`turn.complete`** roda no fim de cada turno e guarda a taxa de acerto do cache e os tokens gravados (`cache_creation_input_tokens`). `e.usage` pode faltar (um turno interrompido antes da resposta, por exemplo), por isso o `if`. O evento também chega no fim de cada turno de um **subagente**, com `e.agentId`. Um subagente começa com o contexto vazio, então o cache-hit dele é baixo e diz nada sobre a sua conversa. Até a 0.5.3 o mod não fazia essa distinção, e um subagente fazia o indicador cair para perto de 0%. O `!e.agentId` deixa esses turnos de fora. As somas (`turnos`, `entrada`, `lidoDoCache`) e o aviso de cache expirado são do Passo 5.
- **`session.end`** roda quando a conversa termina. Um `/clear` chega aqui com `e.reason === 'clear'`. O hook guarda o custo daquele momento como início da próxima tarefa e apaga os números de cache do turno anterior. A primeira linha, `guardarTarefa`, vale para qualquer fim (Passo 5a).
- **`ui.render` em `PromptHint`** é chamado quando o Claude Code desenha a linha de dicas abaixo do prompt. O hook devolve uma árvore própria: um `Box` em coluna (`flexDirection="column"`) com três linhas. A primeira é `await next(e)`, a linha de dicas exatamente como o Claude Code (e qualquer mod abaixo deste) a desenharia; ela continua mudando sozinha (`esc to interrupt` durante um turno, o modo de permissão). A segunda é um `Text` com os indicadores, e a terceira, um `Text` com o modelo e o esforço. `Box` e `Text` vêm de `$.ui.resolve(e)`, a tabela de elementos da superfície que está desenhando. Antes dos primeiros números, `medidas` é `[]` e o hook passa `e` sem mudança.
- **`lista`** junta os três indicadores guardados com `tarefa` e `cache-hit`, montados agora. `compact` e `agentes` entram só quando há algum (Passo 5d), com `nivel: null`: são contagens, sem um "bom" ou "ruim".
- **`trechos`** transforma cada indicador em pedaços: o `|` apagado (`dimColor`) antes de todos menos o primeiro, o nome num `Text` com `color="suggestion"` (o azul do tema), um espaço, o valor num `Text` com a cor do nível (ou sem `Text`, sem cor, quando `nivel` é `null`) e a nota apagada. `flatMap` junta os pedaços de todos os indicadores numa lista só, que vira os filhos de um `Text`. Um `Text` dentro de outro continua na mesma linha: é assim que uma linha tem várias cores. Se a janela for estreita, `wrap="truncate-end"` corta o fim em vez de quebrar em duas linhas.

> **O que o `/clear` apaga.** O `/clear` encerra a conversa e o processo continua com outro id de sessão. Os valores em `$.state` são da conversa: na nova, todos os átomos voltam ao valor inicial. Sem o hook `classic.SessionStart`, `texto` voltava a `''` e os indicadores sumiam até o `session.measure` do primeiro turno. Por isso o início da tarefa passa por `inicioDaProxima`, uma variável do módulo: ela sobrevive ao `/clear` (o módulo continua carregado), mas não a uma recarga do mod.

> Na versão 0.1.0 o mod usava `$.ui.status(texto)`. Essa chamada é mais simples, mas desenha uma linha própria, acima da linha de dicas. Da 0.2.0 à 0.6.0 o mod usava `e.props.tail`, um texto que o Claude Code desenha no fim da própria linha de dicas: tudo ficava numa linha só, mas quando a linha de dicas crescia ela empurrava os indicadores para a direita e o fim deles era cortado. Desde a 0.6.1 os indicadores ficam numa linha própria, abaixo da linha de dicas. As cores vieram na 0.7.0: um `tail` é um texto só, desenhado apagado, e não teria como dar uma cor a cada pedaço.

## Passo 5: medir o workflow

Os indicadores respondem "como está agora?". Para melhorar o jeito de trabalhar, faltam três coisas: lembrar das tarefas anteriores, mostrar para onde vai o contexto e avisar no momento em que algo sai do normal.

### 5a. O histórico de tarefas

Uma **tarefa** vai de um `/clear` (ou do início da sessão) até o `/clear` seguinte (ou o fim da sessão). Ao longo dela, o `turn.complete` do Passo 4d soma os turnos e os tokens de entrada, e o `session.measure` guarda o maior uso de contexto (`picoContexto`). Quando ela termina, o `session.end` chama `guardarTarefa`:

```ts
// A tarefa que termina agora, com os números somados turno a turno.
async function tarefaAtual($: EngineInterface): Promise<Tarefa> {
  const custoTotal = await read($, custo)
  return {
    inicio: await read($, inicioEm),
    fim: await $.clock.now(),
    pasta: await $.session.cwd(),
    // Arredondado a centésimos de centavo: a subtração deixa resíduos como 0.3999999999999999.
    custo: custoTotal === null ? 0 : Math.round(Math.max(0, custoTotal - (await read($, custoInicio))) * 10_000) / 10_000,
    turnos: await read($, turnos),
    cacheHit: porcento(await read($, lidoDoCache), await read($, entrada)),
    picoContexto: await read($, picoContexto),
    compactacoes: await read($, compactacoes),
    agentes: await read($, agentes),
  }
}

// O $.store só guarda JSON; uma lista estragada (de outra versão) é lida como vazia.
async function lerTarefas($: EngineInterface): Promise<Tarefa[]> {
  const guardado = await $.store.get(CHAVE_TAREFAS)
  return Array.isArray(guardado) ? (guardado as Tarefa[]) : []
}

async function guardarTarefa($: EngineInterface) {
  const tarefa = await tarefaAtual($)
  if (tarefa.turnos === 0) return // uma sessão aberta e fechada sem conversa não é tarefa
  const lista = await lerTarefas($)
  await $.store.set(CHAVE_TAREFAS, [...lista, tarefa].slice(-MAX_TAREFAS))
}
```

- **`$.store`** é a memória do mod que dura entre sessões. `$.state` é da conversa e some no `/clear`; `$.store` continua lá amanhã. Ele guarda JSON: `get(chave)` devolve o valor (ou `undefined`) e `set(chave, valor)` grava. Não há contrato para ele, então o código confere o que leu (`Array.isArray`).
- **`$.clock.now()`** dá a hora em milissegundos. Pedir a hora ao `$` deixa os testes controlarem o relógio (`mock.clock`, na seção de testes). `inicioEm` é gravado uma vez por tarefa, no `guardarAgora` (Passo 4d), quando ainda vale `0`.
- **`cacheHit`** da tarefa é a soma do que foi lido do cache dividida pela soma da entrada, em todos os turnos. Uma média das porcentagens de cada turno daria o mesmo peso a um turno de 2 mil tokens e a um de 150 mil.
- **`.slice(-MAX_TAREFAS)`** guarda só as últimas 500 tarefas. O `$.store` aceita até 4 MiB de JSON por mod; 500 tarefas dão cerca de 100 kB.
- O `session.end` chama `guardarTarefa(...).catch(() => undefined)`: se gravar falhar, a sessão termina mesmo assim.

### 5b. O `/relatorio`

O histórico só serve se der para olhá-lo. O comando `/relatorio` abre um painel como este (os nomes das categorias do contexto são os que o Claude Code usa no `/context`):

```
Contexto agora
Messages                31.2k  58%
System tools            12.4k  23%
...

Esta tarefa
$0.42 · 12 turnos · cache-hit 96% · pico do contexto 38%
0 compactações · 1 subagentes

Últimas tarefas
início      pasta            custo  turnos cache pico compact
30/11 09:12 mods-tutorial    $1.25      8   97%  44%       1

Últimos 7 dias
30/11   3 tarefas    $2.10

Por pasta
mods-tutorial          3 tarefas    $2.10 · média $0.70
```

```ts
on('command.run', { command: 'relatorio' }, async $ => {
  if (await read($, relatorioAberto)) {
    await fecharRelatorio($)
    return { text: 'Relatório de uso fechado.' }
  }
  await abrirRelatorio($)
  return { text: 'Relatório de uso aberto.' }
})
```

**Por que um painel, e não o texto do comando?** O `text` que um `command.run` devolve entra na conversa, e o Claude o lê no turno seguinte. Um relatório de 30 linhas em texto custaria tokens a cada turno até o próximo `/clear`, que é o contrário do que o mod quer medir. O painel fica fora da conversa: o modelo não o vê.

O painel lê o contexto de agora com `lerComposicao`:

```ts
// Lê o que ocupa a janela de contexto, como o /context mostra. 'summary' estima localmente: não chama a API.
async function lerComposicao($: EngineInterface) {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const partes: Parte[] = (usage.context.breakdown?.categories ?? [])
    .filter(c => c.kind !== 'deferred' && c.tokens > 0)
    .map(c => ({ nome: c.name, tokens: c.tokens }))
  await update($, composicao, () => partes)
}
```

- **`$.session.usage({ breakdown })`** traz a mesma divisão que o comando `/context` mostra: mensagens, system prompt, ferramentas, ferramentas de MCP, arquivos de memória, espaço livre. Com `'summary'`, a conta é uma estimativa feita na sua máquina, sem chamar a API. Com `'full'`, o Claude Code mandaria uma requisição de contagem de tokens por ferramenta: mais exata e mais lenta.
- **`kind !== 'deferred'`** tira as ferramentas que só são carregadas quando usadas: elas não ocupam o contexto agora.
- Uma linha grande de **MCP tools** é um bom achado: cada servidor MCP conectado põe a descrição das ferramentas dele em todo turno. Desconectar os que a tarefa não usa libera contexto.
- O painel lê a composição ao abrir e no fim de cada turno, enquanto está aberto (a última linha do `turn.complete`, Passo 4d).

O desenho usa `Box` e `Text` e lê o histórico do `$.store` (`lerTarefas`). As colunas são alinhadas com `padEnd` e `padStart`, porque o terminal usa letras de largura fixa. O código completo está no hook `ui.render` com `requestId: PAINEL` do `register.tsx`. A forma de desenhar um painel (`$.ui.open`, o hook `Pane`, `ui.close` e `$.ui.panes`) é a mesma do capítulo 3.

### 5c. Os avisos

Um número na linha de dicas só ajuda se você olhar para ele. Dois casos pedem atenção na hora, e o mod mostra uma notificação com `$.ui.toast(texto)`:

```ts
// Quando o contexto passa de 60% ou 80%, avisa uma vez. Se ele desce (um /compact), pode avisar de novo.
async function avisarContexto($: EngineInterface, pct: number) {
  const limite = [...LIMITES_CONTEXTO].reverse().find(l => pct >= l) ?? 0
  const avisado = await read($, avisoContexto)
  if (limite === avisado) return
  await update($, avisoContexto, () => limite)
  if (limite > avisado) $.ui.toast(`Contexto em ${pct}%: /compact resume a conversa; /clear começa uma tarefa nova.`)
}
```

- **Contexto cheio.** Quanto maior o contexto, mais caro cada turno (toda a conversa é reenviada) e mais perto da compactação automática, que resume a conversa e pode perder detalhes. `avisarContexto` acha o maior limite já passado (`[60, 80]`, de trás para a frente) e compara com o último avisado (`avisoContexto`). O aviso sai só quando o limite **sobe**: a 61%, a 65% e a 70% você recebe um aviso só. Se o contexto desce (depois de um `/compact`), `avisoContexto` desce junto, e o aviso pode voltar.
- **Cache expirado.** No `turn.complete` (Passo 4d), um turno com cache-hit de pelo menos 80% seguido de um abaixo de 50%, gravando 10 mil tokens ou mais, quer dizer que o cache venceu: a conversa inteira foi paga de novo, pelo preço de gravação, que é maior que o normal. O caso típico é uma pausa longa no meio da tarefa.

Os limites ficam em constantes no começo do arquivo (`LIMITES_CONTEXTO`, `CACHE_BOM`, `CACHE_RUIM`, `REGRAVACAO`), fáceis de ajustar. As cores do Passo 4b usam as mesmas constantes, então o valor fica amarelo no mesmo momento em que o aviso aparece.

### 5d. Compactações e subagentes

```ts
// Compactações da conversa principal (/compact ou automática); 'precompute' é só um cálculo adiantado.
// A contagem vem depois do next: um /compact vetado (skip) não conta.
on('session.compact', async ($, e, next) => {
  const r = await next(e)
  if (e.trigger !== 'precompute' && !e.agentId && !('skip' in r)) {
    await update($, compactacoes, n => n + 1).catch(() => undefined) // a compactação já aconteceu: só a contagem se perde
  }
  return r
}).catch(($, e, next) => next(e)) // se o hook falhar antes do next, a compactação acontece mesmo assim

// Subagentes iniciados (a ferramenta Agent, /fork...). Só conta: quem decide o modelo é o motor.
on('agent.spawn', async ($, e, next) => {
  await update($, agentes, n => n + 1)
  return next(e)
}).catch(($, e, next) => next(e)) // se a contagem falhar, o subagente começa mesmo assim
```

- **`session.compact`** roda antes de cada compactação. `e.trigger` diz a origem: `manual` (`/compact`), `auto` (o contexto encheu), `plugin` (um mod pediu) ou `precompute` (um cálculo adiantado, que não muda a conversa e por isso não conta). O hook chama `next(e)` primeiro e só conta depois: se algo abaixo vetou a compactação, a resposta traz `skip`, e nada aconteceu.
- **`agent.spawn`** roda antes de cada subagente. Um subagente não pesa no seu contexto, mas custa: ele lê arquivos e responde por conta própria. Muitos subagentes numa tarefa simples são um sinal de desperdício.
- Os dois hooks podem **bloquear** uma ação (`{ skip }`, `{ deny }`). Por isso o `.catch`: se o mod falhar, a compactação e o subagente seguem como se o mod não existisse. Sem ele, o `validate` avisa `gating hook without .catch`.

Muitas compactações numa tarefa mostram que ela é longa demais para uma conversa só: dividir em tarefas menores, com `/clear` entre elas, sai mais barato e perde menos detalhes.

## Passo 6: conferir e rodar

```bash
claude plugin validate mods/status-sessao
claude --plugin-dir mods/status-sessao
```

O `validate` deve listar:

```
./register.tsx hooks: session.start, classic.SessionStart, session.measure, turn.step, classic.PostModelSwitch, command.run{command=autocompact}, turn.complete, session.compact, agent.spawn, session.end, command.run{command=relatorio}, ui.close, ui.render{component=Pane, requestId=relatorio} (default matcher key: plugin), ui.render{component=PromptHint}
./register.tsx gating hook with .catch: classic.SessionStart
./register.tsx gating hook with .catch: classic.PostModelSwitch
./register.tsx gating hook with .catch: command.run{command=autocompact}
./register.tsx gating hook with .catch: session.compact
./register.tsx gating hook with .catch: agent.spawn
./register.tsx gating hook with .catch: ui.close
./register.tsx calls: $.clock.now (via guardarAgora, tarefaAtual), $.command.register, $.session.cwd (via tarefaAtual), $.session.model (via guardarAgora), $.session.usage, $.state.get, $.state.set, $.store.get (via lerTarefas), $.store.set (via guardarTarefa), $.ui.close (via fecharRelatorio), $.ui.open (via abrirRelatorio), $.ui.panes, $.ui.resolve, $.ui.toast
./register.tsx state writes: status-sessao.agentes, status-sessao.avisoContexto, status-sessao.cache, ...
./register.tsx state reads: status-sessao.agentes, status-sessao.avisoContexto, status-sessao.cache, ...
```

`read` e `update` aparecem como `$.state.get` e `$.state.set`, que são as chamadas que eles fazem por baixo.

Depois dessas linhas, o `validate` faz as verificações do diretório de plugins (o catálogo para onde os plugins são enviados) e mostra o aviso `⚠ ... icon: No icon (ICON_MISSING)`. Esse aviso só importa para quem envia o mod a esse catálogo. Ele não muda o resultado, que continua `✔ Validation passed`.

Na sessão aberta, mande qualquer mensagem. Quando a resposta terminar, os números são atualizados. Depois digite `/clear`: os indicadores continuam na linha, `tarefa` volta para `~$0.00` e `cache-hit` para `--`. Digite `/relatorio`: a tarefa que o `/clear` encerrou aparece em "Últimas tarefas".

### Os testes

`tests/indicadores.test.tsx` faz o papel do motor: responde `$.session.usage()`, desenha a linha de dicas (`? for shortcuts`) e dispara os eventos (`$.session.measure`, `$.turn.complete`, `$.session.end`, `$.classic.SessionStart`, `$.session.compact`, `$.agent.spawn`, `$.turn.step` e `$.classic.PostModelSwitch`). Dois testes simulam o `/clear`, um com o total mantido e outro com o total zerado.

O motor de mentira também responde as chamadas do Passo 5. Os avisos vão para uma lista, que o teste confere. O `$.store` é um objeto comum, que o teste lê depois do `/clear`. O relógio vem de `mock.clock(on, { now })`, que começa na hora dada e só anda com `relogio.advance(ms)`:

```tsx
const avisos: string[] = []
on('ui.toast', (_, e) => {
  avisos.push(e.text)
  return { value: undefined }
})
// ...
// O $.store do mod, num objeto que o teste lê depois.
const store = { ...guardado }
on('store.get', (_, e) => ({ value: store[e.key] }))
on('store.set', (_, e) => {
  store[e.key] = JSON.parse(JSON.stringify(e.value))
  return { value: undefined }
})
const relogio = mock.clock(on, { now: Date.UTC(2026, 10, 30, 12, 0) })
```

Os dois testes das cores conferem a cor de cada pedaço: `ui.findAll({ type: 'Text' })` devolve também os `Text` de dentro da linha, e o `props.color` de cada um. Eles falham na versão 0.6.1, que não tinha cores. O teste "a linha de dicas do motor fica intacta" falha na versão 0.6.0: lá, os indicadores iam para o fim da própria linha de dicas. O teste do subagente falha na versão 0.5.3: lá, o turno do subagente mudava o cache-hit para `0.0%`.

```bash
claude plugin test mods/status-sessao
```

```
tests/indicadores.test.tsx:
(pass) mostra os cinco indicadores numa linha abaixo da linha de dicas
(pass) a linha de dicas do motor fica intacta, acima dos indicadores
(pass) nomes em azul; valores em verde, amarelo ou vermelho, como um semáforo
(pass) a cor da tarefa compara o custo com a média do histórico
(pass) o custo da tarefa recomeça no /clear quando o motor não zera o total
(pass) o custo da tarefa continua certo quando o motor zera o total no /clear
(pass) o turno de um subagente não muda o cache-hit da conversa principal
(pass) números perto de um milhão viram "M", não "1000k"
(pass) avisa uma vez ao passar de 60% e de 80% do contexto, e de novo depois de um /compact
(pass) avisa quando o cache expira entre dois turnos
(pass) compactações e subagentes aparecem na linha só quando existem
(pass) no /clear a tarefa vai para o histórico; uma sessão sem turnos não
(pass) o /relatorio abre um painel com o contexto, a tarefa atual e o histórico
(pass) a janela de 5h mostra a hora em que zera
(pass) o contexto é medido contra a janela de compactação, não a do modelo
(pass) a terceira linha mostra o modelo e o esforço do último pedido da conversa principal
```

## Para experimentar

- Mostre também quando a janela semanal recomeça, com o dia e a hora (`diaHora`).
- Troque `LIMITES_CONTEXTO` por `[50, 70, 90]` e veja os avisos chegarem mais cedo.
- Acrescente ao relatório o custo médio por turno de cada tarefa (`custo / turnos`). Tarefas com um custo por turno muito acima da média costumam ter contexto grande demais.
- Guarde também o modelo de cada tarefa (`$.session.model()`) e compare o custo das tarefas por modelo.

Próximo: [3. Painel lateral com a árvore de arquivos](03-painel-arvore-de-arquivos.md).
