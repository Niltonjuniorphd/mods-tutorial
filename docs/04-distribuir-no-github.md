# 4. Distribuir um mod pelo GitHub

Até aqui, os mods rodavam com `claude --plugin-dir`, só na sua máquina. Neste capítulo, este repositório vira um **marketplace**: um lugar de onde outras pessoas instalam os mods com uma linha:

```
/plugin install status-sessao --marketplace Niltonjuniorphd/mods-tutorial
```

## O que é um marketplace

Um marketplace é um repositório que tem o arquivo `.claude-plugin/marketplace.json`. Esse arquivo lista os plugins (mods) do repositório e diz em que pasta cada um está.

```
mods-tutorial/
├── .claude-plugin/
│   └── marketplace.json      ← NOVO: faz do repositório um marketplace
├── docs/
└── mods/
    ├── status-sessao/        ← cada mod continua com o seu próprio plugin.json
    └── arvore-arquivos/
```

Não confunda os dois arquivos:

| Arquivo | Onde | O que diz |
|---------|------|-----------|
| `plugin.json` | dentro de cada mod | quem é **este** mod (nome, versão) |
| `marketplace.json` | na raiz do repositório | **quais** mods o repositório oferece e onde eles estão |

## Passo 1: o `marketplace.json`

`.claude-plugin/marketplace.json`, na raiz do repositório:

```json
{
  "name": "mods-tutorial",
  "owner": { "name": "Nilton" },
  "description": "Mods de exemplo do tutorial de mods para o Claude Code no terminal.",
  "plugins": [
    {
      "name": "status-sessao",
      "source": "./mods/status-sessao",
      "description": "Mostra numa linha abaixo da linha de dicas do prompt o uso da sessão (limite de 5h), o uso semanal, o uso da janela de contexto, o custo da tarefa desde o /clear e o cache-hit; avisa quando o contexto enche ou o cache expira; /relatorio abre um painel com a composição do contexto e o histórico de custo das tarefas."
    },
    {
      "name": "arvore-arquivos",
      "source": "./mods/arvore-arquivos",
      "description": "Um botão azul abaixo do prompt abre um painel à direita com a árvore de arquivos do projeto: pastas que abrem e fecham, cores do git, branch, filtro de alterados e pré-visualização com diff de cada arquivo."
    }
  ]
}
```

- `name`: o nome do marketplace. Ele aparece no identificador do mod instalado: `status-sessao@mods-tutorial`.
- `owner.name`: quem mantém o marketplace.
- `plugins[].name`: precisa ser **igual** ao `name` do `plugin.json` do mod.
- `plugins[].source`: a pasta do mod, relativa à raiz do repositório.

> Se um repositório tiver um mod só, dá para pôr o `marketplace.json` ao lado do `plugin.json`, com `"source": "./"`.

## Passo 2: validar tudo de uma vez

```bash
claude plugin validate .
```

Rodado na raiz, o `validate` lê o `marketplace.json`, segue cada `source` e valida o manifesto e os hooks de cada mod:

```
Validating marketplace manifest: .../.claude-plugin/marketplace.json
Validating hooks: .../mods/status-sessao/hooks/hooks.json
Validating hooks: .../mods/arvore-arquivos/hooks/hooks.json
✔ Validation passed
```

Se um `plugin.json` não tiver `author`, o resultado é `Validation passed with warnings`, com o aviso `No author information provided`. O campo é opcional, mas os dois mods deste repositório o têm: `"author": { "name": "Nilton" }`.

O aviso `ICON_MISSING`, que aparece para cada mod, vem das verificações do diretório de plugins (capítulo 2, Passo 5) e não muda o resultado.

## Passo 3: testar a instalação antes de publicar

Um marketplace também pode ser uma pasta local. Assim você vê exatamente o que outra pessoa vai ver:

```bash
claude plugin marketplace add ./
claude plugin install status-sessao@mods-tutorial
```

Quando o marketplace é uma pasta e o `source` é um caminho relativo, o Claude Code lê o mod **direto da pasta**. Depois de editar um arquivo, `/reload-plugins` aplica a mudança, sem reinstalar.

Para desfazer o teste:

```bash
claude plugin uninstall status-sessao@mods-tutorial
claude plugin marketplace remove mods-tutorial
```

## Passo 4: o que não deve ir para o repositório

Quando um mod é carregado a partir da pasta dele (com `--plugin-dir`, capítulos 2 e 3), o Claude Code cria `mods/<nome>/.claude-plugin/types/` com os tipos da API para o editor. Esses tipos mudam a cada versão do Claude Code e não fazem parte do mod. Um mod instalado de um marketplace não ganha essa pasta.

Na raiz, um `.gitignore` simples basta, com uma linha para essa pasta:

```
.DS_Store
*.log
node_modules/

# Tipos que o Claude Code gera ao carregar um mod a partir desta pasta
mods/*/.claude-plugin/types/
```

Antes do primeiro commit, confira se nenhum arquivo tem chaves, tokens ou dados de outra pessoa. Depois que o repositório for público, qualquer pessoa lê tudo o que estiver nele, inclusive o histórico.

## Passo 5: criar o repositório no GitHub

Primeiro, escolha:

- **Público**: qualquer pessoa lê o código e instala os mods.
- **Privado**: só quem você convidar no GitHub. Essas pessoas também precisam ter o GitHub configurado no computador delas (uma chave SSH, ou `gh auth login` seguido de `gh auth setup-git`), porque a instalação não pede senha.

Com o [GitHub CLI](https://cli.github.com/) (`gh`) instalado e logado (`gh auth status`):

```bash
git init
git add .
git commit -m "Tutorial de mods: status-sessao e arvore-arquivos"
git branch -m main

gh repo create Niltonjuniorphd/mods-tutorial --public --source . --push
# ou --private no lugar de --public
```

Sem o `gh`: crie um repositório **vazio** em github.com (sem README nem licença) e rode:

```bash
git push -u https://github.com/Niltonjuniorphd/mods-tutorial.git main
```

## Passo 6: a linha de instalação

Coloque no README do repositório e mande para quem for usar.

No prompt de uma sessão do Claude Code no terminal:

```
/plugin install status-sessao --marketplace Niltonjuniorphd/mods-tutorial
/plugin install arvore-arquivos --marketplace Niltonjuniorphd/mods-tutorial
```

Ou num shell:

```bash
claude plugin install status-sessao --marketplace Niltonjuniorphd/mods-tutorial
```

No app desktop, onde `/plugin` não funciona: clique no **+** ao lado da caixa de mensagem, depois em **Plugins**, **Add marketplace** com `Niltonjuniorphd/mods-tutorial`, e então **Add plugin**.

O que a outra pessoa vê, em ordem:

1. `Add marketplace?` com a origem `github:Niltonjuniorphd/mods-tutorial`. Ela responde `y`.
2. Os detalhes do mod e a escolha do escopo. **user** (todas as sessões dela) vem primeiro, basta apertar Enter.
3. `Installed status-sessao. Plugin is now active.` O mod já funciona nessa sessão, sem reiniciar.

Mensagens de erro comuns:

| Mensagem | Causa |
|----------|-------|
| `Marketplace file not found at ...` | falta o `.claude-plugin/marketplace.json` na raiz |
| `Plugin "x" not found in marketplace "y"` | o nome no `marketplace.json` não bate com o pedido |

## Passo 7: publicar uma versão nova

1. Mude o código e aumente o `version` no `plugin.json` do mod (por exemplo, de `0.1.0` para `0.2.0`).
2. Valide, faça o commit e o push:
   ```bash
   claude plugin validate .
   git commit -am "status-sessao 0.2.0: ..."
   git push
   ```
3. Quem instalou recebe a versão nova com:
   ```bash
   claude plugin update status-sessao@mods-tutorial
   ```
   e depois `/reload-plugins` na sessão, ou reiniciando o Claude Code.

Quem instalou do GitHub roda a **cópia** feita na instalação. Só uma versão nova (ou um commit novo) seguida de `update` chega até essa pessoa.

Para marcar a versão no git, `claude plugin tag mods/status-sessao` cria uma tag `status-sessao--v0.2.0`. Antes de criar a tag, ele confere se o `plugin.json` e o `marketplace.json` estão de acordo.

---

Fim do tutorial. Recapitulando: um mod é uma pasta com `plugin.json` + `hooks/`, e um marketplace é um repositório com `marketplace.json` apontando para essas pastas.
