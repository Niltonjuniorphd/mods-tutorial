import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { FsEntry } from 'claude-code'

const BOTAO = { plugin: 'arvore-arquivos', surface: 'terminal', component: 'SessionMode', props: { modes: [] } } as const
const PAINEL = {
  plugin: 'arvore-arquivos',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'arvore',
  props: { title: 'Arquivos', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

const arquivo = (name: string) => ({ name, kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })
const pasta = (name: string) => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })

// Um projeto de mentira em /projeto: o disco e o git que o mod enxerga no teste.
const DISCO: Record<string, FsEntry[]> = {
  '/projeto': [pasta('src'), pasta('dist'), arquivo('README.md'), arquivo('.env')],
  '/projeto/src': [arquivo('app.ts'), arquivo('novo.ts')],
}
const GIT_STATUS = [' M src/app.ts', '?? src/novo.ts', '!! dist/', '!! .env', ''].join('\0')

function projeto(on: Parameters<TestBody>[1]) {
  on('session.cwd', () => ({ value: '/projeto' }))
  on('fs.list', (_, e) => ({ value: DISCO[e.path] ?? [] }))
  on('process.run', (_, e) => {
    const saida = e.argv[1] === 'rev-parse' ? '/projeto\n' : GIT_STATUS
    return { value: { exitCode: 0, stdout: saida, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
}

test('esconde o que o .gitignore ignora e marca a pasta com mudanças', async ($, on) => {
  projeto(on)
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })

  const ui = await $.ui.mount(PAINEL)
  expect(await ui.find({ key: 'pasta:src' })).toBeDefined()
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▸ src/ •')
  expect(await ui.find({ key: 'arquivo:README.md' })).toBeDefined()
  expect(await ui.find({ key: 'pasta:dist' })).toBeUndefined()
  expect(await ui.find({ key: 'arquivo:.env' })).toBeUndefined()
  // Recolhida, a pasta não mostra os arquivos de dentro.
  expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeUndefined()

  await ui.unmount()
  await botao.unmount()
})

test('clicar numa pasta abre e fecha', async ($, on) => {
  projeto(on)
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  await ui.press({ key: 'pasta:src' })
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▾ src/ •')
  expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeDefined()
  expect(await ui.find({ key: 'arquivo:src/novo.ts' })).toBeDefined()

  await ui.press({ key: 'pasta:src' })
  expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeUndefined()

  await ui.unmount()
  await botao.unmount()
})

test('clicar num arquivo escreve @caminho no prompt', async ($, on) => {
  projeto(on)
  const escrito: string[] = []
  on('prompt.fill', (_, e) => {
    escrito.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  await ui.press({ key: 'pasta:src' })
  await ui.press({ key: 'arquivo:src/app.ts' })
  expect(escrito).toEqual(['@src/app.ts '])

  await ui.unmount()
  await botao.unmount()
})

test('fora de um repositório git, mostra tudo menos .git e node_modules', async ($, on) => {
  on('session.cwd', () => ({ value: '/solto' }))
  on('fs.list', () => ({ value: [pasta('.git'), pasta('node_modules'), arquivo('.env')] }))
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: 'not a git repository', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  expect(await ui.find({ key: 'arquivo:.env' })).toBeDefined()
  expect(await ui.find({ key: 'pasta:.git' })).toBeUndefined()
  expect(await ui.find({ key: 'pasta:node_modules' })).toBeUndefined()

  await ui.unmount()
  await botao.unmount()
})
