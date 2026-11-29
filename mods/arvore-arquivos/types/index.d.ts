// Contrato dos valores que o mod guarda em $.state.
export type Linha = { prefixo: string; nome: string; ehPasta: boolean }

declare module 'claude-code' {
  interface PluginState {
    'arvore-arquivos': {
      estaAberto: boolean
      raiz: string
      linhas: Linha[]
    }
  }
}
