import type {
  CalendarState,
  EventDraft,
  HolidayLookup,
  Slot,
  Task,
  Todo,
} from "../../types";
import { useState } from "react";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import * as cal from "../../calendar";
import { EventReservation } from "./EventReservation";
import { HolidayLabel } from "./HolidayLabel";
import type { createCalendarQueries } from "../../calendarQueries";
import { CalendarTaskCompletionCheckbox } from "../ui/TaskCompletionCheckbox";

export function AllDayRow({
  queries,
  dates,
  state,
  today,
  holidays,
  selectedTask,
  draft,
  onSlot,
  onToggleTaskCompletion,
  onCreate,
  onDraftAnchor,
  draggedTodo,
  onScheduleTodo,
}: {
  queries: ReturnType<typeof createCalendarQueries>;
  dates: string[];
  state: CalendarState;
  today: string;
  holidays: HolidayLookup;
  selectedTask: string | null;
  draft: EventDraft | null;
  onSlot: (slot: Slot, anchor: HTMLElement) => void;
  onToggleTaskCompletion: (task: Task) => void;
  onCreate: (
    date: string,
    start: number,
    trigger: HTMLElement,
    allDay?: boolean,
  ) => void;
  onDraftAnchor: (element: HTMLElement | null) => void;
  draggedTodo: Todo | null;
  onScheduleTodo: (
    todo: Todo,
    date: string,
    start: number,
    allDay?: boolean,
  ) => void;
}) {
  const t = useInterfaceText();
  const [dropDate, setDropDate] = useState<string | null>(null);
  return (
    <section
      className="all-day-row"
      aria-label={t("All-day events and public holidays")}
    >
      <span className="all-day-label">{t("All day")}</span>
      {dates.map((date) => (
        <div
          className={`all-day-cell${cal.isWeekend(date) ? " is-weekend" : ""}${draggedTodo && dropDate === date ? " todo-drop-cell" : ""}`}
          key={date}
          data-goal-color={cal.calendarForEvent(state, { calendarId: cal.defaultCalendarId(state) })?.color ?? "slate"}
          onDragOver={(event) => {
            if (draggedTodo) {
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              setDropDate(date);
            }
          }}
          onDragLeave={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            )
              setDropDate(null);
          }}
          onDrop={(event) => {
            if (!draggedTodo) return;
            event.preventDefault();
            event.stopPropagation();
            setDropDate(null);
            onScheduleTodo(draggedTodo, date, 0, true);
          }}
        >
          <button
            className="calendar-create-area"
            aria-description={t(
              "Double-click or press Enter to create an event.",
            )}
            aria-label={t("Create all-day event on {date}", {
              date: cal.dateLabel(
                date,
                { weekday: "long", day: "numeric", month: "long" },
                state.settings.language,
              ),
            })}
            onClick={(event) => {
              if (event.detail === 0)
                onCreate(date, 540, event.currentTarget, true);
            }}
            onDoubleClick={(event) =>
              onCreate(date, 540, event.currentTarget, true)
            }
          />
          {holidays(date).map((holiday) => (
            <HolidayLabel
              key={`${holiday.name}/${holiday.startMinute}`}
              holiday={holiday}
              allDay
            />
          ))}
          {queries.slotsFor(date, null, true).map((slot) => {
            const task = slot.tasks[0];
            const checkable = cal.isCalendarTask(task);
            const color = cal.slotGoalColor(state, slot);
            return (
              <div
                key={slot.id}
                className={checkable ? "all-day-checkable" : "all-day-entry"}
                data-goal-color={checkable ? color : undefined}
              >
                <button
                  data-goal-color={color}
                  data-entry-type={checkable ? "task" : "event"}
                  className={`all-day-event ${slot.done ? "done" : ""} ${task.id === selectedTask ? "selected" : ""}`}
                  aria-label={t("{title}, all day", { title: task.title })}
                  onClick={(event) => onSlot(slot, event.currentTarget)}
                >
                  {task.title}
                </button>
                {checkable && (
                  <CalendarTaskCompletionCheckbox
                    state={state}
                    task={task}
                    today={today}
                    slot={slot}
                    onToggle={onToggleTaskCompletion}
                  />
                )}
              </div>
            );
          })}
          {draft?.reservationAllDay &&
            !draft.unscheduled &&
            draft.date === date && (
              <EventReservation draft={draft} onAnchor={onDraftAnchor} />
            )}
        </div>
      ))}
    </section>
  );
}
