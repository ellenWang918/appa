import { DestructiveAction } from "../ui/DestructiveAction";
import { goalDeletionImpact } from "../../actionPatterns";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { useState } from "react";
import type { CalendarState, Goal, GoalEdit, Task } from "../../types";
import { errorMessage } from "../../errors";
import { Clock } from "@phosphor-icons/react";
import { Dialog, Dot } from "../ui/Primitives";
import * as cal from "../../calendar";
import { GoalEditor } from "./GoalEditor";
import { CalendarTaskCompletionCheckbox } from "../ui/TaskCompletionCheckbox";

export function GoalDetails({
  goal,
  state,
  today,
  onToggleTaskCompletion,
  onClose,
  onActivate,
  onSave,
  onDelete,
  onBackup,
}: {
  goal: Goal;
  state: CalendarState;
  today: string;
  onToggleTaskCompletion: (task: Task) => void;
  onClose: () => void;
  onActivate: () => void;
  onSave: (edit: GoalEdit) => void;
  onDelete: () => void;
  onBackup: () => void;
}) {
  const deletion = goalDeletionImpact(state, goal.id);
  const t = useInterfaceText();

  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [visibleSteps, setVisibleSteps] = useState(15);
  const [visibleHistory, setVisibleHistory] = useState(15);
  const tasks = state.tasks.filter(
    (task) =>
      task.goalId === goal.id && ["done", "pending"].includes(task.status),
  );
  const unscheduled = state.unscheduledGoalTasks?.filter((task) => task.goalId === goal.id) ?? [];
  const steps = cal.goalStepsInOrder(goal, [...tasks, ...unscheduled]);
  const stepCount = steps.length;
  const history = state.tasks.filter(
    (task) =>
      task.goalId === goal.id &&
      ["skipped", "consolidated"].includes(task.status),
  );
  if (editing)
    return (
      <Dialog title={t("Edit goal")} onClose={onClose} wide>
        <div className="dialog-body">
          <GoalEditor
            onBackup={onBackup}
            goal={goal}
            state={state}
            onDelete={onDelete}
            onCancel={() => setEditing(false)}
            onSave={(edit) => {
              onSave(edit);
              setEditing(false);
            }}
          />
        </div>
      </Dialog>
    );
  return (
    <Dialog title={goal.name} onClose={onClose}>
      <div className="dialog-body">
        <div className="goal-status">
          <Dot color={goal.color} />
          {goal.status === "active" ? t("Active goal") : t("Saved for later")}
          {goal.recurrence &&
            t(" · {v0} sessions / week", { v0: goal.recurrence.perWeek })}
        </div>
        <p className="muted">
          {tasks.filter((task) => task.status === "done").length}{" "}
          {t("steps completed ·")}{" "}
          {tasks.filter((task) => task.status === "pending").length + unscheduled.length}{" "}
          {t("pending")}
        </p>
        {goal.status === "active" && (
          <div className="goal-edit-action">
            <button className="supporting" onClick={() => setEditing(true)}>
              {t("Edit goal")}
            </button>
          </div>
        )}
        {goal.status === "later" && (
          <DestructiveAction
            onBackup={onBackup}
            label="Delete goal"
            resourceName={goal.name}
            impact={deletion.impact}
            description={t(
              "Delete {name}, its {count} steps (including {completed} completed), repeating sessions and saved choices? Export a backup in Settings first if you want to keep this history.",
              {
                name: goal.name,
                count: deletion.count,
                completed: deletion.completed,
              },
            )}
            onConfirm={onDelete}
          />
        )}
        {goal.status === "later" && stepCount > 0 && (
          <div className="capacity-box goal-activation">
            <p className="small muted">
              {goal.recurrence
                ? t("Add this saved goal to your calendar alongside your other active goals. Steps follow your goal settings.")
                : t("Find the steps in your To do list after activating this goal.")}
            </p>
            <button
              className="primary full"
              onClick={() => {
                try {
                  onActivate();
                } catch (caught) {
                  setError(errorMessage(caught));
                }
              }}
            >
              {t("Make this goal active")}
            </button>
            {error && (
              <p className="inline-error" role="alert">
                {t(error)}
              </p>
            )}
          </div>
        )}
        {stepCount ? (
          <ul className="goal-task-list" data-goal-color={goal.color}>
            {steps.slice(0, visibleSteps).map((task) => (
              <li key={task.id}>
                {"date" in task && goal.status === "active" ? (
                  <CalendarTaskCompletionCheckbox
                    state={state}
                    task={task}
                    today={today}
                    onToggle={onToggleTaskCompletion}
                  />
                ) : (
                  <Clock size={18} />
                )}
                <span>
                  {task.title}
                  <small>
                    {task.minutes} {t("min")}
                    {"date" in task
                      ? goal.status === "active"
                        ? ` · ${cal.dateLabel(task.date, { day: "numeric", month: "short" })}`
                        : ""
                      : ` · ${t("Unscheduled")}`}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            {t("This goal has no steps yet. Plan it when you’re ready.")}
          </p>
        )}
        {stepCount > visibleSteps && (
          <button
            className="text-button"
            onClick={() => setVisibleSteps((count) => count + 15)}
          >
            {t("Show more steps ({count} remaining)", {
              count: stepCount - visibleSteps,
            })}
          </button>
        )}
        {history.length > 0 && (
          <details className="missed-history">
            <summary>
              {history.length} {t("missed occurrences")}
            </summary>
            <ul className="goal-task-list">
              {history.slice(0, visibleHistory).map((task) => (
                <li key={task.id}>
                  <Clock size={18} />
                  <span>
                    {task.title}
                    <small>
                      {cal.dateLabel(task.occurrenceKey || task.date, {
                        day: "numeric",
                        month: "short",
                      })}{" "}
                      {t("·")}{" "}
                      {task.status === "skipped"
                        ? t("Skipped after another choice")
                        : t("Consolidated on return")}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
            {history.length > visibleHistory && (
              <button
                className="text-button"
                onClick={() => setVisibleHistory((count) => count + 15)}
              >
                {t("Show more history ({count} remaining)", {
                  count: history.length - visibleHistory,
                })}
              </button>
            )}
          </details>
        )}
      </div>
    </Dialog>
  );
}
