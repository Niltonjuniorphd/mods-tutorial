import { atom, read, update } from 'claude-code'
import type { Register, SessionContextUsage, SessionRateLimit } from 'claude-code'

// Formata um número de tokens de forma curta: 1234 -> "1.2k", 200000 -> "200k".
const curto = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : `${n}`

// Indicador 1: quanto da janela de uso de 5 horas (o "limite da sessão") já foi usado.
const indicadorSessao = (limites: SessionRateLimit[]) => {
  const sessao = limites.find(l => l.kind === 'five_hour')
  return sessao ? `sessão ${sessao.percentUsed}%` : 'sessão --'
}

// Indicador 2: quantos tokens a janela de contexto está usando, do total disponível.
const indicadorContexto = (ctx: SessionContextUsage) =>
  ctx.tokens === undefined
    ? `contexto --/${curto(ctx.window)}`
    : `contexto ${curto(ctx.tokens)}/${curto(ctx.window)} (${ctx.percent ?? 0}%)`

// O texto dos dois indicadores, guardado em $.state para o desenho ler.
const texto = atom({ plugin: 'status-sessao', key: 'texto' } as const, '')

const montar = (limites: SessionRateLimit[], ctx: SessionContextUsage) =>
  `${indicadorSessao(limites)} | ${indicadorContexto(ctx)}`

export const register: Register = on => {
  // Ao iniciar a sessão (e a cada recarga do mod), guarda os valores atuais.
  on('session.start', async ($, e, next) => {
    const { context, rateLimits } = await $.session.usage()
    await update($, texto, () => montar(rateLimits, context))
    return next(e)
  })

  // O motor dispara 'session.measure' quando os números mudam (após cada turno).
  on('session.measure', async ($, e, next) => {
    await update($, texto, () => montar(e.rateLimits, e.context))
    return next(e)
  })

  // A linha de dicas abaixo do prompt ("? for shortcuts", o modo de permissão...).
  // 'tail' acrescenta texto no fim dela, na mesma linha, sem apagar o que o motor desenha.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const t = await read($, texto)
    return t ? next({ ...e, props: { ...e.props, tail: t } }) : next(e)
  })
}
