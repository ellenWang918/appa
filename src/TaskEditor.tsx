import { timeRange } from "./timeRange";
import { useActionGuard, useUnsavedChanges } from "./ActionGuard";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { EventRepeatChoice, Task, TaskEdit } from "./types";
import { useInterfaceText } from "./InterfaceLanguage";
import { ArrowRight, CalendarBlank, FileText } from "@phosphor-icons/react";
import { clockTime } from "./calendar";
import { errorMessage } from "./errors";
import { AllDayToggle } from "./AllDayToggle";
import { EventRepeatSelect } from "./EventRepeatSelect";

export type TaskField = "title" | "date" | "start" | "end";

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
  const titleField = (
    <label className="task-card-title-field">
      <span className="sr-only">
        {standalone ? t("Event name") : t("Task name")}
      </span>
      <input
        name="title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        autoFocus={initialField === "title"}
        maxLength={180}
        required
      />
    </label>
  );
  const dateField = (
    <label>
      <span className="sr-only">{t("Date")}</span>
      <input
        type="date"
        name="date"
        value={date}
        onChange={(event) => setDate(event.target.value)}
        autoFocus={initialField === "date"}
        min={standalone ? undefined : today}
        required
      />
    </label>
  );
  const timeFields = !allDay && (
    <div className="task-card-time-fields">
      <label>
        <span className="sr-only">{t("Start time")}</span>
        <input
          type="time"
          name="start"
          value={startTime}
          onChange={(event) => setStartTime(event.target.value)}
          autoFocus={initialField === "start"}
          required
        />
      </label>
      <ArrowRight size={15} aria-hidden="true" />
      <label>
        <span className="sr-only">{t("End time")}</span>
        <input
          type="time"
          name="end"
          value={endTime}
          onChange={(event) => setEndTime(event.target.value)}
          autoFocus={initialField === "end"}
          required
        />
      </label>
    </div>
  );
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
      <div className="event-card-title event-card-row">
        <FileText size={17} aria-hidden="true" />
        {titleField}
      </div>
      <section className="event-card-date" aria-label={t("Date")}>
        <div className="event-card-row">
          <CalendarBlank size={17} aria-hidden="true" />
          <h3>{t("Date")}</h3>
        </div>
        <div className="event-card-date-values">
          {timeFields}
          {dateField}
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
        </div>
      </section>
      {properties}
      <div className="task-card-footer">
        {error && (
          <p id={errorId} className="inline-error" role="alert">
            {t(error)}
          </p>
        )}
        <div className="task-card-actions">
          <button
            type="button"
            className="task-card-secondary"
            onClick={() => guard.request(onClose)}
          >
            {t("Cancel")}
          </button>
          <button type="submit" className="task-card-primary">
            {t("Update")}
          </button>
        </div>
      </div>
    </form>
  );
}
