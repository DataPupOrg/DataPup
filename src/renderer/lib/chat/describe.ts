import type { ChatTurn, ToolStep } from './turns'

const wording: Record<string, { running: string; done: string; subject?: string }> = {
  listDatabases: { running: 'Looking up the databases', done: 'Looked up the databases' },
  listTables: { running: 'Looking up the tables', done: 'Looked up the tables' },
  getTableSchema: {
    running: 'Reading the columns of',
    done: 'Read the columns of',
    subject: 'table'
  },
  getSampleRows: {
    running: 'Reading sample rows from',
    done: 'Read sample rows from',
    subject: 'table'
  },
  searchTables: {
    running: 'Searching tables for',
    done: 'Searched tables for',
    subject: 'pattern'
  },
  searchColumns: {
    running: 'Searching columns for',
    done: 'Searched columns for',
    subject: 'pattern'
  },
  analyzeQueryPerformance: {
    running: 'Checking how the query runs',
    done: 'Checked how the query runs'
  },
  fixQuery: { running: 'Fixing the query', done: 'Tested and fixed the query' }
}

export function describeStep(step: ToolStep): string {
  const words = wording[step.name]
  if (!words) return step.name
  const subject = words.subject ? ` ${step.args[words.subject] ?? ''}`.trimEnd() : ''
  return (step.status === 'running' ? words.running : words.done) + subject
}

/** What a working turn is busy with right now. */
export function describeActivity(turn: ChatTurn): string {
  const running = turn.steps.filter((step) => step.status === 'running')
  if (running.length > 0) return describeStep(running[running.length - 1])
  return turn.text ? 'Writing' : 'Thinking'
}

export interface ChatError {
  title: string
  detail: string
  needsKey: boolean
}

export function describeError(message: string, provider: string): ChatError {
  if (/\b401\b|\b403\b|api[ _-]?key|unauthorized|authentication/i.test(message)) {
    return {
      title: `${provider} didn't accept the API key`,
      detail: 'Check that the whole key was copied and that it is still active.',
      needsKey: true
    }
  }
  // Google names the limit in a quota id, such as GenerateRequestsPerDayPerProjectPerModel
  if (/\b429\b|quota|rate limit/i.test(message) && /per[ _-]?day|\bdaily\b/i.test(message)) {
    return {
      title: `The daily limit for this ${provider} model is used up`,
      detail: 'Choose another model under the message box, or try again tomorrow.',
      needsKey: false
    }
  }
  // Gemini and OpenAI say how long to wait, such as "Please retry in 36.2s"
  const seconds = /(?:retry|try again) in (\d+(?:\.\d+)?)s/i.exec(message)?.[1]
  if (/\b429\b|rate limit|quota|billing|credit/i.test(message)) {
    return {
      title: `${provider} is limiting requests`,
      detail: `${seconds ? `Try again in ${Math.ceil(Number(seconds))} seconds` : 'Wait a moment and try again'}. If it keeps happening, check your plan and credit.`,
      needsKey: false
    }
  }
  if (/\b404\b.*model|model.*no longer available/is.test(message)) {
    return {
      title: `${provider} no longer offers this model`,
      detail: 'Choose another model under the message box and try again.',
      needsKey: false
    }
  }
  if (/\b503\b|\b529\b|overloaded/i.test(message)) {
    return {
      title: `${provider} is busy right now`,
      detail: 'Try again in a moment, or choose another model under the message box.',
      needsKey: false
    }
  }
  if (/sent nothing for/i.test(message)) {
    return {
      title: `${provider} took too long to answer`,
      detail: 'Try again, or choose another model under the message box.',
      needsKey: false
    }
  }
  if (/connection error|fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|timed? ?out/i.test(message)) {
    return {
      title: `I couldn't reach ${provider}`,
      detail: 'Check your internet connection and try again.',
      needsKey: false
    }
  }
  return { title: 'Something went wrong', detail: message, needsKey: false }
}
