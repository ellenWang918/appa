import { allDaySlotsFor, isBlocked, slotsFor } from "../../calendar";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import type { CalendarState, Slot, Task } from "../../types";

export function CalendarTaskCompletionCheckbox({
  state,
  task,
  today,
  slot,
  onToggle,
}: {
  state: CalendarState;
  task: Task;
  today: string;
  slot?: Slot;
  onToggle: (task: Task) => void;
}) {
  const t = useInterfaceText();
  const done = task.status === "done";
  let reason = "";
  if (!done) {
    if (task.status !== "pending" || task.date !== today)
      reason = t("Available to complete on the scheduled day.");
    else if (isBlocked(state, task)) reason = t("Prerequisite unfinished");
    else {
      const reservation =
        slot ??
        (task.allDay ? allDaySlotsFor : slotsFor)(state, task.date).find(
          (item) => item.id === task.slotId,
        );
      if (
        !reservation ||
        (reservation.tasks.length > 1 && reservation.chosen?.id !== task.id)
      )
        reason = t("Choose one activity before completing this slot.");
    }
  }
  return (
    <TaskCompletionCheckbox
      title={task.title}
      checked={done}
      disabledReason={reason}
      onToggle={() => onToggle(task)}
    />
  );
}

export function TaskCompletionCheckbox({
  title,
  checked,
  disabledReason,
  onToggle,
}: {
  title: string;
  checked: boolean;
  disabledReason?: string;
  onToggle: () => void;
}) {
  const t = useInterfaceText();
  return (
    <button
      type="button"
      role="checkbox"
      className="task-completion-checkbox"
      aria-checked={checked}
      aria-label={t(
        checked ? "Mark {title} as incomplete" : "Mark {title} as complete",
        { title },
      )}
      title={disabledReason || (checked ? t("Mark as incomplete") : t("Mark as complete"))}
      disabled={!!disabledReason}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className="task-completion-mark" aria-hidden="true" />
    </button>
  );
}
