# Tutorial: mods para o Claude Code no terminal

Um passo a passo de como **criar mods** que mudam a interface do Claude Code no terminal e, depois, como **distribuí-los pelo GitHub**.

Cada capítulo constrói um mod pequeno e explica cada arquivo e cada pasta que ele usa.

## Capítulos

| # | Capítulo | Mod | Estado |
|---|----------|-----|--------|
| 1 | [Anatomia de um mod](docs/01-anatomia-de-um-mod.md) | — | pronto |
| 2 | [Indicadores de status abaixo do prompt](docs/02-indicadores-de-status.md) | [`mods/status-sessao`](mods/status-sessao) | pronto |
| 3 | [Painel lateral com a árvore de arquivos](docs/03-painel-arvore-de-arquivos.md) | [`mods/arvore-arquivos`](mods/arvore-arquivos) | pronto |
| 4 | [Distribuir um mod pelo GitHub](docs/04-distribuir-no-github.md) | todos (via [`marketplace.json`](.claude-plugin/marketplace.json)) | pronto |

## Estrutura do repositório

```
mods-tutorial/
├── .claude-plugin/
│   └── marketplace.json  ← lista os mods para instalação pelo GitHub
├── README.md          ← você está aqui
├── docs/              ← o texto do tutorial, um arquivo por capítulo
└── mods/              ← o código de cada mod, uma pasta por mod
    ├── status-sessao/
    └── arvore-arquivos/
```

## Como experimentar um mod

Rode a partir da raiz do repositório:

```bash
claude --plugin-dir mods/status-sessao
```

Para carregar mais de um mod, repita o `--plugin-dir`. O mod fica carregado só nessa sessão. Quando você salva um arquivo do mod, a sessão recarrega o mod sozinha.

## Instalar os mods

Digite no prompt de uma sessão do Claude Code no terminal:

```
/plugin install status-sessao --marketplace Niltonjuniorphd/mods-tutorial
/plugin install arvore-arquivos --marketplace Niltonjuniorphd/mods-tutorial
```

Responda `y` para adicionar o marketplace e aperte Enter para o escopo **user**. Num shell, use `claude plugin install <mod> --marketplace Niltonjuniorphd/mods-tutorial`.

## Licença

[MIT](LICENSE).
