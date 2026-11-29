// Contrato dos valores que o mod guarda em $.state.

// O que o git diz de um item: modificado, novo (ainda fora do git)
// ou, numa pasta, que há mudança em algum arquivo dentro dela.
export type Git = 'modificado' | 'novo' | 'mudou-dentro'

export type Linha = {
  prefixo: string      // os traços da árvore: "│   ├── "
  nome: string         // só o nome: "register.tsx"
  caminho: string      // relativo à raiz: "hooks/register.tsx"
  ehPasta: boolean
  estaAberta: boolean  // só conta nas pastas
  git?: Git
}

declare module 'claude-code' {
  interface PluginState {
    'arvore-arquivos': {
      estaAberto: boolean
      raiz: string
      abertas: string[]       // caminhos das pastas expandidas
      linhas: Shaped<Linha[]> // Shaped: a forma de Linha mudou desde a 0.2.0
    }
  }
}
