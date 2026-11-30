import { useEffect, useId, useRef, useState } from "react";
import { ArrowUp, Sparkle } from "@phosphor-icons/react";
import appaCharacter from "../../../build/appa.svg";
import appaDefaultMotion from "../../assets/appa-default-motion.svg";
import type {
  ChatMessage,
  Plan,
  CalendarState,
  AssistantResult,
  CalendarReference,
  TaskEdit,
} from "../../types";
import { api } from "../../api";
import { useChatgptConnection, ChatgptSignIn } from "../settings/ChatgptAccount";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { useActionGuard } from "../workspace/ActionGuard";
import { IconButton } from "../ui/Primitives";
import { errorMessage } from "../../errors";
import { flushCalendar, storageScope } from "../../calendarStorage";
import { assistantChatHistory, parseChatComposerInput } from "../../planningChat";
import { InlineEventInput } from "./InlineEventInput";
import type { ComposerInputHandle } from "./InlineEventInput";
import { localDate, clockTime } from "../../calendar";
import { eventRepeatLabel } from "../../eventRepeat";

export function FloatingChat({
  onActivate,
  onReview,
  state,
  onReference,
  onCreateEvents,
  onApply,
}: {
  onActivate: (open: () => void) => void;
  onReview: (plan: Plan | null, intention: string) => void;
  state: CalendarState;
  onReference: (reference: CalendarReference) => void;
  onCreateEvents: (events: readonly TaskEdit[]) => void;
  onApply: (proposalId: string, kind: "calendar" | "todos") => Promise<void>;
}) {
  const t = useInterfaceText();
  const guard = useActionGuard();
  const [active, setActive] = useState(false);
  const [started, setStarted] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [result, setResult] = useState<AssistantResult | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [intention, setIntention] = useState("");
  const [pendingAction, setPendingAction] = useState<
    "send" | "preview" | "apply" | null
  >(null);
  const busy = pendingAction !== null;
  const sending = pendingAction === "send";
  const [error, setError] = useState("");
  const auth = useChatgptConnection(true);
  const root = useRef<HTMLElement>(null);
  const inputRef = useRef<ComposerInputHandle>(null);
  const log = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const conversationId = useId();
  const errorId = useId();
  const composerErrorId = useId();
  const composerHintId = useId();
  const [composerError, setComposerError] = useState("");
  const today = localDate(state.settings.timezone);
  const continuingChat =
    active && (result?.kind === "clarify" || result?.kind === "support");
  const inputEvent = parseChatComposerInput(input, today, continuingChat);
  const { event } = inputEvent;
  const events = inputEvent.events ?? (event ? [event] : []);
  useEffect(() => {
    if (!active) return;
    const outside = (event: PointerEvent) => {
      if (
        !guard.confirming() &&
        event.target instanceof Node &&
        !root.current?.contains(event.target)
      )
        setActive(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !guard.confirming() &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        setActive(false);
        inputRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [active, guard]);
  useEffect(() => {
    if (!active || !log.current) return;
    log.current.scrollTop = log.current.scrollHeight;
  }, [active, messages, busy, error]);
  async function send() {
    const text = input.trim();
    const model = auth.connection?.models[0]?.id;
    if (!text || lock.current || !model || !auth.connection?.connected) return;
    lock.current = true;
    setPendingAction("send");
    setError("");
    const conversation = [...messages, { role: "user" as const, text }];
    setMessages(conversation);
    setInput("");
    try {
      await flushCalendar(state);
      const response = await api("assistant", {
        scope: storageScope(),
        messages: assistantChatHistory(messages, result),
        message: text,
        model,
      });
      setResult(response.event ? null : response);
      if (response.event) {
        const event = response.event;
        setInput(
          `${event.title} on ${event.date} ${event.allDay ? "all day" : `at ${clockTime(event.start)} for ${event.minutes} min`}${event.repeat && event.repeat !== "none" ? ` ${eventRepeatLabel(event.repeat).toLowerCase()}` : ""}`,
        );
        setActive(false);
        inputRef.current?.focus();
      }
      setSelection(
        response.kind === "todo_selection" && response.todos?.length === 1
          ? [response.todos[0].id]
          : [],
      );
      setIntention(text);
      setMessages([
        ...conversation,
        { role: "assistant", text: response.message },
      ]);
    } catch (caught) {
      setMessages(conversation.slice(0, -1));
      setInput(text);
      setError(errorMessage(caught));
    } finally {
      lock.current = false;
      setPendingAction(null);
    }
  }
  async function preview() {
    if (!result?.selectionId || lock.current || !selection.length) return;
    lock.current = true;
    setPendingAction("preview");
    setError("");
    try {
      await flushCalendar(state);
      const response = await api(
        result.kind === "todo_selection" ? "todos/preview" : "calendar/preview",
        {
          scope: storageScope(),
          selectionId: result.selectionId,
          ids: selection,
        },
      );
      setResult(response);
      setMessages((previous) => [
        ...previous,
        { role: "assistant", text: response.message },
      ]);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setPendingAction(null);
    }
  }
  async function apply() {
    if (!result?.proposalId || lock.current) return;
    lock.current = true;
    setPendingAction("apply");
    setError("");
    try {
      const todo = result.kind === "todo_proposal";
      await onApply(result.proposalId, todo ? "todos" : "calendar");
      setResult(null);
      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          text: todo
            ? "Your approved to do changes were applied together. Use Undo to restore them.\n" +
              (result.todoChanges ?? [])
                .map((change) =>
                  change.event
                    ? `${change.before?.title}: scheduled ${change.event.date} at ${change.event.allDay ? "All day" : time(change.event.start)}`
                    : !change.after
                      ? `${change.before?.title}: removed`
                      : `${change.after.title}: ${change.after.done ? "completed" : "pending"}`,
                )
                .join("\n")
            : "Your approved changes were applied together. Use Undo to restore the previous schedule.",
        },
      ]);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setPendingAction(null);
    }
  }
  function submit() {
    if (lock.current || busy) return;
    if (inputEvent.candidate) {
      setActive(false);
      if (!events.length) {
        setComposerError(
          inputEvent.issue ?? t("Add a date and time for this event."),
        );
        return;
      }
      onActivate(() => {
        if (lock.current) return;
        lock.current = true;
        try {
          onCreateEvents(events);
          setInput("");
          setComposerError("");
          inputRef.current?.focus();
        } catch (caught) {
          setComposerError(errorMessage(caught));
        } finally {
          lock.current = false;
        }
      });
      return;
    }
    if (auth.connection?.connected && !input.trim()) return;
    if (active) void send();
    else
      onActivate(() => {
        setStarted(true);
        setActive(true);
        void send();
      });
  }
  const time = (start: number) =>
    `${Math.floor(start / 60)
      .toString()
      .padStart(2, "0")}:${(start % 60).toString().padStart(2, "0")}`;
  const durationLabel = (minutes: number) => {
    if (minutes <= 60) return t("{minutes} min", { minutes });
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder
      ? t("{hours} hr {minutes} min", { hours, minutes: remainder })
      : t("{hours} hr", { hours });
  };
  const needsSignIn = !auth.connection?.connected;
  return (
    <section
      ref={root}
      className={`floating-chat${active ? " active" : ""}${needsSignIn && !messages.length ? " sign-in-only" : ""}`}
      aria-label={t("appa chat")}
    >
      {started && (
        <div
          hidden={!active}
          className="floating-chat-body"
          id={conversationId}
        >
          <header className="floating-chat-header">
            <Sparkle size={15} weight="fill" aria-hidden="true" />
            <h2>{t("appa")}</h2>
          </header>
          <div
            ref={log}
            className="floating-chat-conversation"
            role="log"
            aria-label={t("Conversation")}
            aria-relevant="additions text"
          >
            {needsSignIn && (
              <div className="floating-chat-sign-in">
                <ChatgptSignIn auth={auth} variant="primary" />
              </div>
            )}
            {!messages.length && auth.connection?.connected && (
              <p className="small muted">
                {t(
                  "Plan a goal, manage your To do list, or ask about your calendar. To add an event directly, type its name, date and time in the composer and press Enter.",
                )}
              </p>
            )}
            {messages.map((message, index) => (
              <div
                key={index}
                className={`floating-chat-message ${message.role}`}
              >
                {message.role === "assistant" && (
                  <span className="floating-chat-avatar" aria-hidden="true">
                    <Sparkle size={17} weight="fill" />
                  </span>
                )}
                <div>{message.text}</div>
              </div>
            ))}
            {busy && (
              <p className="small muted" role="status">
                {t("Working on your request…")}
              </p>
            )}
            {result?.plan && !result.plan.clarification && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setActive(false);
                  onReview(result.plan!, intention);
                }}
              >
                {t("Review plan")}
              </button>
            )}
            {result?.kind === "selection" && (
              <fieldset className="chat-calendar-selection">
                <legend>{t("Entries to move")}</legend>
                {result.references.map((ref) => (
                  <label key={ref.id}>
                    <input
                      type="checkbox"
                      checked={selection.includes(ref.id)}
                      disabled={busy}
                      onChange={(event) =>
                        setSelection((ids) =>
                          event.target.checked
                            ? [...ids, ref.id]
                            : ids.filter((id) => id !== ref.id),
                        )
                      }
                    />
                    <span>
                      {ref.title}
                      <small>
                        {ref.date} ·{" "}
                        {ref.allDay ? t("All day") : time(ref.start)}
                        {ref.goalName ? ` · ${ref.goalName}` : ""}
                        {ref.recurring ? " · " + t("This occurrence only") : ""}
                      </small>
                    </span>
                  </label>
                ))}
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || !selection.length}
                  onClick={() => void preview()}
                >
                  {t("Preview new times")}
                </button>
              </fieldset>
            )}
            {result?.kind === "todo_answer" && !!result.todos?.length && (
              <ul className="chat-todo-results">
                {result.todos.map((todo) => (
                  <li key={todo.id}>
                    <strong>{todo.title}</strong>
                    <small>{todo.done ? t("Completed") : t("Pending")}</small>
                  </li>
                ))}
              </ul>
            )}
            {result?.kind === "todo_selection" && (
              <fieldset className="chat-calendar-selection">
                <legend>{t("To dos to change")}</legend>
                {result.todos?.map((todo) => (
                  <label key={todo.id}>
                    <input
                      type="checkbox"
                      checked={selection.includes(todo.id)}
                      disabled={busy}
                      onChange={(event) =>
                        setSelection((ids) =>
                          event.target.checked
                            ? [...ids, todo.id]
                            : ids.filter((id) => id !== todo.id),
                        )
                      }
                    />
                    <span>
                      {todo.title}
                      <small>{todo.done ? t("Completed") : t("Pending")}</small>
                    </span>
                  </label>
                ))}
                <button
                  type="button"
                  className="secondary"
                  disabled={
                    busy ||
                    !selection.length ||
                    (["rename", "schedule"].includes(
                      result.todoRequest?.action ?? "",
                    ) &&
                      selection.length !== 1)
                  }
                  onClick={() => void preview()}
                >
                  {t("Review to do changes")}
                </button>
                {["rename", "schedule"].includes(
                  result.todoRequest?.action ?? "",
                ) && (
                  <p className="small muted">
                    {t("Choose one item for this change.")}
                  </p>
                )}
              </fieldset>
            )}
            {result?.kind === "todo_proposal" && (
              <div className="chat-move-proposal">
                <ul>
                  {result.todoChanges?.map((change) => (
                    <li key={change.id}>
                      <strong>
                        {change.after?.title ?? change.before?.title}
                      </strong>
                      <span>
                        {change.event
                          ? `${t("Schedule")}: ${change.event.date} · ${change.event.allDay ? t("All day") : `${time(change.event.start)}–${time(change.event.start + change.event.minutes)}`}`
                          : !change.before
                            ? t("Add to To do list")
                            : !change.after
                              ? t("Remove from To do list")
                              : change.before.title !== change.after.title
                                ? `${change.before.title} → ${change.after.title}`
                                : change.after.done
                                  ? t("Mark as complete")
                                  : t("Mark as incomplete")}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void apply()}
                >
                  {t("Apply to do changes")}
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => setResult(null)}
                >
                  {t("Cancel changes")}
                </button>
              </div>
            )}
            {result?.kind === "answer" && result.references.length > 0 && (
              <div className="chat-event-references">
                {result.references.map((ref) => (
                  <button
                    type="button"
                    className="text-button"
                    key={ref.id}
                    onClick={() => {
                      setActive(false);
                      onReference(ref);
                    }}
                  >
                    {ref.title} · {ref.date} ·{" "}
                    {ref.allDay ? t("All day") : time(ref.start)}
                  </button>
                ))}
              </div>
            )}
            {result?.kind === "proposal" && (
              <div className="chat-move-proposal">
                <ul>
                  {result.moves?.map((move) => (
                    <li key={move.id}>
                      <strong>{move.title}</strong>
                      <span>
                        {move.fromDate} ·{" "}
                        {move.allDay ? t("All day") : time(move.fromStart)}
                      </span>
                      <span>
                        → {move.toDate} ·{" "}
                        {move.allDay ? t("All day") : time(move.toStart)}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void apply()}
                >
                  {t("Apply changes")}
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => setResult(null)}
                >
                  {t("Cancel changes")}
                </button>
              </div>
            )}
            {(error || auth.error) && (
              <p className="inline-error" role="alert" id={errorId}>
                {t(error || auth.error)}
              </p>
            )}
            {auth.error && (
              <button
                type="button"
                className="text-button"
                onClick={auth.check}
                disabled={!!auth.busy}
              >
                {t("Check connection")}
              </button>
            )}
            <button
              type="button"
              className="text-button floating-chat-manual"
              disabled={busy}
              onClick={() => {
                setActive(false);
                onReview(null, input);
              }}
            >
              {t("Write a plan myself")}
            </button>
          </div>
        </div>
      )}
      <form
        className="planning-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <picture className="composer-brand">
          <source
            media="(prefers-reduced-motion: no-preference)"
            srcSet={appaDefaultMotion}
          />
          <img
            src={appaCharacter}
            width={24}
            height={24}
            alt=""
            draggable={false}
          />
        </picture>
        <InlineEventInput
          ref={inputRef}
          value={input}
          parsed={inputEvent}
          language={state.settings.language}
          disabled={busy}
          controls={started ? conversationId : undefined}
          describedBy={
            composerError
              ? composerErrorId
              : inputEvent.candidate
                ? composerHintId
                : active && (error || auth.error)
                  ? errorId
                  : undefined
          }
          onChange={(text) => {
            setInput(text);
            setComposerError("");
            if (
              !continuingChat &&
              parseChatComposerInput(text, today, false).candidate
            )
              setActive(false);
          }}
          onSubmit={submit}
        />
        <span className="sr-only" role="status">
          {sending ? t("Waiting for appa’s reply…") : ""}
        </span>
        <IconButton
          showTooltip={true}
          type="submit"
          aria-busy={sending || undefined}
          aria-expanded={inputEvent.candidate ? undefined : active}
          aria-controls={
            started && !inputEvent.candidate ? conversationId : undefined
          }
          aria-label={
            sending
              ? t("Waiting for appa’s reply…")
              : t(
                  inputEvent.candidate
                    ? events.length > 1
                      ? "Add {count} events"
                      : "Add event"
                    : auth.connection?.connected
                      ? "Send message"
                      : "Sign in to ChatGPT first",
                  { count: events.length },
                )
          }
          disabled={
            busy ||
            (!inputEvent.candidate &&
              !!auth.connection?.connected &&
              (!input.trim() || !auth.connection.models.length))
          }
        >
          {sending ? (
            <svg
              className="composer-send-loader"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <circle cx="2.5" cy="9" r="1" opacity=".4" />
              <circle cx="4.5" cy="4.5" r="1.15" opacity=".55" />
              <circle cx="8.5" cy="2.5" r="1.3" opacity=".7" />
              <circle cx="12.7" cy="4" r="1.45" opacity=".85" />
              <circle cx="14" cy="8.2" r="1.55" />
            </svg>
          ) : (
            <ArrowUp size={19} weight="bold" />
          )}
        </IconButton>
      </form>
      {composerError ? (
        <p
          className="composer-feedback error"
          role="alert"
          id={composerErrorId}
        >
          {t(composerError)}
        </p>
      ) : (
        inputEvent.candidate && (
          <p className="composer-feedback" id={composerHintId}>
            {events.length > 1
              ? t("Enter to add {count} events", { count: events.length })
              : event
                ? `${t("Enter to add event")} · ${event.allDay ? t("All day") : durationLabel(event.minutes)}`
                : t(inputEvent.issue ?? "Add a date and time for this event.")}
          </p>
        )
      )}
    </section>
  );
}
