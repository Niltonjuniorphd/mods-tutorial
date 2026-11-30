import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const DICAS = {
  plugin: 'status-sessao',
  surface: 'terminal',
  component: 'PromptHint',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const

const CONTEXTO = { tokens: 41_200, window: 200_000, percent: 21 }
// Só os campos que o mod lê; o resto da composição não importa aqui.
const COMPOSICAO = {
  categories: [
    { name: 'Messages', tokens: 30_000, color: '', isDeferred: false, kind: 'used' },
    { name: 'Free space', tokens: 10_000, color: '', isDeferred: false, kind: 'free' },
  ],
} as never
const LIMITES = [
  { kind: 'five_hour', percentUsed: 23 },
  { kind: 'seven_day', percentUsed: 9 },
]

// O motor de mentira: desenha a linha de dicas (com o 'tail', se houver), e responde
// $.session.usage() com o custo que o teste guardar em `estado.usd`.
// Devolve os avisos (toasts) que o mod mostrou e o relógio, que só anda quando o teste manda.
function motor(on: Parameters<TestBody>[1], estado: { usd: number }, guardado: Record<string, unknown> = {}) {
  const avisos: string[] = []
  on('ui.toast', (_, e) => {
    avisos.push(e.text)
    return { value: undefined }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/home/ana/projeto' }))
  // O $.store do mod, num objeto que o teste lê depois.
  const store = { ...guardado }
  on('store.get', (_, e) => ({ value: store[e.key] }))
  on('store.set', (_, e) => {
    store[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: undefined }
  })
  const relogio = mock.clock(on, { now: Date.UTC(2026, 10, 30, 12, 0) })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    const props = e.props as { hint: string; tail?: string }
    return <Text >{props.tail ? `${props.hint} · ${props.tail}` : props.hint}</Text>
  })
  // Com { breakdown }, o contexto vem dividido por categoria, como o /context mostra.
  on('session.usage', (_, e) => ({
    value: {
      startedAt: 0,
      context: e.breakdown ? { ...CONTEXTO, breakdown: COMPOSICAO } : CONTEXTO,
      rateLimits: LIMITES,
      cost: { usd: estado.usd },
    },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.SessionStart', () => ({}))
  on('turn.complete', () => ({ text: '' }))
  return { avisos, relogio, store }
}

const medir = ($: Parameters<TestBody>[0], usd: number) =>
  $.session.measure({ context: CONTEXTO, rateLimits: LIMITES, cost: { usd }, changed: ['cost'] } as never)

// O /clear como o motor o faz: session.end com reason 'clear', depois o SessionStart clássico.
async function limpar($: Parameters<TestBody>[0]) {
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } } as never)
  await $.classic.SessionStart({ source: 'clear' } as never)
}

// Os Text desenhados, na ordem do documento: [0] a linha de dicas, [1] a linha dos indicadores,
// e depois os trechos coloridos dentro dela (nomes, valores, separadores).
async function textos($: Parameters<TestBody>[0]) {
  const ui = await $.ui.mount(DICAS)
  const todos = await ui.findAll({ type: 'Text' })
  await ui.unmount()
  return todos
}

// A linha dos indicadores, abaixo da linha de dicas.
const linha = async ($: Parameters<TestBody>[0]) => (await textos($))[1]?.text

// A cor com que o trecho de texto exato foi desenhado.
const cor = async ($: Parameters<TestBody>[0], trecho: string) =>
  (await textos($)).slice(2).find(t => t.text === trecho)?.props.color

test('mostra os cinco indicadores numa linha abaixo da linha de dicas', async ($, on) => {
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

test('a linha de dicas do motor fica intacta, acima dos indicadores', async ($, on) => {
  motor(on, { usd: 0.38 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)

  const [dicas, indicadores] = await textos($)
  expect(dicas?.text).toBe('? for shortcuts')
  expect(indicadores?.text).toBe('sessão 23% | semana 9% | contexto 41.2k/200k (21%) | tarefa ~$0.38 | cache-hit --')
})

test('nomes em azul; valores em verde, amarelo ou vermelho, como um semáforo', async ($, on) => {
  motor(on, { usd: 0.38 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  await $.turn.complete({
    reason: 'answer',
    answer: 'pronto',
    usage: { input_tokens: 400, cache_read_input_tokens: 600, cache_creation_input_tokens: 0, output_tokens: 10 },
  } as never)
  // sessão 85%: vermelho. Semana 9%: verde. Contexto em 65%: amarelo. Cache-hit 60.0%: amarelo.
  await $.session.measure({
    context: { tokens: 130_000, window: 200_000, percent: 65 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 85 }, { kind: 'seven_day', percentUsed: 9 }],
    cost: { usd: 0.38 },
    changed: ['cost'],
  } as never)

  expect(await cor($, 'sessão')).toBe('suggestion')
  expect(await cor($, 'cache-hit')).toBe('suggestion')
  expect(await cor($, '85%')).toBe('error')
  expect(await cor($, '9%')).toBe('success')
  expect(await cor($, '130k/200k (65%)')).toBe('warning')
  expect(await cor($, '60.0%')).toBe('warning')
  // Sem histórico de tarefas, o custo fica sem cor.
  expect(await cor($, '~$0.38')).toBeUndefined()
})

test('a cor da tarefa compara o custo com a média do histórico', async ($, on) => {
  const anteriores = [1, 3].map(custo => ({ inicio: 0, fim: 0, pasta: '/', custo, turnos: 1, cacheHit: null, picoContexto: 0, compactacoes: 0, agentes: 0 }))
  const estado = { usd: 1.5 }
  motor(on, estado, { tarefas: anteriores }) // média de $2.00
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
  expect(await cor($, '~$1.50')).toBe('success')

  await medir($, 3)
  expect(await cor($, '~$3.00')).toBe('warning')

  await medir($, 4.5)
  expect(await cor($, '~$4.50')).toBe('error')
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

// Um turno com os tokens de entrada: lidos do cache, gravados nele e sem cache.
const turno = ($: Parameters<TestBody>[0], lido: number, gravado: number, agentId?: string) =>
  $.turn.complete({
    reason: 'answer',
    answer: '',
    usage: { input_tokens: 0, cache_read_input_tokens: lido, cache_creation_input_tokens: gravado, output_tokens: 1 },
    ...(agentId ? { agentId } : {}),
  } as never)

const iniciar = ($: Parameters<TestBody>[0]) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)

test('o turno de um subagente não muda o cache-hit da conversa principal', async ($, on) => {
  motor(on, { usd: 0 })
  await iniciar($)
  await turno($, 990, 10)
  await turno($, 0, 50_000, 'agente-1') // o subagente começa do zero: nada lido do cache

  expect(await linha($)).toContain('cache-hit 99.0% (+10)')
})

test('avisa uma vez ao passar de 60% e de 80% do contexto, e de novo depois de um /compact', async ($, on) => {
  const { avisos } = motor(on, { usd: 0 })
  await iniciar($)
  const contexto = (percent: number) =>
    $.session.measure({ context: { tokens: percent * 2000, window: 200_000, percent }, rateLimits: [], changed: ['context'] } as never)

  await contexto(55)
  expect(avisos).toEqual([])
  await contexto(61)
  await contexto(65)
  expect(avisos).toEqual(['Contexto em 61%: /compact resume a conversa; /clear começa uma tarefa nova.'])
  await contexto(82)
  expect(avisos.length).toBe(2)
  expect(avisos[1]).toContain('Contexto em 82%')

  await contexto(20) // um /compact
  await contexto(62)
  expect(avisos.length).toBe(3)
})

test('avisa quando o cache expira entre dois turnos', async ($, on) => {
  const { avisos } = motor(on, { usd: 0 })
  await iniciar($)
  await turno($, 95_000, 1_000)
  expect(avisos).toEqual([])
  await turno($, 2_000, 90_000) // depois de uma pausa: quase tudo regravado
  expect(avisos).toEqual(['Cache expirado: este turno regravou 90.0k tokens no cache, que custam mais que tokens lidos dele.'])
})

test('compactações e subagentes aparecem na linha só quando existem', async ($, on) => {
  motor(on, { usd: 0 })
  const resumo = [{ role: 'user' as const, text: 'resumo da conversa', toolUses: [] }]
  on('session.compact', () => ({ messages: resumo }))
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5' }))
  await iniciar($)
  expect(await linha($)).not.toContain('compact')

  await $.session.compact({ messages: resumo } as never)
  await $.agent.spawn({ prompt: 'procure X' } as never)
  await $.agent.spawn({ prompt: 'procure Y' } as never)
  expect(await linha($)).toContain('| compact 1 | agentes 2')
})

test('no /clear a tarefa vai para o histórico; uma sessão sem turnos não', async ($, on) => {
  const estado = { usd: 1 }
  const { relogio, store } = motor(on, estado)
  await iniciar($)
  await limpar($) // nenhum turno: nada a guardar
  expect(store.tarefas).toBeUndefined()

  await turno($, 900, 100)
  await turno($, 1000, 0)
  await medir($, 1.4)
  await relogio.advance(10 * 60 * 1000)
  await limpar($)

  expect(store.tarefas).toEqual([
    {
      inicio: Date.UTC(2026, 10, 30, 12, 0),
      fim: Date.UTC(2026, 10, 30, 12, 10),
      pasta: '/home/ana/projeto',
      custo: 0.4,
      turnos: 2,
      cacheHit: 95,
      picoContexto: 21,
      compactacoes: 0,
      agentes: 0,
    },
  ])
})

test('o /relatorio abre um painel com o contexto, a tarefa atual e o histórico', async ($, on) => {
  motor(on, { usd: 0 }, {
    tarefas: [
      { inicio: 0, fim: Date.UTC(2026, 10, 30, 9, 0), pasta: '/home/ana/projeto', custo: 1.25, turnos: 8, cacheHit: 97, picoContexto: 44, compactacoes: 1, agentes: 0 },
    ],
  })
  await iniciar($)
  const resposta = await $.command.run({ command: 'relatorio', args: '' } as never)
  expect(resposta).toMatchObject({ text: 'Relatório de uso aberto.' })

  const painel = await $.ui.mount({
    plugin: 'status-sessao',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'relatorio',
    props: { title: 'Relatório de uso', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  expect(await painel.find({ type: 'Text', text: /^Messages\s+30\.0k\s+75%$/ })).toBeDefined()
  expect(await painel.find({ type: 'Text', text: /projeto\s+\$1\.25\s+8\s+97%\s+44%\s+1$/ })).toBeDefined()
  expect(await painel.find({ type: 'Text', text: /^projeto\s+1 tarefas\s+\$1\.25 · média \$1\.25$/ })).toBeDefined()
  await painel.unmount()
})
