import type { AssistantResult, ChatMessage } from "./types.js";
import { parseEventInput } from "./eventComposer.js";

export function parseChatComposerInput(
  text: string,
  today: string,
  awaitingClarification: boolean,
) {
  const parsed = parseEventInput(text, today);
  const title = (parsed.details.title ?? "")
    .replace(/\b(?:at|from)\s+\d{1,2}(?::\d{0,2})?\b/gi, "")
    .trim();
  if (
    awaitingClarification &&
    parsed.candidate &&
    /^(?:new event|(?:(?:start(?:ing)?|and|then|morning|afternoon|evening)[\s,.]*)+)$/i.test(title)
  ) {
    return { ...parsed, candidate: false, event: null, events: undefined, groups: undefined, issue: null, tokens: [] };
  }
  return parsed;
}

export function assistantChatHistory(
  messages: readonly ChatMessage[],
  result: Pick<
    AssistantResult,
    "plan" | "event" | "todoRequest" | "todoChanges"
  > | null,
): ChatMessage[] {
  const recent =
    messages.length > 8 ? [messages[0], ...messages.slice(-7)] : messages;
  return recent.map((message, index) => {
    const draft =
      result?.plan ??
      result?.event ??
      (result?.todoRequest
        ? { request: result.todoRequest, changes: result.todoChanges }
        : null);
    if (index === recent.length - 1 && message.role === "assistant" && draft) {
      const proposal = JSON.stringify(draft).slice(0, 3000);
      return {
        role: message.role,
        text: `${message.text.slice(0, 950)}\nCurrent editable proposal (not saved): ${proposal}`,
      };
    }
    return { ...message, text: message.text.slice(0, 4000) };
  });
}
