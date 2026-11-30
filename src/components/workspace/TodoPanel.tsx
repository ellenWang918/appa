import { useId, useState } from "react";
import { CalendarPlus, Plus } from "@phosphor-icons/react";
import type { CalendarState, GoalColor, GoalTaskTime, SchedulableTodo, Todo } from "../../types";
import { dateLabel, goalTaskSuggestion, timeLabel } from "../../calendar";
import { useInterfaceText } from "./InterfaceLanguage";
import { errorMessage } from "../../errors";
import { IconButton } from "../ui/Primitives";
import { TaskCompletionCheckbox } from "../ui/TaskCompletionCheckbox";

export function TodoPanel({
  open,
  todos,
  color,
  state,
  today,
  minute,
  onAdd,
  onToggle,
  onDrag,
  onSchedule,
  onChooseGoalTime,
  onConfirmGoalTime,
}: {
  open: boolean;
  todos: Todo[];
  color: GoalColor | undefined;
  state: CalendarState;
  today: string;
  minute: number;
  onAdd: (title: string) => void;
  onToggle: (id: string) => void;
  onDrag: (todo: SchedulableTodo | null) => void;
  onSchedule: (todo: Todo, trigger: HTMLElement) => void;
  onChooseGoalTime: (id: string) => void;
  onConfirmGoalTime: (id: string, time: GoalTaskTime) => void;
}) {
  const t = useInterfaceText();
  const heading = useId();
  const input = useId();
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const pending = todos.filter((todo) => !todo.done);
  const completed = todos.filter((todo) => todo.done);
  const goalGroups = state.goals.filter((goal) => goal.status === "active").map((goal) => ({
    goal,
    steps: (state.unscheduledGoalTasks ?? []).filter((task) => task.goalId === goal.id),
  })).filter(({ steps }) => steps.length);
  const goalCount = goalGroups.reduce((total, { steps }) => total + steps.length, 0);
  function cards(items: Todo[]) {
    return (
      <ul className="todo-cards">
        {items.map((todo) => (
          <li
            key={todo.id}
            className={`todo-card${todo.done ? " done" : ""}`}
            data-goal-color={color}
            data-entry-type="task"
            draggable={!todo.done}
            onDragStart={(event) => {
              if (todo.done) {
                event.preventDefault();
                return;
              }
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", todo.title);
              onDrag(todo);
            }}
            onDragEnd={() => onDrag(null)}
          >
            <TaskCompletionCheckbox
              title={todo.title}
              checked={todo.done}
              onToggle={() => onToggle(todo.id)}
            />
            <span className="todo-title">{todo.title}</span>
            {!todo.done && (
              <IconButton
                className="todo-schedule icon-button"
                aria-label={t("Schedule {title}", { title: todo.title })}
                onClick={(event) => onSchedule(todo, event.currentTarget)}
              >
                <CalendarPlus size={16} />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <aside
      id="todo-list-panel"
      className="todo-panel"
      aria-labelledby={heading}
      hidden={!open}
    >
      <header>
        <h2 id={heading}>{t("To do list")}</h2>
        <span>{pending.length + goalCount}</span>
      </header>
      <p className="todo-hint">
        {t("No date needed. Drag a card onto the calendar when you’re ready.")}
      </p>
      <form
        className="todo-add"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onAdd(title);
            setTitle("");
            setError("");
          } catch (caught) {
            setError(errorMessage(caught));
          }
        }}
      >
        <label className="sr-only" htmlFor={input}>
          {t("Add a to do")}
        </label>
        <input
          id={input}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setError("");
          }}
          maxLength={180}
          placeholder={t("Add a to do…")}
          required
        />
        <IconButton
          type="submit"
          className="icon-button"
          aria-label={t("Add a to do")}
        >
          <Plus size={17} />
        </IconButton>
      </form>
      {error && (
        <p className="inline-error" role="alert">
          {t(error)}
        </p>
      )}
      <div className="todo-list-scroll">
        {cards(pending)}
        {goalGroups.map(({ goal, steps }) => (
          <section key={goal.id} className="todo-goal-group">
            <h3>{goal.name}</h3>
            <ul className="todo-cards">
              {steps.map((task) => {
                const suggestion = goalTaskSuggestion(
                  state,
                  task,
                  today,
                  minute,
                );
                const prerequisites = task.dependsOn
                  .map(
                    (id) =>
                      (
                        state.tasks.find((step) => step.id === id) ??
                        state.unscheduledGoalTasks?.find(
                          (step) => step.id === id,
                        )
                      )?.title,
                  )
                  .filter(Boolean);
                return (
                  <li
                    key={task.id}
                    className="todo-card goal-step-card"
                    data-goal-color={goal.color}
                    data-entry-type="task"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", task.title);
                      onDrag(task);
                    }}
                    onDragEnd={() => onDrag(null)}
                  >
                    <div className="goal-step-content">
                      <span className="todo-title">{task.title}</span>
                      <small>
                        {task.minutes} {t("min")}
                      </small>
                      {prerequisites.length > 0 && (
                        <small>
                          {t("After {steps}", {
                            steps: prerequisites.join(", "),
                          })}
                        </small>
                      )}
                      {suggestion && (
                        <small>
                          {t("Suggested time · {date} at {time}", {
                            date: dateLabel(suggestion.date, {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                            }),
                            time: timeLabel(suggestion.start),
                          })}
                        </small>
                      )}
                    </div>
                    <div className="goal-step-actions">
                      {suggestion && (
                        <button
                          type="button"
                          className="text-button"
                          aria-label={t("Confirm time for {title}", {
                            title: task.title,
                          })}
                          onClick={() => onConfirmGoalTime(task.id, suggestion)}
                        >
                          {t("Confirm time")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-button"
                        aria-label={t("Schedule {title}", {
                          title: task.title,
                        })}
                        onClick={() => onChooseGoalTime(task.id)}
                      >
                        {suggestion
                          ? t("Choose another time")
                          : t("Choose a time")}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {!pending.length && goalCount === 0 && (
          <p className="todo-empty">{t("A little room for what’s next.")}</p>
        )}
        {!!completed.length && (
          <details className="todo-completed">
            <summary>
              {t("Completed")} ({completed.length})
            </summary>
            {cards(completed)}
          </details>
        )}
      </div>
    </aside>
  );
}
