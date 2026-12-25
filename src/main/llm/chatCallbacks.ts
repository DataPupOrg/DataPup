import type { ChatEvent } from '../../shared/chatEvents'

const parseObject = (text: string): Record<string, unknown> => {
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

/**
 * LangChain callbacks that report tool calls and answer text as they happen.
 * Tools return their result as JSON, so a failed lookup does not throw and has
 * to be read from the output.
 */
export function createChatCallbacks(emit: (event: ChatEvent) => void) {
  return {
    handleToolStart(
      _tool: unknown,
      input: string,
      runId: string,
      _parentRunId?: string,
      _tags?: string[],
      _metadata?: Record<string, unknown>,
      runName?: string
    ) {
      emit({ type: 'toolStart', callId: runId, name: runName ?? 'tool', args: parseObject(input) })
    },
    handleToolEnd(output: unknown, runId: string) {
      const content =
        output && typeof output === 'object' && 'content' in output ? output.content : output
      const result = typeof content === 'string' ? parseObject(content) : {}
      emit({ type: 'toolEnd', callId: runId, success: result.success !== false })
    },
    handleToolError(_error: unknown, runId: string) {
      emit({ type: 'toolEnd', callId: runId, success: false })
    },
    handleLLMNewToken(token: string) {
      if (token) emit({ type: 'text', text: token })
    }
  }
}
