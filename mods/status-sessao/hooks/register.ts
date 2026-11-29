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

export const register: Register = on => {
  // Ao iniciar a sessão (e a cada recarga do mod), desenha os valores atuais.
  on('session.start', async ($, e, next) => {
    const { context, rateLimits } = await $.session.usage()
    $.ui.status(`${indicadorSessao(rateLimits)} · ${indicadorContexto(context)}`)
    return next(e)
  })

  // O motor dispara 'session.measure' quando os números mudam (após cada turno).
  on('session.measure', ($, e, next) => {
    $.ui.status(`${indicadorSessao(e.rateLimits)} · ${indicadorContexto(e.context)}`)
    return next(e)
  })
}
