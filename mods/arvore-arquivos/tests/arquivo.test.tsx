import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { FsEntry } from 'claude-code'

const BOTAO = { plugin: 'arvore-arquivos', surface: 'terminal', component: 'SessionMode', props: { modes: [] } } as const
const props = (title: string) =>
  ({ title, isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} }) as const
const PAINEL = { plugin: 'arvore-arquivos', surface: 'terminal', component: 'Pane', requestId: 'arvore', props: props('Arquivos') } as const
const VISTA = { plugin: 'arvore-arquivos', surface: 'terminal', component: 'Pane', requestId: 'arquivo', props: props('app.ts') } as const

const arquivo = (name: string) => ({ name, kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })
const pasta = (name: string) => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })

const DISCO: Record<string, FsEntry[]> = {
  '/projeto': [pasta('src'), arquivo('README.md')],
  '/projeto/src': [arquivo('app.ts'), arquivo('novo.ts')],
}
const CONTEUDO: Record<string, string> = {
  '/projeto/README.md': '# Projeto\n',
  '/projeto/src/app.ts': 'export const a = 2\n',
  '/projeto/src/novo.ts': 'export const b = 1\n',
}
const DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1 +1 @@',
  '-export const a = 1',
  '+export const a = 2',
  '',
].join('\n')

const saida = (stdout: string, exitCode = 0) => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

// Um projeto de mentira: src/app.ts modificado, src/novo.ts novo, branch main 1 commit à frente.
function projeto(on: Parameters<TestBody>[1], status = ['## main...origin/main [ahead 1]', ' M src/app.ts', '?? src/novo.ts', '']) {
  const git: string[][] = []
  on('session.cwd', () => ({ value: '/projeto' }))
  on('fs.list', (_, e) => ({ value: DISCO[e.path] ?? [] }))
  on('fs.stat', (_, e) => ({ value: { kind: 'file', size: (CONTEUDO[e.path] ?? '').length, mtimeMs: 0, isLink: false } }))
  on('fs.read', (_, e) => ({ value: CONTEUDO[e.path] ?? '' }))
  on('process.run', (_, e) => {
    git.push([...e.argv])
    if (e.argv.includes('rev-parse')) return saida('\n')
    if (e.argv.includes('diff')) return saida(DIFF)
    return saida(status.join('\0'))
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  return { git, relogio: mock.clock(on) }
}

async function abrirPainel($: Parameters<TestBody>[0]) {
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  return { botao, painel: await $.ui.mount(PAINEL) }
}

test('o topo do painel mostra a branch, o que falta enviar e o total de mudanças', async ($, on) => {
  projeto(on)
  const { botao, painel } = await abrirPainel($)
  expect(await painel.find({ type: 'Text', text: 'main ↑1 · 1 modificado · 1 novo' })).toBeDefined()
  await painel.unmount()
  await botao.unmount()
})

test('clicar num arquivo novo mostra o conteúdo com números de linha', async ($, on) => {
  projeto(on)
  const { botao, painel } = await abrirPainel($)
  await painel.press({ key: 'pasta:src' })
  await painel.press({ key: 'arquivo:src/novo.ts' })

  const vista = await $.ui.mount(VISTA)
  const codigo = await vista.find({ type: 'Code' })
  expect(codigo?.props).toMatchObject({ source: 'export const b = 1\n', startLine: 1, path: 'src/novo.ts' })
  // Arquivo novo: não há diff para alternar.
  expect(await vista.find({ key: 'modo' })).toBeUndefined()

  await vista.unmount()
  await painel.unmount()
  await botao.unmount()
})

test('clicar num arquivo modificado mostra o diff, e d alterna para o conteúdo', async ($, on) => {
  const { git } = projeto(on)
  const { botao, painel } = await abrirPainel($)
  await painel.press({ key: 'pasta:src' })
  await painel.press({ key: 'arquivo:src/app.ts' })

  const vista = await $.ui.mount(VISTA)
  // Só os trechos a partir do "@@": o cabeçalho do git não é um diff que o Code desenhe.
  expect((await vista.find({ type: 'Code' }))?.props).toMatchObject({ format: 'diff', source: DIFF.slice(DIFF.indexOf('@@')) })
  const diff = git.find(a => a.includes('diff'))
  expect(diff).toEqual(['git', '-c', 'core.fsmonitor=false', 'diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--', 'src/app.ts'])

  await vista.press({ key: 'modo' })
  expect((await vista.find({ type: 'Code' }))?.props).toMatchObject({ source: 'export const a = 2\n', startLine: 1 })
  expect((await vista.find({ key: 'modo' }))?.text).toBe('Ver diff')

  await vista.unmount()
  await painel.unmount()
  await botao.unmount()
})

test('na pré-visualização, c escreve @caminho no prompt', async ($, on) => {
  projeto(on)
  const escrito: string[] = []
  on('prompt.fill', (_, e) => {
    escrito.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  const { botao, painel } = await abrirPainel($)
  await painel.press({ key: 'arquivo:README.md' })

  const vista = await $.ui.mount(VISTA)
  await vista.press({ key: 'citar' })
  expect(escrito).toEqual(['@README.md '])

  await vista.unmount()
  await painel.unmount()
  await botao.unmount()
})

test('um arquivo binário não é desenhado como texto', async ($, on) => {
  projeto(on)
  DISCO['/projeto']!.push(arquivo('logo.png'))
  CONTEUDO['/projeto/logo.png'] = 'PNG\0\0\0'
  const { botao, painel } = await abrirPainel($)
  await painel.press({ key: 'arquivo:logo.png' })
  DISCO['/projeto']!.pop()

  const vista = await $.ui.mount(VISTA)
  expect(await vista.find({ type: 'Code' })).toBeUndefined()
  expect(await vista.find({ type: 'Text', text: /binário/ })).toBeDefined()

  await vista.unmount()
  await painel.unmount()
  await botao.unmount()
})

test('o filtro mostra só os arquivos modificados e novos', async ($, on) => {
  projeto(on)
  const { botao, painel } = await abrirPainel($)
  await painel.press({ key: 'filtro' })

  expect(await painel.find({ key: 'arquivo:src/app.ts' })).toBeDefined()
  expect(await painel.find({ key: 'arquivo:src/novo.ts' })).toBeDefined()
  expect(await painel.find({ key: 'arquivo:README.md' })).toBeUndefined()
  expect(await painel.find({ key: 'pasta:src' })).toBeUndefined()

  await painel.press({ key: 'filtro' })
  expect(await painel.find({ key: 'arquivo:README.md' })).toBeDefined()

  await painel.unmount()
  await botao.unmount()
})

test('com o painel aberto, a árvore é relida a cada 5 s; fechado, o relógio para', async ($, on) => {
  const { git, relogio } = projeto(on)
  const { botao, painel } = await abrirPainel($)
  const statusLidos = () => git.filter(a => a.includes('status')).length
  expect(statusLidos()).toBe(1)

  // Um arquivo aparece no disco (um git pull, um editor externo): sem turno, a árvore o mostra.
  DISCO['/projeto']!.push(arquivo('CHANGELOG.md'))
  await relogio.advance(5000)
  expect(statusLidos()).toBe(2)
  expect(await painel.find({ key: 'arquivo:CHANGELOG.md' })).toBeDefined()
  DISCO['/projeto']!.pop()

  await botao.press({ key: 'alternar' }) // fecha
  await relogio.advance(5000) // a última volta nota o painel fechado e para o relógio
  const depois = statusLidos()
  await relogio.advance(15000)
  expect(statusLidos()).toBe(depois)

  await painel.unmount()
  await botao.unmount()
})
