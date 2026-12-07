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
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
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

test('os modos do Claude Code continuam aparecendo', async $ => {
  const ui = await $.ui.mount(BOTAO)
  expect(await ui.find({ type: 'engine' })).toBeDefined()
  await ui.unmount()
})

test('fora da tela cheia, no lugar do botão aparece a dica do /arvore', async ($, on) => {
  // CLAUDE_CODE_NO_FLICKER=0: o terminal não entrega cliques, então um botão não reagiria.
  on('session.cwd', () => ({ value: '/projeto' }))
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.list', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('command.register', () => ({ value: { command: 'arvore' } }))
  on('command.run', () => ({ text: '' }))
  const viewport = { columns: 120, rows: 40, isFullscreen: false }

  const ui = await $.ui.mount({ ...BOTAO, viewport })
  expect(await ui.find({ key: 'alternar' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'arquivos: /arvore' })).toBeDefined()
  expect(await ui.find({ type: 'engine' })).toBeDefined()

  // O /arvore abre o painel e explica o teclado e a variável.
  const resposta = await $.command.run({ command: 'arvore', presentation: { isFullscreen: false, columns: 120 } } as never)
  expect(resposta.text).toContain('ctrl+x tab')
  expect(resposta.text).toContain('CLAUDE_CODE_NO_FLICKER=1')
  expect(await ui.find({ type: 'Text', text: 'arquivos: ctrl+x tab' })).toBeDefined()
  await ui.unmount()
})

test('sem modo ligado, uma linha em branco deixa o botão na segunda linha', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  const ui = await $.ui.mount({ ...BOTAO, props: { modes: [] } })
  const textos = await ui.findAll({ type: 'Text' })
  expect(textos[0]?.text).toBe(' ')
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ≡ arquivos ')
  await ui.unmount()
})
