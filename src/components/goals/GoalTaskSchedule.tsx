import { useState } from "react";
import {
  availableHours,
  clockTime,
  goalTaskSuggestion,
  prerequisiteEnd,
} from "../../calendar";
import { errorMessage } from "../../errors";
import { minuteFor } from "../../timeRange";
import type {
  CalendarState,
  GoalTaskTime,
  UnscheduledGoalTask,
} from "../../types";
import { InputField } from "../ui/Fields";
import { Dialog } from "../ui/Primitives";
import { useInterfaceText } from "../workspace/InterfaceLanguage";

export function GoalTaskSchedule({
  task,
  state,
  today,
  selectedDay,
  minute,
  onClose,
  onSave,
}: {
  task: UnscheduledGoalTask;
  state: CalendarState;
  today: string;
  selectedDay: string;
  minute: number;
  onClose: () => void;
  onSave: (time: GoalTaskTime) => void;
}) {
  const t = useInterfaceText();
  const suggestion = goalTaskSuggestion(state, task, today, minute);
  const prerequisite = prerequisiteEnd(state, task);
  const initialDate = [today, selectedDay, prerequisite?.date ?? today]
    .sort()
    .at(-1)!;
  const hours = availableHours(state.settings);
  const initialStart = Math.max(
    hours.start,
    initialDate === today ? Math.ceil(minute / 5) * 5 : 0,
    initialDate === prerequisite?.date ? prerequisite.start : 0,
  );
  const [date, setDate] = useState(suggestion?.date ?? initialDate);
  const [start, setStart] = useState(
    suggestion
      ? clockTime(suggestion.start)
      : initialStart + task.minutes <= hours.end
        ? clockTime(initialStart)
        : "",
  );
  const [error, setError] = useState("");

  return (
    <Dialog
      title={t("Schedule {title}", { title: task.title })}
      onClose={onClose}
    >
      <form
        className="dialog-body"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onSave({ date, start: minuteFor(start) });
          } catch (caught) {
            setError(errorMessage(caught));
          }
        }}
      >
        <p className="muted">
          {task.minutes} {t("min")}
        </p>
        <div className="two-fields">
          <InputField
            label={t("Date")}
            type="date"
            min={today}
            value={date}
            autoFocus
            required
            onChange={(event) => setDate(event.target.value)}
          />
          <InputField
            label={t("Start time")}
            type="time"
            value={start}
            required
            onChange={(event) => setStart(event.target.value)}
          />
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button className="primary" type="submit">
            {t("Schedule")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
