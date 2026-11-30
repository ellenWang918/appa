import { timeRange } from "../../timeRange";
import { useActionGuard, useUnsavedChanges } from "../workspace/ActionGuard";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { EventRepeatChoice, Task, TaskEdit } from "../../types";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { clockTime, isCalendarTask } from "../../calendar";
import { errorMessage } from "../../errors";
import { AllDayToggle } from "./AllDayToggle";
import { EventRepeatSelect } from "./EventRepeatSelect";
import {
  EventCardDate,
  EventCardFormFooter,
  EventCardTimeFields,
  EventCardTitle,
} from "./EventCardSections";
import type { TaskField } from "./EventCardSections";
import { InputField } from "../ui/Fields";

export function TaskEditor({
  task,
  initialField,
  properties,
  repeat = "none",
  today,
  onClose,
  onSave,
}: {
  task: Task;
  initialField: TaskField;
  properties: ReactNode;
  repeat?: EventRepeatChoice;
  today: string;
  onClose: () => void;
  onSave: (edit: TaskEdit) => void;
}) {
  const errorId = useId();
  const t = useInterfaceText();
  const guard = useActionGuard();
  const [error, setError] = useState("");
  const [allDay, setAllDay] = useState(!!task.allDay);
  const [repeatChoice, setRepeatChoice] = useState(repeat);
  const [startTime, setStartTime] = useState(
    clockTime(task.allDay ? 540 : task.start),
  );
  const [endTime, setEndTime] = useState(
    clockTime(task.allDay ? 570 : (task.start + task.minutes) % 1440),
  );
  const [title, setTitle] = useState(task.title);
  const [date, setDate] = useState(task.date);
  const standalone = task.goalId === null;
  useUnsavedChanges({ title, date, allDay, repeatChoice, startTime, endTime });
  return (
    <form
      className="task-card-editor"
      aria-describedby={error ? errorId : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const values = new FormData(event.currentTarget);
          onSave({
            title: String(values.get("title")),
            date: String(values.get("date")),
            ...timeRange(startTime, endTime, allDay),
            ...(standalone ? { allDay, repeat: repeatChoice } : {}),
          });
        } catch (caught) {
          setError(errorMessage(caught));
        }
      }}
    >
      <EventCardTitle>
        <InputField
          label={isCalendarTask(task) ? t("Task name") : t("Event name")}
          labelClassName="task-card-title-field"
          hideLabel
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          autoFocus={initialField === "title"}
          maxLength={180}
          required
        />
      </EventCardTitle>
      <EventCardDate>
        {!allDay && (
          <EventCardTimeFields
            start={startTime}
            end={endTime}
            focusedField={initialField}
            onStartChange={setStartTime}
            onEndChange={setEndTime}
          />
        )}
        <InputField
          label={t("Date")}
          labelClassName=""
          hideLabel
          type="date"
          name="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          autoFocus={initialField === "date"}
          min={standalone ? undefined : today}
          required
        />
        {standalone && (
          <>
            <AllDayToggle
              checked={allDay}
              onChange={(value) => {
                setError("");
                setAllDay(value);
              }}
            />
            <EventRepeatSelect
              name="repeat"
              value={repeatChoice}
              onChange={(value) => {
                setError("");
                setRepeatChoice(value);
              }}
            />
            {(task.eventSeriesId || repeatChoice !== "none") && (
              <p className="small muted">
                {t(
                  "Changes apply to this event. Changing Repeat updates this and following events.",
                )}
              </p>
            )}
          </>
        )}
        {task.activityId && (
          <p className="small muted">
            {t(
              "Changes apply to this occurrence only. Future repeats stay unchanged.",
            )}
          </p>
        )}
      </EventCardDate>
      {properties}
      <EventCardFormFooter
        error={error}
        errorId={errorId}
        submitLabel={t("Update")}
        onCancel={() => guard.request(onClose)}
      />
    </form>
  );
}
