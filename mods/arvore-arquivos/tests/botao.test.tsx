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
