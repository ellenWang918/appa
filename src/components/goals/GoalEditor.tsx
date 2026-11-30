import { InputField } from "../ui/Fields";
import { ColorPicker } from "../ui/ColorPicker";
import { DestructiveAction } from "../ui/DestructiveAction";
import { goalDeletionImpact } from "../../actionPatterns";
import { useActionGuard, useUnsavedChanges } from "../workspace/ActionGuard";
import { useId, useState } from "react";
import { Plus, Trash } from "@phosphor-icons/react";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import type { CalendarState, Goal, GoalEdit } from "../../types";
import * as cal from "../../calendar";
import { errorMessage } from "../../errors";
import { moveStep, ReorderableSteps } from "./ReorderableSteps";
import { GoalRepeatField } from "./GoalRepeatField";

function initialEdit(goal: Goal, state: CalendarState): GoalEdit {
  const pending = [
    ...state.tasks.filter(
      (task) => task.goalId === goal.id && task.status === "pending",
    ),
    ...(state.unscheduledGoalTasks ?? []).filter(
      (task) => task.goalId === goal.id,
    ),
  ];
  const ordered: typeof pending = [];
  const seen = new Set<string>();
  function add(task: (typeof pending)[number]) {
    if (seen.has(task.id)) return;
    seen.add(task.id);
    for (const key of task.dependsOn) {
      const dependency = pending.find((item) => item.id === key);
      if (dependency) add(dependency);
    }
    ordered.push(task);
  }
  cal.goalStepsInOrder(goal, pending).forEach(add);
  return {
    color: goal.color,
    name: goal.name,
    kind: goal.recurrence ? "recurring" : "project",
    perWeek: goal.recurrence?.perWeek ?? null,
    steps: goal.recurrence
      ? goal.recurrence.templates.map((step) => ({
          ...step,
          id: cal.id(),
          dependsOn: [],
        }))
      : ordered.map(({ id, title, minutes, dependsOn }) => ({
          id,
          title,
          minutes,
          dependsOn: [...dependsOn],
        })),
  };
}

export function GoalEditor({
  goal,
  state,
  onCancel,
  onSave,
  onDelete,
  onBackup,
}: {
  goal: Goal;
  state: CalendarState;
  onCancel: () => void;
  onSave: (edit: GoalEdit) => void;
  onDelete: () => void;
  onBackup: () => void;
}) {
  const deletion = goalDeletionImpact(state, goal.id);
  const errorId = useId();
  const t = useInterfaceText();
  const guard = useActionGuard();
  const [draft, setDraft] = useState(() => initialEdit(goal, state));
  useUnsavedChanges(draft);
  const [removed, setRemoved] = useState<GoalEdit | null>(null);
  const [error, setError] = useState("");
  const completed = state.tasks.filter(
    (task) => task.goalId === goal.id && task.status === "done",
  );
  function update(next: GoalEdit) {
    setDraft(next);
    setRemoved(null);
    setError("");
  }
  function editStep(id: string, patch: Partial<GoalEdit["steps"][number]>) {
    update({
      ...draft,
      steps: draft.steps.map((step) =>
        step.id === id ? { ...step, ...patch } : step,
      ),
    });
  }
  function save() {
    const available = new Set(completed.map(({ id }) => id));
    onSave({
      ...draft,
      steps: draft.steps.map((step) => {
        const dependsOn =
          draft.kind === "recurring"
            ? []
            : step.dependsOn.filter((id) => available.has(id));
        available.add(step.id);
        return { ...step, dependsOn };
      }),
    });
  }
  return (
    <form
      className="goal-editor"
      aria-describedby={error ? errorId : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        try {
          save();
        } catch (caught) {
          setError(errorMessage(caught));
        }
      }}
    >
      <ColorPicker
        value={draft.color ?? "indigo"}
        onChange={(color) => update({ ...draft, color })}
      />
      <InputField
        label={t("Goal name")}
        autoFocus
        required
        maxLength={120}
        value={draft.name}
        onChange={(event) => update({ ...draft, name: event.target.value })}
      />
      <p className="small muted">
        {draft.kind === "recurring"
          ? t(
              "Edit the activities repeated in future sessions. Recurrence changes rebuild upcoming sessions; completed work stays in your history.",
            )
          : goal.recurrence
            ? t(
                "Turning off recurrence replaces upcoming repeats with the project steps listed below. Completed work stays in your history.",
              )
            : t(
                "Edit or reorder pending steps. Completed steps stay in your history.",
              )}
      </p>
      <ReorderableSteps
        steps={draft.steps}
        stepKey={(step) => step.id}
        listClassName="goal-edit-steps"
        rowClassName="goal-edit-step"
        onMove={(from, to) =>
          update({ ...draft, steps: moveStep(draft.steps, from, to) })
        }
      >
        {(step, index) => (
          <>
            <div className="goal-edit-step-fields">
              <InputField
                label={t("Step title")}
                required
                maxLength={180}
                value={step.title}
                onChange={(event) =>
                  editStep(step.id, { title: event.target.value })
                }
              />
              <InputField
                label={t("Minutes")}
                aria-label={t("Step {v0} minutes", { v0: index + 1 })}
                required
                type="number"
                min={5}
                max={60}
                value={step.minutes}
                onChange={(event) =>
                  editStep(step.id, { minutes: Number(event.target.value) })
                }
              />
            </div>
            <button
              type="button"
              className="text-button danger-action"
              data-action="destructive"
              aria-label={t("Delete step {v0}", { v0: index + 1 })}
              onClick={() => {
                setRemoved(draft);
                setDraft({
                  ...draft,
                  steps: draft.steps
                    .filter((item) => item.id !== step.id)
                    .map((item) => ({
                      ...item,
                      dependsOn: item.dependsOn.filter(
                        (key) => key !== step.id,
                      ),
                    })),
                });
                setError("");
              }}
            >
              <Trash size={15} aria-hidden="true" />
              {t("Delete step")}
            </button>
          </>
        )}
      </ReorderableSteps>
      {removed && (
        <div className="draft-removal-notice" role="status">
          <span>{t("Step deleted.")}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => update(removed)}
          >
            {t("Undo deletion")}
          </button>
        </div>
      )}
      <button
        type="button"
        className="text-button add-step"
        disabled={draft.steps.length >= 30}
        onClick={() =>
          update({
            ...draft,
            steps: [
              ...draft.steps,
              { id: cal.id(), title: "", minutes: 15, dependsOn: [] },
            ],
          })
        }
      >
        <Plus size={16} aria-hidden="true" />
        {t("Create step")}
      </button>
      <GoalRepeatField
        perWeek={draft.perWeek}
        onChange={(perWeek) =>
          update({
            ...draft,
            kind: perWeek === null ? "project" : "recurring",
            perWeek,
          })
        }
      />
      {completed.length > 0 && (
        <details className="goal-completed-history">
          <summary>
            {t("Completed steps ({v0})", { v0: completed.length })}
          </summary>
          <ul className="goal-task-list">
            {completed.map((task) => (
              <li key={task.id}>
                <span>
                  {task.title}
                  <small>
                    {task.minutes} {t("min")}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && (
        <p id={errorId} className="inline-error" role="alert">
          {t(error)}
        </p>
      )}
      <div className="dialog-actions">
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
        <button
          type="button"
          className="secondary"
          onClick={() => guard.request(onCancel)}
        >
          {t("Cancel")}
        </button>
        <button type="submit" className="primary">
          {t("Save goal")}
        </button>
      </div>
    </form>
  );
}
