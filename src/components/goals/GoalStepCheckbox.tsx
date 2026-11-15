import { Check } from "@phosphor-icons/react";
import { isBlocked, slotsFor } from "../../calendar";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import type { CalendarState, Slot, Task } from "../../types";

export function GoalStepCheckbox({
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
        slotsFor(state, task.date).find((item) => item.id === task.slotId);
      if (
        !reservation ||
        (reservation.tasks.length > 1 && reservation.chosen?.id !== task.id)
      )
        reason = t("Choose one activity before completing this slot.");
    }
  }
  return (
    <button
      type="button"
      role="checkbox"
      className="goal-step-checkbox"
      aria-checked={done}
      aria-label={t(
        done ? "Mark {title} as incomplete" : "Mark {title} as complete",
        { title: task.title },
      )}
      title={reason || t(done ? "Mark as incomplete" : "Mark as complete")}
      disabled={!!reason}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(task);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className="goal-step-checkbox-mark" aria-hidden="true">
        {done && <Check size={11} weight="bold" />}
      </span>
    </button>
  );
}
