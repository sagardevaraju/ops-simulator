/**
 * The group chat, item 35. Messages arrive through the combined poll and are shown as plain text
 * nodes through h(), never as markup. The panel says who can read it. The server holds the limits:
 * 500 characters and one message a second, and the box stops a longer message before it is sent.
 */
import { ERROR_MESSAGES, MAX_CHAT_LENGTH, type ChatMessage, type Result } from "../transport/transport";
import { h } from "./dom";

export type ChatPanel = {
  root: HTMLElement;
  /** Adds new messages, skipping any already shown. */
  add(messages: readonly ChatMessage[]): void;
  /** Turns sending off, with the reason shown in its place, or back on with null. */
  setClosed(reason: string | null): void;
};

export type ChatOptions = {
  heading: string;
  /** Who can read it, said plainly above the messages. */
  notice: string;
  send(text: string): Promise<Result<{ messageId: number }>>;
  /** The message's author in words: a nickname, "You", or the instructor's name. */
  author(message: ChatMessage): string;
  /** Called after a message is sent, so the caller can poll at once. */
  sent?(): void;
};

let nextId = 0;

export function chatPanel(options: ChatOptions): ChatPanel {
  const id = `chat-${String(nextId++)}`;
  const shown = new Set<number>();
  const list = h("ol", { class: "chat-list", "aria-live": "polite", "aria-relevant": "additions" });
  const empty = h("p", { class: "chat-empty muted small" }, "No messages yet.");
  const input = h("input", { type: "text", id: `${id}-text`, maxlength: MAX_CHAT_LENGTH, autocomplete: "off", "aria-describedby": `${id}-notice` });
  const sendButton = h("button", { class: "btn", type: "submit" }, "Send");
  const error = h("p", { class: "error-text small", role: "alert" });
  const closed = h("p", { class: "muted small", hidden: true });
  let busy = false;

  const form = h("form", { class: "chat-form", novalidate: true }, h("label", { class: "visually-hidden", for: `${id}-text` }, "Message"), input, sendButton);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });
  input.addEventListener("input", () => (error.textContent = ""));

  async function submit(): Promise<void> {
    const text = input.value.trim();
    if (busy || text === "") return;
    if (text.length > MAX_CHAT_LENGTH) {
      error.textContent = `Keep it to ${MAX_CHAT_LENGTH} characters.`;
      return;
    }
    busy = true;
    sendButton.disabled = true;
    const result = await options.send(text);
    busy = false;
    sendButton.disabled = false;
    if (result.ok) {
      input.value = "";
      options.sent?.();
      input.focus();
      return;
    }
    error.textContent = result.code === "rate_limited" ? "Give it a second before your next message." : ERROR_MESSAGES[result.code];
  }

  const root = h(
    "section",
    { class: "plate stack-tight chat", "aria-labelledby": `${id}-h` },
    h("h2", { id: `${id}-h` }, options.heading),
    h("p", { class: "chat-notice small", id: `${id}-notice` }, options.notice),
    empty,
    list,
    form,
    closed,
    error,
  );

  return {
    root,
    add(messages) {
      for (const m of messages) {
        if (shown.has(m.id)) continue;
        shown.add(m.id);
        // The instructor's own messages read on their screen as a student's own do on theirs.
        list.append(h("li", { class: m.seat === null && !m.mine ? "chat-msg is-instructor" : "chat-msg" }, h("span", { class: "chat-who" }, options.author(m)), h("span", { class: "chat-text" }, m.text)));
      }
      empty.hidden = shown.size > 0;
      list.scrollTop = list.scrollHeight;
    },
    setClosed(reason) {
      form.hidden = reason !== null;
      closed.hidden = reason === null;
      closed.textContent = reason ?? "";
    },
  };
}
