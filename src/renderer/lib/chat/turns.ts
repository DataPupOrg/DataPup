import type { ChatEventMessage } from '../../../shared/chatEvents'

export interface ToolStep {
  callId: string
  name: string
  args: Record<string, unknown>
  status: 'running' | 'done' | 'failed'
}

export type TurnStatus = 'working' | 'done' | 'stopped' | 'failed'

/** One question and everything that came back for it. */
export interface ChatTurn {
  id: string
  question: string
  prompt: string
  steps: ToolStep[]
  text: string
  status: TurnStatus
  startedAt: number
  error?: string
}

export type TurnAction =
  | { type: 'ask'; id: string; question: string; prompt: string; startedAt: number }
  | { type: 'event'; event: ChatEventMessage }
  | { type: 'finish'; id: string; text: string }
  | { type: 'fail'; id: string; error: string }
  | { type: 'stop'; id: string }
  | { type: 'remove'; id: string }
  | { type: 'clear' }

/** Applies a change to a turn that is still working. A finished turn never changes. */
const updateWorking = (turns: ChatTurn[], id: string, change: (turn: ChatTurn) => ChatTurn) =>
  turns.map((turn) => (turn.id === id && turn.status === 'working' ? change(turn) : turn))

const settleSteps = (steps: ToolStep[], status: 'done' | 'failed') =>
  steps.map((step) => (step.status === 'running' ? { ...step, status } : step))

function applyEvent(turn: ChatTurn, event: ChatEventMessage): ChatTurn {
  switch (event.type) {
    case 'toolStart':
      // Text before a tool call is a remark on what comes next, not the answer.
      return {
        ...turn,
        text: '',
        steps: [
          ...turn.steps,
          { callId: event.callId, name: event.name, args: event.args, status: 'running' }
        ]
      }
    case 'toolEnd':
      return {
        ...turn,
        steps: turn.steps.map((step) =>
          step.callId === event.callId
            ? { ...step, status: event.success ? 'done' : 'failed' }
            : step
        )
      }
    case 'text':
      return { ...turn, text: turn.text + event.text }
  }
}

export function turnsReducer(turns: ChatTurn[], action: TurnAction): ChatTurn[] {
  switch (action.type) {
    case 'ask': {
      const { id, question, prompt, startedAt } = action
      return [...turns, { id, question, prompt, startedAt, steps: [], text: '', status: 'working' }]
    }
    case 'event':
      return updateWorking(turns, action.event.requestId, (turn) => applyEvent(turn, action.event))
    case 'finish':
      return updateWorking(turns, action.id, (turn) => ({
        ...turn,
        text: action.text || turn.text,
        steps: settleSteps(turn.steps, 'done'),
        status: 'done'
      }))
    case 'fail':
      return updateWorking(turns, action.id, (turn) => ({
        ...turn,
        text: '',
        steps: settleSteps(turn.steps, 'failed'),
        status: 'failed',
        error: action.error
      }))
    case 'stop':
      return updateWorking(turns, action.id, (turn) => ({
        ...turn,
        steps: turn.steps.filter((step) => step.status !== 'running'),
        status: 'stopped'
      }))
    case 'remove':
      return turns.filter((turn) => turn.id !== action.id)
    case 'clear':
      return []
  }
}
