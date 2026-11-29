// Contrato dos valores que o mod guarda em $.state.

declare module 'claude-code' {
  interface PluginState {
    'status-sessao': {
      texto: string // "sessão 23% | contexto 41.2k/200k (21%)", ou '' antes dos números
    }
  }
}

