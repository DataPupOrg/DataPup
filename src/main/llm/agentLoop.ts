import type { BaseChatModel } from '@langchain/core/language_models/chat_models'
import {
  HumanMessage,
  ToolMessage,
  type AIMessageChunk,
  type BaseMessage
} from '@langchain/core/messages'
import type { ToolCall } from '@langchain/core/messages/tool'
import type { ChatEvent } from '../../shared/chatEvents'
import { logger } from '../utils/logger'
import { toCompactJson } from './compactJson'
import { streamWithLimit } from './replyLimit'
import type { ChatTool } from './tools/chatTools'

const MAX_MODEL_CALLS = 12
const MAX_TOOL_RESULT_LENGTH = 8_000

interface AgentOptions {
  model: BaseChatModel
  tools: ChatTool[]
  messages: BaseMessage[]
  /** Looks at a finished answer and returns what the model should fix in it. */
  review: (answer: string) => Promise<string | undefined>
  emit: (event: ChatEvent) => void
  signal: AbortSignal
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Lets the model call tools until it answers. An answer that does not pass the review
 * goes back to the model once.
 */
export async function runAgent(options: AgentOptions): Promise<string> {
  const { messages, review, emit, signal } = options
  const conversation = [...messages]
  const answer = await answerWithTools(options, conversation)

  const problem = await review(answer)
  if (!problem || signal.aborted) return answer

  const callId = crypto.randomUUID()
  emit({ type: 'toolStart', callId, name: 'fixQuery', args: {} })
  conversation.push(new HumanMessage(problem))
  try {
    const fixed = await answerWithTools(options, conversation)
    const success = Boolean(fixed) && !(await review(fixed))
    emit({ type: 'toolEnd', callId, success })
    return fixed || answer
  } catch (error) {
    // The first answer is still worth more than an error message
    logger.warn('Could not fix a query:', errorText(error))
    emit({ type: 'toolEnd', callId, success: false })
    return answer
  }
}

/** Adds every reply and tool result to `conversation` and returns the final text. */
async function answerWithTools(options: AgentOptions, conversation: BaseMessage[]) {
  const { model, tools, emit, signal } = options
  if (!model.bindTools) throw new Error('This model cannot look up tables')
  const llm = model.bindTools(tools)

  for (let call = 1; call <= MAX_MODEL_CALLS; call++) {
    let reply: AIMessageChunk | undefined
    const chunks = streamWithLimit(
      (requestSignal) => llm.stream(conversation, { signal: requestSignal }),
      signal
    )
    for await (const chunk of chunks) {
      reply = reply ? reply.concat(chunk) : chunk
      if (chunk.text) emit({ type: 'text', text: chunk.text })
    }
    if (!reply) return ''
    logger.debug('Model call finished:', reply.usage_metadata)

    const toolCalls = reply.tool_calls ?? []
    if (toolCalls.length === 0 && !reply.invalid_tool_calls?.length) {
      conversation.push(reply)
      return reply.text
    }
    if (toolCalls.length === 0) {
      conversation.push(new HumanMessage('That tool call was not valid JSON. Try again.'))
      continue
    }

    conversation.push(reply)
    const isLastLookup = call === MAX_MODEL_CALLS - 1
    const results = await Promise.all(toolCalls.map((toolCall) => runTool(toolCall, tools, emit)))
    conversation.push(
      ...results.map(({ id, content, success }) => {
        const note = isLastLookup ? '\nNo lookups left. Answer with what you know.' : ''
        const status = success ? 'success' : 'error'
        return new ToolMessage({ tool_call_id: id, content: content + note, status })
      })
    )
  }
  throw new Error('I looked up a lot and found no answer. Try naming the table you mean.')
}

async function runTool(
  { id = crypto.randomUUID(), name, args }: ToolCall,
  tools: ChatTool[],
  emit: (event: ChatEvent) => void
) {
  const callId = crypto.randomUUID()
  emit({ type: 'toolStart', callId, name, args })

  let result: { success: boolean }
  try {
    const tool = tools.find((candidate) => candidate.name === name)
    if (!tool) throw new Error(`There is no tool named ${name}`)
    result = await tool.run(tool.schema.parse(args))
  } catch (error) {
    result = { success: false, error: errorText(error) } as { success: boolean }
  }

  emit({ type: 'toolEnd', callId, success: result.success })
  return { id, success: result.success, content: toCompactJson(result, MAX_TOOL_RESULT_LENGTH) }
}
