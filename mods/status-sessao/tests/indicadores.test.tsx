import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const DICAS = {
  plugin: 'status-sessao',
  surface: 'terminal',
  component: 'PromptHint',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const

const CONTEXTO = { tokens: 41_200, window: 200_000, percent: 21 }
const LIMITES = [
  { kind: 'five_hour', percentUsed: 23 },
  { kind: 'seven_day', percentUsed: 9 },
]

// O motor de mentira: desenha a linha de dicas com o 'tail' no fim, e responde
// $.session.usage() com o custo que o teste guardar em `estado.usd`.
function motor(on: Parameters<TestBody>[1], estado: { usd: number }) {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    const props = e.props as { hint: string; tail?: string }
    return <Text>{props.tail ?? ''}</Text>
  })
  on('session.usage', () => ({
    value: { startedAt: 0, context: CONTEXTO, rateLimits: LIMITES, cost: { usd: estado.usd } },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.SessionStart', () => ({}))
  on('turn.complete', () => ({ text: '' }))
}

const medir = ($: Parameters<TestBody>[0], usd: number) =>
  $.session.measure({ context: CONTEXTO, rateLimits: LIMITES, cost: { usd }, changed: ['cost'] } as never)

// O /clear como o motor o faz: session.end com reason 'clear', depois o SessionStart clássico.
async function limpar($: Parameters<TestBody>[0]) {
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } } as never)
  await $.classic.SessionStart({ source: 'clear' } as never)
}

async function linha($: Parameters<TestBody>[0]) {
  const ui = await $.ui.mount(DICAS)
  const texto = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()
  return texto
}

test('mostra os cinco indicadores no fim da linha de dicas', async ($, on) => {
  const estado = { usd: 0.38 }
  motor(on, estado)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.complete({
    reason: 'answer',
    answer: 'pronto',
    usage: { input_tokens: 4, cache_read_input_tokens: 996, cache_creation_input_tokens: 150, output_tokens: 10 },
  } as never)

  expect(await linha($)).toBe(
    'sessão 23% | semana 9% | contexto 41.2k/200k (21%) | tarefa ~$0.38 | cache-hit 86.6% (+150)',
  )
})

test('o custo da tarefa recomeça no /clear quando o motor não zera o total', async ($, on) => {
  const estado = { usd: 2 }
  motor(on, estado)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await medir($, 2)

  await limpar($) // o total continua em 2
  await medir($, 2.5)

  expect(await linha($)).toContain('tarefa ~$0.50')
})

test('o custo da tarefa continua certo quando o motor zera o total no /clear', async ($, on) => {
  const estado = { usd: 2 }
  motor(on, estado)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await medir($, 2)

  estado.usd = 0 // o motor zerou o total
  await limpar($)
  // A tarefa nova passa do custo da anterior: a conta não pode voltar a subtrair os $2.
  await medir($, 2.5)

  expect(await linha($)).toContain('tarefa ~$2.50')
})

test('números perto de um milhão viram "M", não "1000k"', async ($, on) => {
  motor(on, { usd: 0 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.session.measure({ context: { tokens: 999_950, window: 1_000_000, percent: 100 }, rateLimits: [], changed: ['context'] } as never)

  expect(await linha($)).toContain('contexto 1M/1M (100%)')
})
