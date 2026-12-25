export type ChatEvent =
  | { type: 'toolStart'; callId: string; name: string; args: Record<string, unknown> }
  | { type: 'toolEnd'; callId: string; success: boolean }
  | { type: 'text'; text: string }

export type ChatEventMessage = ChatEvent & { requestId: string }
