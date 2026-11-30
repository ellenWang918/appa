import { minuteFor, timeRange } from "../../timeRange";
import { useActionGuard, useUnsavedChanges } from "../workspace/ActionGuard";
import { useEffect, useId, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import type { EventDraft, SavedCalendar, TaskEdit } from "../../types";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { IconButton } from "../ui/Primitives";
import { clockTime } from "../../calendar";
import { errorMessage } from "../../errors";
import { useFloatingCard } from "../../useFloatingCard";
import { AllDayToggle } from "./AllDayToggle";
import { EventRepeatSelect } from "./EventRepeatSelect";
import {
  EventCardDate,
  EventCardFormFooter,
  EventCardTimeFields,
  EventCardTitle,
} from "./EventCardSections";
import { Field, InputField } from "../ui/Fields";

export function EventCreator({
  draft,
  anchor,
  trigger,
  timezone,
  calendars,
  onClose,
  onDraftChange,
  onSave,
  onSaveTodo,
}: {
  draft: EventDraft;
  anchor: HTMLElement | null;
  trigger: HTMLElement | null;
  today: string;
  timezone: string;
  calendars: readonly SavedCalendar[];
  onClose: (restoreFocus?: boolean) => void;
  onDraftChange: (changes: Partial<EventDraft>) => void;
  onSave: (event: TaskEdit) => void;
  onSaveTodo: (title: string) => void;
}) {
  const t = useInterfaceText();
  const schedulingTask = !!draft.todoId;
  const defaultTitle = schedulingTask ? t("New task") : t("New event");
  const guard = useActionGuard();
  const errorId = useId();
  const headingId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const { ref, position } = useFloatingCard(
    anchor ?? trigger,
    `${draft.date}/${draft.start}/${draft.minutes}`,
    true,
  );
  const [error, setError] = useState("");
  const [date, setDate] = useState(draft.date);
  const [startTime, setStartTime] = useState(clockTime(draft.start));
  const [endTime, setEndTime] = useState(
    clockTime((draft.start + draft.minutes) % 1440),
  );
  useUnsavedChanges({
    title: draft.title,
    calendarId: draft.calendarId,
    date,
    startTime,
    endTime,
    allDay: !!draft.allDay,
    repeat: draft.repeat ?? "none",
    unscheduled: !!draft.unscheduled,
  });
  useEffect(() => {
    nameRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    function onPointer(event: PointerEvent) {
      if (guard.confirming()) return;
      const target = event.target;
      if (
        target instanceof Node &&
        !ref.current?.contains(target) &&
        !anchor?.contains(target) &&
        !trigger?.contains(target)
      )
        onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (guard.confirming()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose(true);
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchor, trigger, onClose, ref]);

  function updateTime(from: string, to: string) {
    if (!from || !to) return;
    const start = minuteFor(from);
    const end = minuteFor(to) || (start > 0 ? 1440 : 0);
    if (end - start >= 5) onDraftChange({ start, minutes: end - start });
  }

  function changeStartTime(value: string) {
    if (value && startTime && endTime) {
      const previousStart = minuteFor(startTime);
      const previousEnd = minuteFor(endTime) || 1440;
      const duration = Math.max(5, previousEnd - previousStart);
      const end = Math.min(1440, minuteFor(value) + duration);
      const nextEnd = clockTime(end % 1440);
      setEndTime(nextEnd);
      updateTime(value, nextEnd);
    } else {
      updateTime(value, endTime);
    }
    setStartTime(value);
  }

  return (
    <section
      ref={ref}
      className="task-card event-creator"
      role="region"
      aria-labelledby={headingId}
      style={position}
    >
      <header className="event-card-header">
        <h2 id={headingId}>{schedulingTask ? t("Schedule task") : t("Create event")}</h2>
        <IconButton
          showTooltip={false}
          className="task-card-close"
          aria-label={schedulingTask ? t("Close task scheduling") : t("Close event creation")}
          onClick={() => onClose(true)}
        >
          <X size={16} />
        </IconButton>
      </header>
      <form
        className="task-card-editor"
        aria-describedby={error ? errorId : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const values = new FormData(event.currentTarget);
            if (draft.unscheduled) {
              onSaveTodo(String(values.get("title")).trim() || t("New event"));
              return;
            }
            onSave({
              title: String(values.get("title")).trim() || defaultTitle,
              calendarId: draft.calendarId,
              date: String(values.get("date")),
              ...timeRange(startTime, endTime, !!draft.allDay),
              ...(draft.allDay ? { allDay: true } : {}),
              repeat: draft.repeat ?? "none",
            });
          } catch (caught) {
            setError(errorMessage(caught));
          }
        }}
        onChange={() => setError("")}
      >
        <EventCardTitle>
          <InputField
            label={schedulingTask ? t("Task name") : t("Event name")}
            labelClassName="task-card-title-field"
            hideLabel
            ref={nameRef}
            name="title"
            placeholder={defaultTitle}
            value={draft.title}
            onChange={(event) => onDraftChange({ title: event.target.value })}
            maxLength={180}
          />
        </EventCardTitle>
        <EventCardDate>
          <label className="event-schedule-toggle">
            <input
              type="checkbox"
              checked={!draft.unscheduled}
              disabled={!!draft.todoId}
              onChange={(event) =>
                onDraftChange({ unscheduled: !event.target.checked })
              }
            />
            {t("Set date and time")}
          </label>
          {draft.unscheduled && (
            <p className="small muted">
              {t("Saved in your To do list until you’re ready to schedule it.")}
            </p>
          )}
          {!draft.unscheduled && (
            <>
              {!draft.allDay && (
                <EventCardTimeFields
                  start={startTime}
                  end={endTime}
                  onStartChange={changeStartTime}
                  onEndChange={(value) => {
                    setEndTime(value);
                    updateTime(startTime, value);
                  }}
                />
              )}
              <InputField
                label={t("Date")}
                labelClassName=""
                hideLabel
                type="date"
                name="date"
                value={date}
                onChange={(event) => {
                  const value = event.target.value;
                  setDate(value);
                  if (value) onDraftChange({ date: value });
                }}
                required
              />
              <AllDayToggle
                checked={!!draft.allDay}
                onChange={(allDay) => {
                  setError("");
                  onDraftChange({ allDay });
                }}
              />
              <EventRepeatSelect
                name="repeat"
                value={draft.repeat ?? "none"}
                onChange={(repeat) => {
                  setError("");
                  onDraftChange({ repeat });
                }}
              />
              {draft.allDay && (
                <p className="small muted">
                  {t("Moves to the All day row when saved.")}
                </p>
              )}
              {!draft.allDay && (
                <p className="small muted event-timezone">
                  {t("Times are in {timezone}.", {
                    timezone: timezone.replaceAll("_", " "),
                  })}
                </p>
              )}
            </>
          )}
        </EventCardDate>
        {!draft.unscheduled && calendars.length > 1 && (
          <Field label={t("Calendar")} labelClassName="field event-card-properties">
            <select
              value={draft.calendarId}
              onChange={(event) => onDraftChange({ calendarId: event.target.value })}
            >
              {calendars.map(({ id, name }) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </Field>
        )}
        <EventCardFormFooter
          error={error}
          errorId={errorId}
          submitLabel={
            schedulingTask ? t("Schedule task") : draft.unscheduled ? t("Add to To do list") : t("Save event")
          }
          onCancel={() => onClose(true)}
        />
      </form>
    </section>
  );
}
