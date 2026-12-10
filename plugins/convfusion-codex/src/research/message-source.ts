
export const CONVFUSION_PRODUCER = 'convfusion'

export const CONVFUSION_MESSAGE_SOURCE = Object.freeze({
  kind: `plugin:${CONVFUSION_PRODUCER}`,
}) as { readonly kind: 'plugin:convfusion' }

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'plugin:convfusion': { readonly kind: 'plugin:convfusion' }
  }
}
