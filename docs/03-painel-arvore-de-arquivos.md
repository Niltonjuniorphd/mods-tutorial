# 3. Painel lateral com a árvore de arquivos

Neste capítulo você vai construir o mod [`arvore-arquivos`](../mods/arvore-arquivos). Ele tem duas partes:

- um **botão** azul à direita, na segunda linha abaixo do prompt: `≡ arquivos` abre o painel e vira `✕ arquivos` enquanto ele está aberto;
- um **painel** à direita do terminal com a árvore de diretórios da pasta onde a sessão roda:

```
mods-tutorial/
main ↑1 · 2 modificados · 1 novo
├── ▾ docs/
│   ├── 01-anatomia-de-um-mod.md
│   └── ...
├── ▸ mods/ •
├── CLAUDE.md
└── README.md

pasta: abre/fecha · arquivo: mostra o conteúdo ou o diff
modificado · novo

[Atualizar] [Só alterados]
```

No painel:

- a **linha do topo** mostra a branch, quantos commits ela está à frente (`↑`) e atrás (`↓`) do remoto e quantos arquivos estão modificados e novos;
- **clicar numa pasta** abre (`▾`) ou fecha (`▸`) a pasta. Todas começam fechadas;
- **clicar num arquivo** abre uma segunda aba, a **pré-visualização**: o conteúdo do arquivo com números de linha ou, se ele está modificado, o diff contra o último commit. Nela, a tecla `d` alterna entre diff e conteúdo, e a tecla `c` escreve `@caminho/do/arquivo` no prompt, para você pedir algo ao Claude sobre ele;
- o botão **Só alterados** (tecla `a`) troca a árvore pela lista dos arquivos modificados e novos;
- o que o **`.gitignore`** ignora aparece esmaecido (`.git` e `node_modules` ficam escondidos);
- as **cores do git** marcam os arquivos: amarelo para modificado e verde para novo. Uma pasta com mudanças dentro ganha um `•` amarelo, mesmo fechada;
- com um dos painéis aberto, a árvore, o git e o arquivo aberto são **relidos a cada 5 segundos**. Um `git pull` ou uma edição em outro programa aparecem sem você fazer nada.

O comando `/arvore` também abre e fecha o painel.

Com isso, o painel cobre o que o explorador e o *Source Control* do VS Code davam no dia a dia: ver a árvore, ler um arquivo e revisar o que mudou antes do commit, sem sair do terminal e sem gastar tokens (nada disso passa pelo Claude).

> O painel fica ao lado da conversa quando o terminal tem pelo menos 110 colunas (no modo tela cheia). Em um terminal mais estreito, ele aparece acima do prompt.

> **Fora da tela cheia não há clique.** Com `CLAUDE_CODE_NO_FLICKER=0` (ou dentro do tmux, por padrão), o Claude Code desenha no layout normal do terminal: o terminal não lhe entrega os cliques do mouse, e o painel abre acima do prompt. O mod percebe isso e troca o botão pela dica `arquivos: /arvore`. O painel passa a ser usado pelo teclado: `ctrl+x tab` entra nele, `Tab` anda entre as pastas e os arquivos, `Enter` escolhe e `Esc` volta ao prompt. Para ter o painel ao lado e os cliques, inicie o Claude Code com `CLAUDE_CODE_NO_FLICKER=1` (por exemplo, com `export CLAUDE_CODE_NO_FLICKER=1` no `~/.bashrc`). No WSL, esse era o motivo de o botão "não funcionar".

## O que há de novo em relação ao capítulo 2

| Novidade | Para quê |
|----------|----------|
| `register.tsx` (com **x**) | o arquivo usa JSX (`<Box>`, `<Text>`) para desenhar |
| `tests/*.test.tsx` | testes que apertam botões sem abrir o Claude Code |
| `types/index.d.ts` | declara os valores que o mod guarda em `$.state` |
| `atom`, `read`, `update` | guardar valores e redesenhar a tela quando eles mudam |
| `ui.render` | desenhar o botão (`SessionMode`) e o painel (`Pane`) |
| `$.ui.open` / `$.ui.close` | abrir e fechar o painel |
| `$.ui.panes` | saber se o painel ainda existe depois de uma recarga do mod |
| `$.fs.list` | listar o conteúdo de uma pasta |
| `$.fs.read` / `$.fs.stat` | ler o começo de um arquivo e saber o tamanho dele |
| `$.process.run` | rodar o `git` para saber o que está ignorado ou mudou, e para ler o diff |
| `Code` | desenhar código com números de linha, ou um diff colorido |
| `$.clock.every` | reler a árvore e o git a cada 5 segundos |
| `$.prompt.fill` | escrever no prompt |
| `$.command.register` | criar o comando `/arvore` |

## Passo 1: as pastas

```
mods/arvore-arquivos/
├── .claude-plugin/
│   └── plugin.json
├── hooks/
│   ├── hooks.json
│   └── register.tsx
├── tests/
│   ├── arquivo.test.tsx
│   ├── botao.test.tsx
│   └── painel.test.tsx
├── types/
│   └── index.d.ts
└── tsconfig.json
```

O `tsconfig.json` (uma linha, `"extends": "./.claude-plugin/types/tsconfig.json"`) é criado pelo Claude Code na primeira vez que carrega o mod. Ele serve para o editor e o `tsc` entenderem os tipos.

## Passo 2: o manifesto

```json
{
  "name": "arvore-arquivos",
  "version": "0.6.0",
  "author": { "name": "Nilton" },
  "license": "MIT",
  "description": "Um botão azul abaixo do prompt abre um painel à direita com a árvore de arquivos do projeto: pastas que abrem e fecham, cores do git, branch, filtro de alterados e pré-visualização com diff de cada arquivo.",
  "types": "./types/index.d.ts"
}
```

O campo novo é `types`: ele aponta para o contrato de estado (passo 4). O `license` diz sob qual licença o mod é distribuído (o texto completo está no [`LICENSE`](../LICENSE) da raiz).

## Passo 3: o ponto de entrada

```json
{ "modules": ["./register.tsx"] }
```

## Passo 4: o contrato de estado

`types/index.d.ts`:

```ts
// O que o git diz de um item: modificado, novo (ainda fora do git), ignorado
// ou, numa pasta, que há mudança em algum arquivo dentro dela.
export type Git = 'modificado' | 'novo' | 'mudou-dentro' | 'ignorado'

export type Linha = {
  prefixo: string      // os traços da árvore: "│   ├── "
  nome: string         // só o nome: "register.tsx"
  caminho: string      // relativo à raiz: "hooks/register.tsx"
  ehPasta: boolean
  estaAberta: boolean  // só conta nas pastas
  git?: Git
}

// Um item modificado ou novo, para o filtro "só alterados".
export type Alterado = {
  caminho: string      // relativo à raiz; uma pasta nova termina em "/"
  git: 'modificado' | 'novo'
}

// A linha do topo do painel: a branch e quanto ela está à frente e atrás do remoto.
export type Branch = {
  nome: string
  aFrente: number
  atras: number
}

// O arquivo aberto no painel de pré-visualização.
export type Visto = {
  caminho: string           // relativo à raiz
  modo: 'conteudo' | 'diff'
  texto: string             // o conteúdo ou o diff; vazio quando não há o que mostrar
  temDiff: boolean          // o arquivo está modificado: o botão "Ver diff" aparece
  aviso?: string            // arquivo binário, cortado ou ilegível
}

declare module 'claude-code' {
  interface PluginState {
    'arvore-arquivos': {
      estaAberto: boolean
      raiz: string
      abertas: string[]       // caminhos das pastas expandidas
      linhas: Shaped<Linha[]> // Shaped: a forma de Linha mudou desde a 0.2.0
      alterados: Alterado[]
      branch: Branch | null   // null fora de um repositório git
      soAlterados: boolean
      visto: Visto | null     // null com a pré-visualização fechada
    }
  }
}
```

O mod guarda oito valores: se o painel está aberto, qual é a pasta raiz, quais pastas estão expandidas, as linhas da árvore, a lista do que mudou, a branch, se o filtro está ligado e o arquivo da pré-visualização. O `claude plugin validate` confere que o código só lê e escreve as chaves declaradas aqui.

As quatro chaves novas da 0.4.0 não precisam de `Shaped`: uma chave que a versão anterior não gravava começa no valor inicial.

### Por que guardar em `$.state`, e não numa variável?

1. **Redesenho automático.** Um hook de desenho que leu um valor com `read()` roda de novo sozinho quando outro código muda esse valor com `update()`. É assim que o botão troca de texto e o painel mostra a árvore nova.
2. **Sobrevive à recarga.** Quando você salva o arquivo, o mod recarrega e as variáveis comuns voltam ao valor inicial. O que está em `$.state` continua. Por isso as pastas que você abriu continuam abertas depois de salvar.

### Por que `Shaped<...>`?

O valor guardado sobrevive à recarga, e isso tem um efeito colateral: o código novo encontra o valor que o código antigo guardou. Na versão 0.2.0, uma `Linha` não tinha `caminho`. Se a sessão estava com o painel aberto na 0.2.0 e o mod recarrega como 0.3.0, o painel receberia linhas sem `caminho`, e os botões de arquivo citariam `@undefined`.

`Shaped<Linha[]>` no contrato, junto com `{ shape: 'linhas-2' }` no átomo (passo 5a), põe uma etiqueta no valor gravado. Um valor gravado com outra etiqueta, ou sem etiqueta, é lido como o valor inicial (`[]`). Quando mudar a forma de `Linha` de novo, troque a etiqueta para `'linhas-3'`.

## Passo 5: o código

O arquivo completo está em [`hooks/register.tsx`](../mods/arvore-arquivos/hooks/register.tsx). Vamos por partes.

### 5a. Os átomos

```ts
const estaAberto = atom({ plugin: 'arvore-arquivos', key: 'estaAberto' } as const, false)
const raiz = atom({ plugin: 'arvore-arquivos', key: 'raiz' } as const, '')
const abertas = atom({ plugin: 'arvore-arquivos', key: 'abertas' } as const, [])
// shape: uma lista guardada pela 0.2.0 (sem `caminho`) é lida como [] e não quebra o desenho.
const linhas = atom({ plugin: 'arvore-arquivos', key: 'linhas' } as const, [], { shape: 'linhas-2' })
const alterados = atom({ plugin: 'arvore-arquivos', key: 'alterados' } as const, [])
const branch = atom({ plugin: 'arvore-arquivos', key: 'branch' } as const, null)
const soAlterados = atom({ plugin: 'arvore-arquivos', key: 'soAlterados' } as const, false)
const visto = atom({ plugin: 'arvore-arquivos', key: 'visto' } as const, null)
```

Um átomo é o endereço de um valor (`plugin` + `key`, as mesmas chaves do contrato) com o valor inicial dele.

### 5b. Perguntar ao git

Para saber o que o `.gitignore` ignora, o mod não lê o arquivo. Ler o `.gitignore` direito daria trabalho: há um em cada pasta, as regras têm `*`, `**` e `!`, e ainda existe o `.git/info/exclude` e o ignore global. Em vez disso, o mod pergunta ao próprio git, que já faz tudo isso. Com uma única chamada, ele descobre a branch, o que está ignorado, o que foi modificado e o que é novo:

```ts
async function rodarGit($, pasta, args) {
  try {
    const saida = await $.process.run(['git', '-c', 'core.fsmonitor=false', ...args], {
      cwd: pasta,
      env: { GIT_OPTIONAL_LOCKS: '0' },
      timeoutMs: 4000,
    })
    return saida.exitCode === 0 ? saida.stdout : undefined
  } catch {
    return undefined
  }
}

async function lerGit($, pasta) {
  // Onde a pasta da sessão fica dentro do repositório: '' na raiz, 'mods/' numa subpasta.
  const topo = await rodarGit($, pasta, ['rev-parse', '--show-prefix'])
  if (topo === undefined) return undefined   // não é um repositório git, ou o git falhou
  const prefixoGit = topo.trim()

  const status = await rodarGit($, pasta, ['status', '--porcelain', '-z', '--branch', '--ignored', '--', '.'])
  // ...
}
```

- **`$.process.run(argv, { cwd, env, timeoutMs })`** roda um programa e espera ele terminar. A resposta traz `exitCode`, `stdout` e `stderr`. O programa e os argumentos vão numa lista (`argv`), sem shell no meio. Por isso um nome de pasta com espaço não quebra nada.
- **`rodarGit`** devolve só o `stdout`, ou `undefined` quando o git não dá uma resposta útil. O `try` existe porque o `$.process.run` não devolve um `exitCode` em dois casos: o programa não inicia (git fora do PATH) e o programa passa do `timeoutMs`. Nesses casos ele *rejeita*. Sem o `try`, o erro subia até o `abrir()`, o `$.ui.open` nunca rodava e o botão não fazia nada. Isso acontece fácil num repositório em `/mnt/c` no WSL, onde o `git status` é lento. Com o `try`, o painel abre sem as cores do git.
- **`rodarGit`** também junta três cuidados, porque o mod roda o git sozinho, ao fim de cada turno, sem a pessoa pedir:
  - `-c core.fsmonitor=false`: o `.git/config` de um repositório pode apontar `core.fsmonitor` para um programa, e o `git status` rodaria esse programa. Num repositório baixado de um lugar estranho (um `.zip`, por exemplo), isso é um jeito de executar código na sua máquina. Desligar a opção custa nada.
  - `GIT_OPTIONAL_LOCKS=0`: sem ela, o `git status` às vezes regrava o `.git/index` e trava o `index.lock`. Um `git commit` seu (ou do Claude) no mesmo instante falharia com `index.lock: File exists`. Com ela, o status só lê.
  - `timeoutMs: 4000`: o padrão do `$.process.run` é 30 s. Sem um limite menor, um git lento num repositório enorme deixaria o painel meio minuto sem abrir. Com 4 s, o pior caso são 8 s (dois comandos) e o painel abre sem as cores.
- **`git rev-parse --show-prefix`** diz onde a pasta da sessão fica dentro do repositório: vazio na raiz, `mods/` se você abriu o Claude Code em `mods/`. Os caminhos do `git status` são relativos à raiz do repositório, e o prefixo é o que falta para ligá-los à pasta da sessão. Se o comando falhar (`exitCode` diferente de 0), a pasta não é um repositório. Nesse caso o mod devolve `undefined` e o painel mostra tudo, menos `.git` e `node_modules`.
- **`git status --porcelain -z --branch --ignored -- .`** devolve uma linha por item, no formato `XY caminho`, separadas por `\0`:

  | `XY` | Significa | No painel |
  |------|-----------|-----------|
  | `!!` | ignorado pelo `.gitignore` | esmaecido |
  | `??` | novo, ainda fora do git | verde |
  | `A ` | novo, já no `git add` | verde |
  | ` M`, `M `, `MM`... | modificado | amarelo |

  O `-z` (separar por `\0` em vez de quebra de linha) faz o git escrever os caminhos sem aspas nem escapes, mesmo os que têm espaço ou acento.

  O `--branch` acrescenta um primeiro item, que começa com `## `: `## main...origin/main [ahead 1, behind 2]`. Ele custa nada (é a mesma chamada) e dá a linha do topo do painel.

A segunda metade da função percorre essas linhas e guarda tudo num objeto `info`:

```ts
const info: InfoGit = { estados: new Map(), alterados: [] }
// Com -z, cada item é "XY caminho" seguido de \0. Com --branch, o primeiro é "## branch".
const itens = status.split('\0')
for (let i = 0; i < itens.length; i++) {
  const item = itens[i]
  if (!item) continue
  if (item.startsWith('## ')) {
    info.branch = lerBranch(item.slice(3))
    continue
  }
  const xy = item.slice(0, 2)
  if (/[RC]/.test(xy)) i++ // renomeado/copiado: o item seguinte é o nome antigo
  const doRepositorio = item.slice(3).replace(/\/$/, '')
  if (!doRepositorio.startsWith(prefixoGit)) continue
  // Monta o caminho a partir da pasta da sessão, a mesma que o $.fs.list percorre.
  const relativo = doRepositorio.slice(prefixoGit.length)
  const absoluto = `${pasta}/${relativo}`

  if (xy === '!!') {
    info.estados.set(absoluto, 'ignorado') // não entra em alterados nem marca as pastas acima
    continue
  }
  const git = xy === '??' || xy[0] === 'A' ? 'novo' : 'modificado'
  info.estados.set(absoluto, git)
  info.alterados.push({ caminho: item.endsWith('/') ? `${relativo}/` : relativo, git })

  // Marca as pastas acima, para a mudança aparecer mesmo com elas recolhidas.
  for (let pai = absoluto.slice(0, absoluto.lastIndexOf('/')); pai.length > pasta.length; pai = pai.slice(0, pai.lastIndexOf('/'))) {
    if (!info.estados.has(pai)) info.estados.set(pai, 'mudou-dentro')
  }
}
info.alterados.sort((a, b) => a.caminho.localeCompare(b.caminho))
return info
```

- Pastas inteiras ignoradas ou novas vêm com `/` no fim (`dist/`), que o `.replace(/\/$/, '')` tira. Na lista `alterados` a barra volta, para o filtro "só alterados" saber que `src/nova/` é uma pasta.
- Um arquivo renomeado ocupa dois itens: o nome novo e, logo depois, o antigo. O `i++` pula o antigo. O `R` pode estar em qualquer uma das duas colunas do `XY`, por isso o teste olha as duas.
- O caminho absoluto é montado a partir de `pasta` (o `$.session.cwd()`), não da raiz que o git diz. Se a pasta da sessão é um link simbólico, o git devolveria o caminho real, diferente do que o `$.fs.list` percorre, e nenhuma cor bateria.
- O laço de dentro sobe de pasta em pasta até a raiz e marca cada uma como `mudou-dentro`. É ele que põe o `•` em `mods/` quando você mexe em `mods/arvore-arquivos/hooks/register.tsx`.

O item `## ` é lido por `lerBranch`:

```ts
// Lê a primeira linha do status com --branch, sem o "## ":
// "main...origin/main [ahead 1, behind 2]", "main", "No commits yet on main", "HEAD (no branch)".
function lerBranch(cabecalho: string): Branch {
  const nome = /^(?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.\S+)?(?: \[.*\])?$/.exec(cabecalho)?.[1] ?? cabecalho
  const numero = (re: RegExp) => Number(re.exec(cabecalho)?.[1] ?? 0)
  return { nome, aFrente: numero(/ahead (\d+)/), atras: numero(/behind (\d+)/) }
}
```

- A expressão regular tira o que vem depois do nome: `...origin/main` (o remoto que a branch segue) e `[ahead 1, behind 2]`. Numa branch sem remoto, o item é só `main`.
- `ahead` e `behind` são buscados à parte, porque cada um pode faltar. O que falta vale 0.
- O formato *porcelain* é estável entre versões do git e não muda com o idioma do sistema. Por isso o mod pode procurar pelas palavras em inglês.

### 5c. Montar a árvore

```ts
async function montarArvore($, ctx, relativa = '', prefixo = '', herdado?) {
  const absoluta = relativa ? `${ctx.raiz}/${relativa}` : ctx.raiz
  let lidos
  try {
    lidos = await $.fs.list(absoluta)
  } catch {
    return [] // pasta sem permissão de leitura, ou apagada no meio da leitura: aparece vazia
  }
  const itens = lidos
    .filter(item => !IGNORAR.has(item.name))
    .sort(/* pastas primeiro, depois ordem alfabética */)

  for (const [i, item] of itens.entries()) {
    const ehUltimo = i === itens.length - 1
    const ehPasta = item.kind === 'dir'
    const caminho = relativa ? `${relativa}/${item.name}` : item.name
    const estaAberta = ehPasta && ctx.abertas.has(caminho)
    // Dentro de uma pasta nova ou ignorada, o git lista só a pasta: os filhos herdam o estado.
    // Um item ignorado dentro de uma pasta nova é listado à parte e continua ignorado.
    const proprio = ctx.git?.estados.get(`${absoluta}/${item.name}`)
    const git = proprio === 'ignorado' ? proprio : (herdado ?? proprio)
    // uma linha com ├── (ou └── se ehUltimo); se a pasta está aberta, chama a si mesma
  }
}
```

- `$.fs.list(pasta)` devolve `{ name, kind, ... }` para cada item. `kind` vale `'file'`, `'dir'` ou `'other'`. Um link simbólico é `'other'`, mesmo que aponte para uma pasta: o mod não entra nele, então um link que aponta para cima (`a -> ..`) não vira uma árvore sem fim.
- Se `$.fs.list` falha (uma pasta sem permissão de leitura), o `try` faz essa pasta aparecer vazia. Sem ele, o erro derrubaria a árvore inteira, e o hook do `turn.complete` falharia a cada turno.
- A função é **recursiva**: para cada pasta **aberta**, ela chama a si mesma com um prefixo maior (`│   ` ou `    `). Isso desenha as linhas verticais da árvore. Uma pasta fechada não é lida do disco, então um projeto grande não pesa.
- O `ctx` (contexto) junta o que vale para a árvore inteira: a raiz, as pastas abertas (um `Set`, para consultar rápido) e a resposta do git.
- `herdado` passa `'novo'` ou `'ignorado'` para tudo o que está dentro de uma pasta nova ou ignorada. O git lista a pasta (`?? src/nova/`, `!! output/`), mas não os arquivos dela.
- `IGNORAR` continua pulando `.git` e `node_modules`, inclusive fora de um repositório git.

O módulo não tem acesso ao `fs` nem ao `child_process` do Node.js. Arquivos são lidos pelo `$.fs`, e programas rodam pelo `$.process`.

### 5d. Abrir, fechar, atualizar e as ações do painel

```ts
// Compara dois valores do $.state: só se grava o que mudou, e a releitura periódica não redesenha o painel à toa.
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

let leitura = 0

async function atualizar($) {
  const esta = ++leitura
  const pasta = await $.session.cwd()
  const git = await lerGit($, pasta)
  const ctx = { raiz: pasta, abertas: new Set(await read($, abertas)), git }
  const novas = await montarArvore($, ctx)
  if (esta !== leitura) return // uma leitura mais nova começou depois desta: ela grava
  const mudancas = git?.alterados ?? []
  const novaBranch = git?.branch ?? null
  if ((await read($, raiz)) !== pasta) await update($, raiz, () => pasta)
  if (!igual(await read($, linhas), novas)) await update($, linhas, () => novas)
  if (!igual(await read($, alterados), mudancas)) await update($, alterados, () => mudancas)
  if (!igual(await read($, branch), novaBranch)) await update($, branch, () => novaBranch)
}

async function alternarPasta($, caminho) {
  await update($, abertas, lista => (lista.includes(caminho) ? lista.filter(c => c !== caminho) : [...lista, caminho]))
  await atualizar($)
}

async function mencionar($, caminho) {
  const mencao = caminho.includes(' ') ? `@"${caminho}"` : `@${caminho}`
  await $.prompt.fill({ text: `${mencao} `, mode: 'insert' })
}

async function abrir($) {
  await atualizar($)
  await $.ui.open({ id: PAINEL, title: TITULO })
  await update($, estaAberto, () => true)
  ligarRelogio($)
}

async function fechar($) {
  await $.ui.close({ id: PAINEL })
  await update($, estaAberto, () => false)
}
```

- **`igual`** compara o valor novo com o guardado. Um `update` redesenha quem leu o valor, mesmo que ele não tenha mudado. Como a árvore é relida a cada 5 segundos (passo 5g), gravar sempre faria o painel piscar sem motivo. Comparar o texto JSON dos dois valores basta: eles são listas e objetos simples.
- Por que um `if` por átomo, e não uma função `trocar($, atomo, valor)`? O `validate` precisa saber, só lendo o código, quais chaves cada `read` e `update` tocam. Uma função que recebe o átomo como parâmetro esconde isso, e o `validate` recusa: `the state library's read takes a source the scan can read`.
- **`leitura`** conta as chamadas de `atualizar`. Duas podem se cruzar: você clica numa pasta enquanto o fim do turno relê a árvore. Sem o contador, a que terminasse por último gravaria, mesmo sendo a mais velha, e o clique pareceria perdido. Com ele, só a mais nova grava.
- `$.ui.open` só *pede* o painel. Quem desenha o conteúdo é o hook do passo 5f. Os dois se encontram pelo `id`.
- **`alternarPasta`** tira o caminho da lista `abertas` se ele estava lá, ou põe se não estava, e monta a árvore de novo. Fechar uma pasta não tira as subpastas da lista. Por isso, quando você a reabre, as subpastas que estavam abertas voltam abertas.
- **`mencionar`** (chamada pela tecla `c` da pré-visualização, passo 5f') usa `$.prompt.fill` para escrever no prompt. `mode: 'insert'` põe o texto onde está o cursor e mantém o que você já digitou. Os outros modos são `'replace'` (troca tudo) e `'append'` (põe no fim). O `@caminho` é a mesma menção que você digitaria à mão: ao enviar, o Claude lê o arquivo. Um caminho com espaço vai entre aspas.

### 5e. O botão

```tsx
on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
  const { Box, Button, Text } = $.ui.resolve(e)
  const aberto = await read($, estaAberto)
  const controle =
    e.viewport?.isFullscreen === false ? (
      <Text dimColor>{aberto ? 'arquivos: ctrl+x tab' : 'arquivos: /arvore'}</Text>
    ) : (
      <Button key="alternar" plain onPress={() => (aberto ? fechar($) : abrir($))}>
        <Text color="white" backgroundColor="blue">
          {aberto ? ' ✕ arquivos ' : ' ≡ arquivos '}
        </Text>
      </Button>
    )

  // Com um modo ligado, ele ocupa a primeira linha e o botão fica embaixo.
  // Sem modo, uma linha em branco ocupa o lugar dele e mantém o botão na segunda.
  return (
    <Box flexDirection="column" alignItems="flex-end">
      {e.props.modes.length === 0 && <Text> </Text>}
      {await next(e)}
      {controle}
    </Box>
  )
})
```

**Onde o botão aparece.** Abaixo do prompt há três lugares onde um mod pode desenhar, mas só um deles aceita botão:

| Lugar (`component`) | Onde fica | Aceita `Button`? |
|---------------------|-----------|------------------|
| `StatusLine` | linha de status, abaixo do prompt | não: só `Box`, `Text` e `Link` |
| `BesidePrompt` | à direita do prompt | não: só `Box`, `Text` e `Client` |
| `SessionMode` | à direita, na linha de baixo, onde aparecem os modos (`focus`, ...) | **sim** |

Se você tentar pôr um `Button` num lugar que não aceita, o Claude Code pula o hook e escreve o motivo na conversa, por exemplo: `Button in a StatusLine, which draws only Box, Text and Link: take it out`.

**Detalhes do código:**

- **Segunda linha.** A primeira fica livre para o que o Claude Code mostra ali. O desenho é uma coluna (`flexDirection="column"`), alinhada à direita (`alignItems="flex-end"`). Com um modo ligado, ele ocupa a primeira linha. Sem modo (`e.props.modes` vazio), um `<Text> </Text>` em branco ocupa o lugar. Um `height` fixo não serve: o `SessionMode` recusa um `Box` com essa propriedade em volta do que o motor desenha.
- **`{await next(e)}`** desenha o que o Claude Code já mostraria ali (os modos). Sem isso, o mod esconderia os modos e os desenhos de outros mods nesse lugar.
- **`plain`** tira os colchetes do botão (`[ label ]`), e o `<Text>` de dentro define a aparência: branco sobre fundo azul.
- **`key="alternar"`** é o endereço do botão. O teste do passo 6 usa esse endereço para apertá-lo.
- Os elementos (`Box`, `Button`, `Text`) **não são globais**. Eles vêm de `$.ui.resolve(e)`, porque cada superfície (terminal, desktop, ...) tem os seus.
- Clique na etiqueta para abrir ou fechar o painel.
- **`e.viewport?.isFullscreen`** diz em qual layout o terminal está. Com `false` (o layout normal, sem cliques), um botão não reagiria a nada, então o hook desenha no lugar uma dica em cinza: `arquivos: /arvore` com o painel fechado, `arquivos: ctrl+x tab` com ele aberto. O `?.` e a comparação com `false` mantêm o botão quando o Claude Code não informa o layout.

### 5f. O painel

```tsx
{lista.map(l => (
  <Box>
    <Text dimColor>{l.prefixo}</Text>
    {l.ehPasta ? (
      <Button key={`pasta:${l.caminho}`} plain onPress={() => alternarPasta($, l.caminho)}>
        <Text bold={l.git !== 'ignorado'} dimColor={l.git === 'ignorado'} color={l.git === 'novo' ? 'green' : 'blue'}>
          {l.estaAberta ? '▾ ' : '▸ '}{l.nome}/
        </Text>
        {l.git === 'mudou-dentro' && <Text color="yellow"> •</Text>}
      </Button>
    ) : (
      <Button key={`arquivo:${l.caminho}`} plain onPress={() => verArquivo($, l.caminho)}>
        <Text dimColor={l.git === 'ignorado'} color={l.git && l.git !== 'ignorado' ? COR[l.git] : undefined}>{l.nome}</Text>
      </Button>
    )}
  </Box>
))}
```

- `requestId: PAINEL` faz o hook desenhar só o painel com esse `id`.
- Cada linha é um `<Box>` (lado a lado, por padrão) com os traços da árvore em cinza (`dimColor`) e um **botão** com o nome.
- **Cada botão precisa de um `key` só dele.** É o endereço que o terminal usa para achar o botão depois de redesenhar. O caminho já é único, e os prefixos `pasta:` e `arquivo:` evitam que um arquivo e o botão `atualizar` tenham o mesmo endereço.
- Um `Button` aceita como filhos só texto e `<Text>`. Por isso o `•` é um segundo `<Text>`, e não um `<Box>`.
- `COR` traduz o estado do git numa cor: `{ modificado: 'yellow', novo: 'green', 'mudou-dentro': 'yellow' }`. Um item ignorado não tem cor própria: recebe `dimColor` (e a pasta perde o negrito, que o terminal não combina com o esmaecido).
- O botão `Atualizar` tem `hotkey="r"`: com o painel em foco, a tecla `r` aperta o botão.
- Clicar num arquivo chama `verArquivo` (passo 5f'), que abre a pré-visualização.

O hook do painel monta duas listas e escolhe uma pelo filtro:

```tsx
// Uma pasta nova ("src/") aparece, mas não abre: o git a lista inteira, sem os arquivos de dentro.
const soMudancas = (
  <Box flexDirection="column">
    {mudancas.length === 0 && <Text dimColor>(nenhum arquivo modificado ou novo)</Text>}
    {mudancas.map(a =>
      a.caminho.endsWith('/') ? (
        <Text color={COR[a.git]}>{a.caminho}</Text>
      ) : (
        <Button key={`arquivo:${a.caminho}`} plain onPress={() => verArquivo($, a.caminho)}>
          <Text color={COR[a.git]}>{a.caminho}</Text>
        </Button>
      ),
    )}
  </Box>
)

return (
  <Box flexDirection="column">
    <Text bold>{nomeDaRaiz}/</Text>
    {topo !== '' && <Text dimColor>{topo}</Text>}
    {filtro ? soMudancas : arvore}
    {/* ... rodapé ... */}
    <Box marginTop={1} gap={1}>
      <Button key="atualizar" label="Atualizar" hotkey="r" onPress={() => atualizar($)} />
      <Button
        key="filtro"
        label={filtro ? 'Árvore completa' : 'Só alterados'}
        hotkey="a"
        onPress={() => update($, soAlterados, f => !f)}
      />
    </Box>
  </Box>
)
```

- **`arvore`** é a lista do começo desta seção. **`soMudancas`** é a lista plana de `alterados`, com o caminho inteiro (`src/app.ts`), que é o que importa quando a pergunta é "o que mudou?".
- Os botões das duas listas têm o mesmo `key` (`arquivo:src/app.ts`): o arquivo é o mesmo, só a lista muda.
- O botão do filtro não relê nada: ele só inverte `soAlterados`, e o hook redesenha porque leu esse átomo.
- **`topo`** vem de `resumo(branch, alterados)`, que monta `main ↑1 · 1 modificado · 1 novo`. Fora de um repositório git, `branch` é `null` e a linha não aparece.

### 5f'. A pré-visualização

Ler um arquivo pelo Claude custa tokens: o conteúdo entra no contexto. Para só *olhar* um arquivo, o mod lê o disco e desenha o texto num segundo painel, sem passar pelo modelo.

```ts
// Lê o diff do arquivo contra o último commit (o que está e o que não está no stage).
// Devolve só a partir do primeiro "@@": o cabeçalho "diff --git ... index ..." não é um trecho de diff.
// undefined quando não há trecho: arquivo binário, repositório sem commits ou git que falhou.
async function lerDiff($, pasta, caminho) {
  // --no-ext-diff e --no-textconv: o .git/config não escolhe um programa para rodar aqui.
  const saida = await rodarGit($, pasta, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--', caminho])
  const inicio = saida?.indexOf('@@') ?? -1
  return saida !== undefined && inicio >= 0 ? saida.slice(inicio, inicio + LIMITE) : undefined
}

// Lê o começo do arquivo (até LIMITE bytes) e diz se foi cortado ou se é binário.
async function lerConteudo($, absoluto) {
  try {
    const { size } = await $.fs.stat(absoluto)
    const texto = await $.fs.read(absoluto, { length: LIMITE })
    if (texto.includes('\0')) return { texto: '', aviso: 'Arquivo binário: não há texto para mostrar.' }
    if (size > LIMITE) return { texto, aviso: `Mostrando os primeiros ${LIMITE / 1000} kB de ${Math.round(size / 1000)} kB.` }
    return { texto }
  } catch {
    return { texto: '', aviso: 'Não foi possível ler o arquivo.' }
  }
}

// Monta a pré-visualização de um arquivo: o diff se ele está modificado, senão o conteúdo.
async function carregarVisto($, caminho, modo?) {
  const pasta = (await read($, raiz)) || (await $.session.cwd())
  const temDiff = (await read($, alterados)).some(a => a.caminho === caminho && a.git === 'modificado')
  if ((modo ?? (temDiff ? 'diff' : 'conteudo')) === 'diff') {
    const diff = await lerDiff($, pasta, caminho)
    if (diff !== undefined) return { caminho, modo: 'diff', texto: diff, temDiff }
  }
  return { caminho, modo: 'conteudo', temDiff, ...(await lerConteudo($, `${pasta}/${caminho}`)) }
}

// Abre (ou troca) a pré-visualização. O foco vai para ela: as setas rolam o texto e as teclas c e d respondem.
async function verArquivo($, caminho, modo?) {
  await update($, visto, () => null) // some o arquivo anterior enquanto o novo é lido
  await $.ui.open({ id: VISTA, title: caminho.split('/').pop() || caminho, focus: true })
  ligarRelogio($)
  const novo = await carregarVisto($, caminho, modo)
  await update($, visto, () => novo)
}
```

- **`git diff HEAD -- caminho`** compara o arquivo no disco com o último commit, juntando o que já foi para o stage (`git add`) e o que não foi. O `--` antes do caminho garante que um arquivo chamado `-x` não vire uma opção do git.
- **`--no-ext-diff` e `--no-textconv`** têm o mesmo motivo do `core.fsmonitor=false` (passo 5b): o `.git/config` de um repositório pode mandar o `git diff` rodar um programa. Com as duas opções, ele só compara texto.
- A saída do `git diff` começa com `diff --git`, `index ...`, `--- a/...` e `+++ b/...`. O elemento `Code` que desenha o diff espera trechos que começam em `@@ -1,3 +1,4 @@`. Por isso o mod corta tudo antes do primeiro `@@`. Sem nenhum `@@` (arquivo binário, ou repositório sem commit), `lerDiff` devolve `undefined` e a pré-visualização mostra o conteúdo.
- **`$.fs.read(caminho, { length })`** lê só os primeiros `LIMITE` bytes (100 mil). Um painel desenha no máximo 100 mil caracteres, e um arquivo de log de 50 MB não precisa ser lido inteiro para mostrar o começo. **`$.fs.stat`** dá o tamanho para o aviso de corte.
- Um arquivo binário (uma imagem, um `.zip`) tem bytes `\0`, que um texto não tem. Desenhá-lo daria caracteres sem sentido; o mod mostra um aviso.
- **`focus: true`** no `$.ui.open` põe o teclado no painel novo. Com dois painéis abertos, o Claude Code mostra cada um como uma aba.

O desenho da pré-visualização:

```tsx
on('ui.render', { component: 'Pane', requestId: VISTA }, async ($, e) => {
  const { Box, Button, Code, Text } = $.ui.resolve(e)
  const v = await read($, visto)
  if (!v) return <Text dimColor>Lendo…</Text>

  return (
    <Box flexDirection="column">
      <Text bold>{v.caminho}</Text>
      <Box gap={1} marginBottom={1}>
        <Button key="citar" label="Citar no prompt" hotkey="c" onPress={() => mencionar($, v.caminho)} />
        {v.temDiff && (
          <Button
            key="modo"
            label={v.modo === 'diff' ? 'Ver conteúdo' : 'Ver diff'}
            hotkey="d"
            onPress={() => verArquivo($, v.caminho, v.modo === 'diff' ? 'conteudo' : 'diff')}
          />
        )}
      </Box>
      {v.aviso && <Text dimColor>{v.aviso}</Text>}
      {v.texto !== '' &&
        (v.modo === 'diff' ? (
          <Code source={v.texto} path={v.caminho} format="diff" />
        ) : (
          <Code source={v.texto} path={v.caminho} startLine={1} />
        ))}
    </Box>
  )
})
```

- **`Code`** desenha código. Com `path`, ele descobre a linguagem pela extensão (`.ts`, `.py`) e colore a sintaxe. `startLine={1}` liga a coluna de números de linha. Com `format="diff"`, ele desenha as linhas `+` em verde, as `-` em vermelho e os números de linha de cada lado.
- Os botões ficam **no topo**: num arquivo longo, botões no fim sumiriam rolando o texto. Com o painel em foco, as teclas `c` e `d` os apertam de qualquer ponto.
- O painel rola sozinho: com ele em foco, as setas e `PgUp`/`PgDn` movem o texto.

- Fora da tela cheia (`e.viewport?.isFullscreen === false`), o rodapé do painel ganha a linha `sem mouse: ctrl+x tab entra · Tab anda · Enter escolhe · Esc sai`. Com o painel em foco, `Enter` aperta o botão onde está o foco, como um clique.

### 5g. Manter tudo em dia

```ts
on('ui.close', async ($, e, next) => {
  if (e.id === PAINEL) await update($, estaAberto, () => false)
  if (e.id === VISTA) await update($, visto, () => null)
  return next(e)
}).catch(($, e, next) => next(e))

on('turn.complete', async ($, e, next) => {
  if (await read($, estaAberto)) await atualizar($)
  await releVisto($)
  return next(e)
})
```

- **`ui.close`** roda sempre que um painel fecha, inclusive pelo X do próprio painel, que não passa pelo `fechar()`. Assim o botão sabe que deve voltar a `≡ arquivos`, e o relógio (abaixo) sabe que a pré-visualização fechou.
- O **`.catch`** é uma rede de segurança. Se o hook der erro, `next(e)` deixa o painel fechar mesmo assim. O `validate` avisa (`gating hook without .catch`) quando um hook que pode bloquear uma ação não tem essa rede.
- **`turn.complete`** roda no fim de cada resposta do Claude. Ele pode ter criado, apagado ou mudado arquivos, então o mod relê a árvore, pergunta ao git de novo e relê o arquivo aberto (`releVisto`). As cores e o diff se atualizam sozinhos.

Entre um turno e outro, o disco também muda: um `git pull`, um `git checkout` ou um editor em outro terminal. Para isso, o mod relê tudo a cada 5 segundos, enquanto um dos painéis está aberto:

```ts
// A releitura periódica: um só relógio, que só roda com um dos painéis aberto.
let relogio: Timer | undefined
let relendo = false

function ligarRelogio($) {
  if (relogio) return
  relogio = $.clock.every(INTERVALO, () => {
    if (relendo) return // a releitura anterior ainda não terminou (git lento): pula esta
    relendo = true
    reler($).finally(() => (relendo = false))
  })
}

function desligarRelogio() {
  relogio?.cancel()
  relogio = undefined
}

async function reler($) {
  try {
    const arvoreAberta = await read($, estaAberto)
    const arquivoAberto = (await read($, visto)) !== null
    if (!arvoreAberta && !arquivoAberto) return desligarRelogio()
    await atualizar($)
    if (arquivoAberto) await releVisto($)
  } catch {
    // uma falha numa releitura não derruba o relógio: a próxima tenta de novo
  }
}
```

- **`$.clock.every(ms, fn)`** chama `fn` a cada `ms` milissegundos e devolve um `Timer`, cujo `cancel()` para o relógio. O módulo não tem `setInterval`: o tempo, como o disco, vem pelo `$`.
- **Um relógio só.** `ligarRelogio` é chamado ao abrir a árvore e ao abrir a pré-visualização; o `if (relogio) return` impede um segundo relógio.
- **O relógio se desliga sozinho.** Fechar um painel não chama `desligarRelogio` direto: a próxima volta de `reler` vê os dois painéis fechados e para. Assim o fechamento pelo X, pelo botão, pelo `/arvore` ou pelo `/clear` tem o mesmo efeito, sem um hook para cada caminho.
- **`relendo`** evita voltas sobrepostas. Num repositório lento (em `/mnt/c` no WSL, por exemplo), o git pode levar mais de 5 segundos. Sem a trava, as releituras se empilhariam.
- O custo é baixo: com o `igual` do passo 5d, uma volta em que nada mudou não grava nada nem redesenha. O que resta são duas chamadas ao git, que leem só a pasta local.

### 5g'. Sobreviver ao `/clear`

```ts
// O $.state é da conversa: o /clear começa outra, o painel fecha e estaAberto volta a false.
// Esta variável do módulo sobrevive ao /clear e lembra se o painel deve voltar.
let reabrirDepoisDoClear = false

on('session.end', async ($, e, next) => {
  if (e.reason === 'clear') reabrirDepoisDoClear = await read($, estaAberto)
  return next(e)
})

on('classic.SessionStart', async ($, e, next) => {
  if (e.source === 'clear' && reabrirDepoisDoClear) {
    reabrirDepoisDoClear = false
    await abrir($)
  }
  return next(e)
}).catch(($, e, next) => next(e))
```

O `/clear` começa uma conversa nova no mesmo processo. O painel fecha e os átomos em `$.state` voltam ao valor inicial, então o `estaAberto` da conversa nova é `false`. A variável `reabrirDepoisDoClear` fica fora do `register`, no módulo, que continua carregado depois do `/clear`.

- **`session.end`** com `e.reason === 'clear'` roda antes da troca, quando `estaAberto` ainda tem o valor antigo. O hook anota se o painel estava aberto.
- **`classic.SessionStart`** com `e.source === 'clear'` roda no começo da conversa nova (o `session.start` não roda de novo). Se o painel estava aberto, `abrir()` relê a árvore, abre o painel e marca `estaAberto`. As pastas abertas antes do `/clear` voltam fechadas, porque `abertas` também foi zerado. O `.catch` tem o mesmo papel do que está no `ui.close`: se o hook falhar, a conversa nova começa mesmo assim.

### 5h. O comando `/arvore`

```ts
on('session.start', async ($, e, next) => {
  await $.command.register({ name: 'arvore', description: 'Abre ou fecha o painel com a árvore de arquivos' })
  const paineis = await $.ui.panes()
  if (!paineis.some(p => p.id === PAINEL)) await update($, estaAberto, () => false)
  if (!paineis.some(p => p.id === VISTA)) await update($, visto, () => null)
  if (paineis.some(p => p.id === PAINEL || p.id === VISTA)) ligarRelogio($)
  return next(e)
})

on('command.run', { command: 'arvore' }, async ($, e) => {
  if (await read($, estaAberto)) { await fechar($); return { text: 'Painel de arquivos fechado.' } }
  await abrir($)
  if (e.presentation?.isFullscreen !== false) return { text: 'Painel de arquivos aberto.' }
  return { text: `Painel de arquivos aberto acima do prompt. Use ctrl+x tab para entrar nele, Tab para andar e Enter para abrir uma pasta ou ver um arquivo. ${DICA_TELA_CHEIA}` }
})
```

O comando é registrado no `session.start` e respondido pelo hook `command.run`. O `text` devolvido aparece na conversa.

`e.presentation` diz onde a resposta do comando vai aparecer: `isFullscreen` é o mesmo fato que o `e.viewport.isFullscreen` dos desenhos. Fora da tela cheia, a resposta ensina a usar o painel pelo teclado e termina com `DICA_TELA_CHEIA`: *Para o painel ao lado e cliques do mouse, inicie o Claude Code com CLAUDE_CODE_NO_FLICKER=1.*

O `session.start` também roda a cada recarga do mod. Uma recarga pode tirar o painel da tela sem passar pelo hook `ui.close`, e o `$.state` sobrevive a ela: `estaAberto` ficaria `true` com o painel fechado, o botão mostraria `✕` e o fim de cada turno releria o disco à toa. `$.ui.panes()` lista os painéis do mod que existem agora; se o `arvore` não está entre eles, o hook acerta `estaAberto`, e o mesmo vale para a pré-visualização e o `visto`.

A recarga também zera as variáveis do módulo, e o `relogio` é uma delas: o relógio antigo some com o módulo antigo. Se um dos painéis continua aberto, o `session.start` liga um relógio novo.

## Passo 6: conferir e rodar

```bash
claude plugin validate mods/arvore-arquivos
claude --plugin-dir mods/arvore-arquivos --plugin-dir mods/status-sessao
```

O `--plugin-dir` pode ser repetido para carregar os dois mods juntos.

O `validate` deve listar, entre outras linhas:

```
./register.tsx hooks: session.start, command.run{command=arvore}, ui.render{component=SessionMode}, ui.render{component=Pane, requestId=arvore} ..., ui.render{component=Pane, requestId=arquivo} ..., ui.close, turn.complete, session.end, classic.SessionStart
./register.tsx calls: $.clock.every (via ligarRelogio), $.command.register, $.fs.list (via montarArvore), $.fs.read (via lerConteudo), $.fs.stat (via lerConteudo), $.process.run (via rodarGit), $.prompt.fill (via mencionar), ...
./register.tsx state writes: arvore-arquivos.abertas, arvore-arquivos.alterados, arvore-arquivos.branch, arvore-arquivos.estaAberto, arvore-arquivos.linhas, arvore-arquivos.raiz, arvore-arquivos.soAlterados, arvore-arquivos.visto
```

A linha `calls` mostra o que o mod faz fora dele. É por ela que alguém que vai instalar o mod vê, sem ler o código, que ele roda programas (`$.process.run`), lê arquivos (`$.fs.read`) e escreve no prompt (`$.prompt.fill`).

Logo abaixo aparecem duas linhas que o `status-sessao` não tinha: `Hosts not read for: modules (1)` e `Hosts not declared`. Como o mod roda um programa, o `validate` avisa que não consegue saber, lendo o código, a quais endereços da rede esse programa chega, e lembra que eles podem ser declarados em `network.hosts` no `plugin.json`. O `git status`, o `git rev-parse` e o `git diff` só leem a pasta local, então não há nada a declarar. O aviso `ICON_MISSING` é o mesmo do capítulo 2, e o resultado continua `✔ Validation passed`.

### Testar o botão sem abrir o Claude Code

`tests/botao.test.tsx` monta o botão, aperta e confere o texto:

```tsx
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
```

- `$.ui.mount(...)` desenha um lugar da tela (aqui o `SessionMode`) só com o seu mod.
- Um segundo teste do arquivo monta o `SessionMode` sem modo (`modes: []`) e confere a linha em branco acima do botão. Ele falha na versão 0.5.0.
- `ui.press({ key })` aperta o botão pelo `key` dele, e `ui.find({ key })` devolve o que está desenhado.
- O teste não tem disco nem tela de verdade. Por isso, cada chamada que o mod faz ao `$` (`session.cwd`, `process.run`, `fs.list`, `ui.open`, `ui.close`) precisa de uma resposta falsa com `on(...)` devolvendo `{ value }`. Sem ela, o teste falha com `no implementation for ui.open`.
- Aqui o `process.run` responde `exitCode: 128`, que é o que o git devolve fora de um repositório. Assim o teste do botão não depende do git.

> Foi esse teste que mostrou por que `fechar()` também faz `update($, estaAberto, () => false)`. Quando o `$.ui.close` é respondido por outra coisa (aqui, o teste), o evento `ui.close` não chega ao mod, e o botão ficaria preso em `✕`. Gravar o estado no próprio `fechar()` não depende disso.

### Testar o painel com um projeto de mentira

`tests/painel.test.tsx` monta um projeto falso: um disco (`DISCO`, uma lista de itens por pasta) e a saída que o `git status` daria (`GIT_STATUS`):

```tsx
const DISCO: Record<string, FsEntry[]> = {
  '/projeto': [pasta('src'), pasta('dist'), arquivo('README.md'), arquivo('.env')],
  '/projeto/src': [arquivo('app.ts'), arquivo('novo.ts')],
}
const GIT_STATUS = [' M src/app.ts', '?? src/novo.ts', '!! dist/', '!! .env', ''].join('\0')
```

A resposta falsa do `process.run` olha o `argv` para saber qual comando o mod rodou:

```tsx
const saidaDoGit = (stdout: string) => ({
  value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

// rev-parse --show-prefix: a sessão está na raiz do repositório, então o prefixo é vazio.
on('process.run', (_, e) => saidaDoGit(e.argv.includes('rev-parse') ? '\n' : GIT_STATUS))
```

Os testes então montam o painel (`component: 'Pane', requestId: 'arvore'`) e apertam os botões pelo `key`:

```tsx
await ui.press({ key: 'pasta:src' })
expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▾ src/ •')
expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeDefined()
```

O `projeto(on)` também chama `mock.clock(on)`. Ao abrir o painel, o mod liga o relógio do passo 5g, e o `$.clock.every` precisa de uma resposta como qualquer outra chamada. O `mock.clock` responde com um relógio de mentira, que só anda quando o teste manda.

### Testar a pré-visualização, o filtro e o relógio

`tests/arquivo.test.tsx` monta um projeto com um arquivo modificado e um novo, e o `process.run` falso responde também ao `git diff`. O `$.ui.mount` do segundo painel usa `requestId: 'arquivo'`:

```tsx
await painel.press({ key: 'arquivo:src/app.ts' })

const vista = await $.ui.mount(VISTA)
// Só os trechos a partir do "@@": o cabeçalho do git não é um diff que o Code desenhe.
expect((await vista.find({ type: 'Code' }))?.props).toMatchObject({ format: 'diff', source: DIFF.slice(DIFF.indexOf('@@')) })
```

O `Code` não guarda `key`, então o teste o procura pelo tipo (`{ type: 'Code' }`). O `props` devolvido mostra o que o mod mandou desenhar.

Para o `prompt.fill`, a resposta falsa guarda o que o mod escreveu, e o teste aperta o botão `citar` da pré-visualização:

```tsx
const escrito: string[] = []
on('prompt.fill', (_, e) => {
  escrito.push(e.text)
  return { isFilled: true, text: e.text, cursor: e.text.length }
})
// ...
await painel.press({ key: 'arquivo:README.md' })
const vista = await $.ui.mount(VISTA)
await vista.press({ key: 'citar' })
expect(escrito).toEqual(['@README.md '])
```

O relógio de mentira é o que permite testar a releitura periódica sem esperar 5 segundos de verdade. `relogio.advance(5000)` anda o relógio e roda o que estava marcado para esse tempo:

```tsx
// Um arquivo aparece no disco (um git pull, um editor externo): sem turno, a árvore o mostra.
DISCO['/projeto']!.push(arquivo('CHANGELOG.md'))
await relogio.advance(5000)
expect(statusLidos()).toBe(2)
expect(await painel.find({ key: 'arquivo:CHANGELOG.md' })).toBeDefined()
```

Rode os testes com:

```bash
claude plugin test mods/arvore-arquivos
```

```
tests/arquivo.test.tsx:
(pass) o topo do painel mostra a branch, o que falta enviar e o total de mudanças
(pass) clicar num arquivo novo mostra o conteúdo com números de linha
(pass) clicar num arquivo modificado mostra o diff, e d alterna para o conteúdo
(pass) na pré-visualização, c escreve @caminho no prompt
(pass) um arquivo binário não é desenhado como texto
(pass) o filtro mostra só os arquivos modificados e novos
(pass) com o painel aberto, a árvore é relida a cada 5 s; fechado, o relógio para

tests/botao.test.tsx:
(pass) o botão abre e fecha o painel
(pass) os modos do Claude Code continuam aparecendo
(pass) fora da tela cheia, no lugar do botão aparece a dica do /arvore

tests/painel.test.tsx:
(pass) mostra esmaecido o que o .gitignore ignora e marca a pasta com mudanças
(pass) clicar numa pasta abre e fecha
(pass) fora de um repositório git, mostra tudo menos .git e node_modules
(pass) o git roda sem fsmonitor, sem gravar o índice e com tempo limite
(pass) numa subpasta do repositório, as cores continuam certas
(pass) uma pasta que não se pode ler aparece vazia, sem quebrar a árvore
(pass) se o git não inicia ou passa do tempo, o painel abre sem as cores
(pass) fora da tela cheia, o painel ensina a navegar pelo teclado
```

Para simular o layout, `$.ui.mount` aceita `viewport: { columns, rows, isFullscreen }`, o mesmo `e.viewport` que o hook lê.

Um evento aceita um `on(...)` só por teste (o segundo falha com `registered twice`). Por isso os testes que mudam uma resposta (git, disco ou pasta da sessão) não usam `projeto(on)`: cada um registra as próprias respostas falsas, com a que ele quer mudar.

## Para experimentar

- Troque o fundo `blue` por `magenta`, ou tire o `backgroundColor` e deixe só `color="blue"` para um botão mais discreto.
- Coloque `'docs'` em `IGNORAR` para esconder a pasta do tutorial.
- Troque `mode: 'insert'` por `'replace'` em `mencionar` e veja o prompt ser trocado inteiro.
- Deixe as pastas da raiz abertas desde o início: no átomo `abertas`, troque `[]` por `['docs', 'mods']`.
- Mostre o tamanho de cada arquivo: `$.fs.list` já traz `size` em bytes.
- Mude `INTERVALO` para `2000` e veja a árvore acompanhar um `git checkout` quase na hora. Qual o custo de um intervalo muito curto num repositório grande?
- Na pré-visualização, mostre o diff só do que **não** está no stage: troque `'diff', 'HEAD'` por `'diff'` em `lerDiff`.
- Pinte os arquivos apagados: o git os marca com `D`, mas eles não estão mais no disco. Como fazer o painel mostrá-los riscados (`strikethrough`)?

Próximo: [4. Distribuir um mod pelo GitHub](04-distribuir-no-github.md).
