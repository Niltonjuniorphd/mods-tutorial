import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit, TurnUsage } from 'claude-code'

// Formata um número de tokens de forma curta: 1234 -> "1.2k", 200000 -> "200k", 1000000 -> "1M".
// O "+" na frente tira o ".0" que sobra de toFixed: "1.0" -> 1 -> "1M".
// Os limites ficam onde o arredondamento muda de unidade: 999_950 vira "1M", não "1000k".
const curto = (n: number) =>
  n >= 999_500
    ? `${+(n / 1_000_000).toFixed(1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(n >= 99_950 ? 0 : 1)}k`
      : `${n}`

// Indicadores 1 e 2: quanto de uma janela de uso já foi gasto.
// 'five_hour' é a janela de 5 horas (o "limite da sessão"); 'seven_day', a semanal.
const indicadorJanela = (limites: SessionRateLimit[], kind: string, rotulo: string) => {
  const janela = limites.find(l => l.kind === kind)
  return janela ? `${rotulo} ${janela.percentUsed}%` : `${rotulo} --`
}

// Indicador 3: quantos tokens a janela de contexto está usando, do total disponível.
const indicadorContexto = (ctx: SessionContextUsage) =>
  ctx.tokens === undefined
    ? `contexto --/${curto(ctx.window)}`
    : `contexto ${curto(ctx.tokens)}/${curto(ctx.window)} (${ctx.percent ?? 0}%)`

// Indicador 4: quanto a tarefa atual custou desde o último /clear (uma estimativa, por isso o "~").
// O início é decidido uma vez, logo depois do /clear (inicioDaTarefa); aqui basta subtrair.
const indicadorTarefa = (custo: number | null, inicio: number) =>
  custo === null ? 'tarefa --' : `tarefa ~$${Math.max(0, custo - inicio).toFixed(2)}`

// Onde a tarefa nova começa, decidido logo depois do /clear.
// Se o Claude Code zerou o total no /clear, o total lido agora é menor que o do fim da tarefa anterior:
// a tarefa nova começa do zero. Senão, começa no total do fim da anterior.
// Decidir uma vez evita o erro de comparar o total com o início a cada desenho:
// quando o total zerado passasse do início antigo, a conta voltaria a subtraí-lo.
const inicioDaTarefa = (custoAgora: number | null, custoNoClear: number) =>
  custoAgora !== null && custoAgora < custoNoClear ? 0 : custoNoClear

// Indicador 5: quanto da entrada do último turno veio do cache (lido com desconto),
// e entre parênteses quantos tokens o turno gravou no cache, se gravou algum.
const indicadorCache = (pct: number | null, gravado: number | null) =>
  pct === null ? 'cache-hit --' : `cache-hit ${pct.toFixed(1)}%${gravado ? ` (+${curto(gravado)})` : ''}`

// Parte da entrada que veio do cache, de 0 a 100 com uma casa decimal; null se o turno não leu nada.
const taxaCache = (u: TurnUsage) => {
  const total = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
  return total === 0 ? null : Math.round((u.cache_read_input_tokens / total) * 1000) / 10
}

// Os valores guardados em $.state para o desenho ler (contrato em types/index.d.ts).
const texto = atom({ plugin: 'status-sessao', key: 'texto' } as const, '')
const custo = atom({ plugin: 'status-sessao', key: 'custo' } as const, null)
const custoInicio = atom({ plugin: 'status-sessao', key: 'custoInicio' } as const, 0)
const cache = atom({ plugin: 'status-sessao', key: 'cache' } as const, null)
const gravado = atom({ plugin: 'status-sessao', key: 'gravado' } as const, null)

const montar = (limites: SessionRateLimit[], ctx: SessionContextUsage) =>
  `${indicadorJanela(limites, 'five_hour', 'sessão')} | ${indicadorJanela(limites, 'seven_day', 'semana')} | ${indicadorContexto(ctx)}`

// Lê os números atuais, guarda e devolve o custo: usado no início da sessão e depois de um /clear.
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
  // Ao iniciar a sessão (e a cada recarga do mod), guarda os valores atuais.
  on('session.start', async ($, e, next) => {
    await guardarAgora($)
    return next(e)
  })

  // Depois de um /clear não vem session.start: vem o SessionStart dos hooks clássicos, com source 'clear'.
  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear') {
      const usd = await guardarAgora($)
      await update($, custoInicio, () => inicioDaTarefa(usd, inicioDaProxima))
    }
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, a conversa nova começa mesmo assim

  // O motor dispara 'session.measure' quando os números mudam (após cada turno).
  on('session.measure', async ($, e, next) => {
    await update($, texto, () => montar(e.rateLimits, e.context))
    await update($, custo, () => e.cost?.usd ?? null)
    return next(e)
  })

  // Ao fim de cada turno, 'e.usage' traz os tokens de entrada: lidos do cache, gravados nele ou nenhum dos dois.
  on('turn.complete', async ($, e, next) => {
    const u = e.usage
    if (u) {
      await update($, cache, () => taxaCache(u))
      await update($, gravado, () => u.cache_creation_input_tokens)
    }
    return next(e)
  })

  // Um /clear encerra a conversa com reason 'clear': a tarefa seguinte começa aqui.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      inicioDaProxima = (await read($, custo)) ?? 0
      await update($, custoInicio, () => inicioDaProxima)
      await update($, cache, () => null)
      await update($, gravado, () => null)
    }
    return next(e)
  })

  // A linha de dicas abaixo do prompt ("? for shortcuts", o modo de permissão...).
  // 'tail' acrescenta texto no fim dela, na mesma linha, sem apagar o que o motor desenha.
  // Se outro mod já pôs um 'tail', os indicadores vão depois dele em vez de apagá-lo.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const t = await read($, texto)
    if (!t) return next(e)
    const tarefa = indicadorTarefa(await read($, custo), await read($, custoInicio))
    const c = indicadorCache(await read($, cache), await read($, gravado))
    const nosso = `${t} | ${tarefa} | ${c}`
    return next({ ...e, props: { ...e.props, tail: e.props.tail ? `${e.props.tail} | ${nosso}` : nosso } })
  })
}
