import { useActionGuard } from "../workspace/ActionGuard";
import { Dialog, IconButton } from "../ui/Primitives";
import { useEffect, useId, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  ArrowRight,
  CalendarDots,
  Check,
  Copy,
  CopySimple,
  DotsThree,
  ListChecks,
  LockSimple,
  Square,
  CheckSquare,
  Trash,
  X,
} from "@phosphor-icons/react";
import type {
  CalendarState,
  EventDeletionScope,
  Task,
  TaskEdit,
} from "../../types";
import { errorMessage } from "../../errors";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { TaskEditor } from "./TaskEditor";
import { clockTime } from "../../calendar";
import * as cal from "../../calendar";
import { useFloatingCard } from "../../useFloatingCard";
import { eventRepeatLabel } from "../../eventRepeat";
import { EventCardDate, EventCardTitle } from "./EventCardSections";
import type { TaskField } from "./EventCardSections";

export function TaskCard({
  state,
  task,
  anchor,
  today,
  pendingChoiceFocus,
  onClose,
  onSave,
  onToggleCompletion,
  onCopy,
  onDuplicate,
  onConvertToScheduledTodo,
  onRemoveDate,
  onRemove,
  onTask,
  onChoice,
}: {
  state: CalendarState;
  task: Task;
  anchor: HTMLElement | null;
  today: string;
  pendingChoiceFocus: RefObject<string | null>;
  onClose: () => void;
  onSave: (edit: TaskEdit) => void;
  onToggleCompletion: () => void;
  onCopy: (text: string) => void;
  onDuplicate: () => void;
  onConvertToScheduledTodo: () => void;
  onRemoveDate: () => void;
  onRemove: (scope?: EventDeletionScope) => void;
  onTask: (task: Task) => void;
  onChoice: (task: Task) => void;
}) {
  const t = useInterfaceText();
  const guard = useActionGuard();
  const { ref, position } = useFloatingCard(anchor);
  const editButton = useRef<HTMLButtonElement>(null);
  const selectedChoice = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<TaskField | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmFutureDeletion, setConfirmFutureDeletion] = useState(false);
  const [futureDeletionError, setFutureDeletionError] = useState("");
  const menuId = useId();
  const menuRoot = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const goal = cal.goalFor(state, task);
  const standalone = task.goalId === null;
  const isTask = cal.isCalendarTask(task);
  const calendar = cal.calendarForEvent(state, task);
  const entryType = isTask ? t("Task") : t("Event");
  const optionsLabel = isTask ? t("Task options") : t("Event options");
  const groupName = goal?.name ?? calendar?.name ?? entryType;
  const dateLabel = cal
    .dateLabel(
      task.date,
      { weekday: "short", day: "numeric", month: "long" },
      state.settings.language,
    )
    .replace(",", "");
  const series = state.eventSeries?.find(
    (item) => item.id === task.eventSeriesId,
  );
  const blocked = cal.isBlocked(state, task);
  const slot = (
    task.allDay
      ? cal.allDaySlotsFor(state, task.date)
      : cal.slotsFor(state, task.date)
  ).find((item) => item.id === task.slotId);
  const needsChoice =
    !!slot && slot.tasks.length > 1 && slot.chosen?.id !== task.id;
  const later = state.tasks
    .filter(
      (item) =>
        !standalone &&
        item.goalId === task.goalId &&
        item.id !== task.id &&
        item.status === "pending" &&
        (item.date > task.date ||
          (item.date === task.date && item.start > task.start)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
    .slice(0, 4);
  const canComplete =
    task.status === "pending" &&
    task.date === today &&
    !blocked &&
    !needsChoice;
  const canDuplicate =
    standalone || (goal?.status === "active" && !goal.recurrence);
  const canRemove = standalone || task.status === "pending";
  const deleteLabel = task.scheduledTodo
    ? series
      ? t("Delete this task")
      : t("Delete task")
    : standalone
      ? series
        ? t("Delete this event")
        : t("Delete event")
      : task.activityId
        ? t("Skip this occurrence")
        : t("Delete step");
  const deleteFollowingLabel = isTask
    ? t("Delete all future occurrences")
    : t("Delete all future events");

  function closeMenu(restoreFocus = false) {
    setMenuOpen(false);
    if (restoreFocus) menuTrigger.current?.focus({ preventScroll: true });
  }

  function runMenuAction(action: () => void) {
    if (menuOpen) closeMenu(true);
    action();
  }

  function copyDetails() {
    const time = task.allDay
      ? t("All day")
      : `${clockTime(task.start)}–${clockTime(task.start + task.minutes)}`;
    onCopy([task.title, `${task.date} · ${time}`, groupName].join("\n"));
  }

  useEffect(() => {
    if (editing) return;
    const restoreChoice = pendingChoiceFocus.current === task.id;
    if (restoreChoice) pendingChoiceFocus.current = null;
    const choice = selectedChoice.current;
    if (choice && (restoreChoice || document.activeElement === choice)) {
      choice.focus({ preventScroll: true });
      return;
    }
    const edit = editButton.current;
    (edit && !edit.disabled ? edit : ref.current)?.focus({ preventScroll: true });
  }, [editing, pendingChoiceFocus, ref, task.id]);
  useEffect(() => {
    if (menuOpen)
      menu.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [menuOpen]);
  useEffect(() => {
    function onPointer(event: PointerEvent) {
      if (guard.confirming() || confirmFutureDeletion) return;
      const target = event.target;
      if (
        menuOpen &&
        target instanceof Node &&
        !menuRoot.current?.contains(target)
      )
        closeMenu();
      if (
        target instanceof Node &&
        !ref.current?.contains(target) &&
        !anchor?.contains(target)
      )
        onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (guard.confirming() || confirmFutureDeletion) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (menuOpen) closeMenu(true);
        else if (editing) guard.request(() => setEditing(null));
        else {
          onClose();
          anchor?.focus({ preventScroll: true });
        }
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchor, onClose, editing, menuOpen, confirmFutureDeletion]);

  const properties = <EventCardProperties task={task} groupName={groupName} />;
  return (
    <section
      ref={ref}
      className="task-card"
      data-goal-color={goal?.color ?? calendar?.color}
      data-entry-type={isTask ? "task" : "event"}
      role="region"
      aria-label={isTask ? t("Task details") : t("Event details")}
      tabIndex={-1}
      style={position}
      onKeyDown={(event) => {
        if (
          editing ||
          confirmFutureDeletion ||
          guard.confirming() ||
          event.altKey ||
          event.shiftKey ||
          event.repeat
        )
          return;
        const key = event.key.toLowerCase();
        const modifier = event.ctrlKey || event.metaKey;
        let action: (() => void) | undefined;
        if (modifier && key === "c" && !window.getSelection()?.toString())
          action = copyDetails;
        else if (modifier && key === "d" && canDuplicate) action = onDuplicate;
        else if (!modifier && key === "delete" && canRemove) action = onRemove;
        if (action) {
          event.preventDefault();
          runMenuAction(action);
        }
      }}
    >
      <header className="event-card-header">
        {entryType}
        <div className="event-card-header-actions">
          {!editing && (
            <div className="event-card-menu-root" ref={menuRoot}>
              <IconButton
                buttonRef={menuTrigger}
                className="event-card-menu-trigger"
                aria-label={optionsLabel}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? menuId : undefined}
                onClick={() => setMenuOpen((open) => !open)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setMenuOpen(true);
                  }
                }}
                showTooltip={false}
              >
                <DotsThree size={20} aria-hidden="true" />
              </IconButton>
              {menuOpen && (
                <div
                  className="event-card-menu"
                  id={menuId}
                  ref={menu}
                  role="menu"
                  aria-label={optionsLabel}
                  onKeyDown={(event) => {
                    const items = [
                      ...event.currentTarget.querySelectorAll("button"),
                    ];
                    const index = items.findIndex(
                      (item) => item === document.activeElement,
                    );
                    const offsets = { ArrowUp: -1, ArrowDown: 1 };
                    if (event.key === "Home" || event.key === "End") {
                      event.preventDefault();
                      items.at(event.key === "Home" ? 0 : -1)?.focus();
                    } else if (
                      event.key === "ArrowUp" ||
                      event.key === "ArrowDown"
                    ) {
                      event.preventDefault();
                      items[
                        (index + offsets[event.key] + items.length) %
                          items.length
                      ]?.focus();
                    }
                  }}
                  onBlur={(event) => {
                    if (!menuRoot.current?.contains(event.relatedTarget))
                      closeMenu();
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    aria-keyshortcuts="Control+C Meta+C"
                    onClick={() => runMenuAction(copyDetails)}
                  >
                    <Copy size={17} aria-hidden="true" />
                    {t("Copy")}
                    <kbd aria-hidden="true">Ctrl+C</kbd>
                  </button>
                  {canDuplicate && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      aria-keyshortcuts="Control+D Meta+D"
                      onClick={() => runMenuAction(onDuplicate)}
                    >
                      <CopySimple size={17} aria-hidden="true" />
                      {t("Duplicate")}
                      <kbd aria-hidden="true">Ctrl+D</kbd>
                    </button>
                  )}
                  {!isTask && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className="event-card-menu-section"
                      onClick={() => runMenuAction(onConvertToScheduledTodo)}
                    >
                      <CheckSquare size={17} aria-hidden="true" />
                      {t("Change to task")}
                    </button>
                  )}
                  {standalone && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className={task.scheduledTodo ? "event-card-menu-section" : undefined}
                      onClick={() => runMenuAction(onRemoveDate)}
                    >
                      <ListChecks size={17} aria-hidden="true" />
                      {t("Change to todo item")}
                    </button>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      aria-keyshortcuts="Delete"
                      className="event-card-menu-section event-card-menu-delete"
                      data-action="destructive"
                      onClick={() => runMenuAction(onRemove)}
                    >
                      <Trash size={17} aria-hidden="true" />
                      {deleteLabel}
                      <kbd aria-hidden="true">Delete</kbd>
                    </button>
                  )}
                  {series && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      aria-haspopup="dialog"
                      className="event-card-menu-delete"
                      data-action="destructive"
                      onClick={() =>
                        runMenuAction(() => {
                          setFutureDeletionError("");
                          setConfirmFutureDeletion(true);
                        })
                      }
                    >
                      <Trash size={17} aria-hidden="true" />
                      {deleteFollowingLabel}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          <IconButton
            showTooltip={false}
            className="task-card-close"
            aria-label={
              isTask ? t("Close task details") : t("Close event details")
            }
            onClick={() => {
              onClose();
              anchor?.focus({ preventScroll: true });
            }}
          >
            <X size={16} />
          </IconButton>
        </div>
      </header>
      {confirmFutureDeletion && (
        <Dialog
          title={isTask ? t("Delete all future occurrences?") : t("Delete all future events?")}
          onClose={() => setConfirmFutureDeletion(false)}
        >
          <div className="dialog-body">
            <p>
              {t(
                "Delete “{title}” on {date} and all later occurrences in this series.",
                { title: task.title, date: dateLabel },
              )}
            </p>
            <p className="small muted">
              {t("Undo is available until your next change or reload.")}
            </p>
            {futureDeletionError && (
              <p className="inline-error" role="alert">
                {t(futureDeletionError)}
              </p>
            )}
            <div className="dialog-actions">
              <button
                autoFocus
                type="button"
                className="secondary"
                onClick={() => setConfirmFutureDeletion(false)}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="primary danger-action"
                data-action="destructive"
                onClick={() => {
                  try {
                    onRemove("following");
                    setConfirmFutureDeletion(false);
                  } catch (caught) {
                    setFutureDeletionError(errorMessage(caught));
                  }
                }}
              >
                {deleteFollowingLabel}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {editing ? (
        <TaskEditor
          key={task.id}
          task={task}
          initialField={editing}
          properties={properties}
          repeat={series?.repeat ?? "none"}
          today={today}
          onClose={() => setEditing(null)}
          onSave={(edit) => {
            onSave(edit);
            setEditing(null);
          }}
        />
      ) : (
        <>
          <EventCardDetails
            task={task}
            dateLabel={dateLabel}
            repeat={series && t(eventRepeatLabel(series.repeat))}
            onEdit={task.status === "pending" ? setEditing : undefined}
          />
          {properties}
          {blocked && (
            <p className="task-card-hint task-card-prerequisites">
              {t("After:")}{" "}
              {task.dependsOn
                .map(
                  (key) => state.tasks.find((item) => item.id === key)?.title,
                )
                .join(", ")}
            </p>
          )}
          {task.status === "pending" && slot && slot.tasks.length > 1 && (
            <fieldset className="task-card-choices">
              <legend>{t("Choose one activity")}</legend>
              <div className="task-choice-grid">
                {slot.tasks.map((item) => (
                  <label key={item.id}>
                    <input
                      ref={
                        slot.chosen?.id === item.id ? selectedChoice : undefined
                      }
                      className="sr-only"
                      type="radio"
                      name={`task-card-${slot.id}`}
                      value={item.id}
                      checked={slot.chosen?.id === item.id}
                      disabled={cal.isBlocked(state, item)}
                      onChange={() => onChoice(item)}
                    />
                    <span>
                      <strong>{item.title}</strong>
                      <small>
                        {item.minutes} {t("min")}
                      </small>
                    </span>
                    <Check
                      className="task-choice-mark"
                      size={16}
                      aria-hidden="true"
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {isTask && (
            <div className="task-card-footer">
              <div className="task-card-actions">
                <button
                  ref={editButton}
                  className="task-card-secondary"
                  disabled={task.status !== "pending"}
                  onClick={() => setEditing("title")}
                >
                  {t("Edit")}
                </button>
                <button
                  className={
                    task.status === "done"
                      ? "task-card-secondary"
                      : "task-card-primary"
                  }
                  disabled={task.status !== "done" && !canComplete}
                  onClick={onToggleCompletion}
                >
                  {task.status === "done"
                    ? t("Mark as incomplete")
                    : t("Mark as complete")}
                </button>
              </div>
              {task.status === "pending" && task.date !== today && (
                <p className="task-card-hint">
                  {t("Available to complete on the scheduled day.")}
                </p>
              )}
            </div>
          )}
        </>
      )}
      {later.length > 0 && (
        <section className="task-card-later">
          <h3>{t("Later Steps (scheduled)")}</h3>
          {later.map((item) => (
            <button
              className="task-card-later-step"
              key={item.id}
              onClick={() => onTask(item)}
            >
              <Square size={15} weight="fill" aria-hidden="true" />
              <span>
                {item.title}
                <small>
                  {cal.dateLabel(
                    item.date,
                    { weekday: "short", day: "numeric", month: "short" },
                    state.settings.language,
                  )}{" "}
                  · {item.minutes} {t("min")}
                </small>
              </span>
              {cal.isBlocked(state, item) && (
                <LockSimple
                  size={15}
                  weight="fill"
                  aria-label={t("Prerequisite unfinished")}
                />
              )}
            </button>
          ))}
        </section>
      )}
    </section>
  );
}

function EventCardDetails({
  task,
  dateLabel,
  repeat,
  onEdit,
}: {
  task: Task;
  dateLabel: string;
  repeat?: string;
  onEdit?: (field: TaskField) => void;
}) {
  const t = useInterfaceText();
  const hours = Math.floor(task.minutes / 60);
  const minutes = task.minutes % 60;
  const duration = [
    hours ? t("{hours} h", { hours }) : "",
    minutes ? t("{minutes} min", { minutes }) : "",
  ]
    .filter(Boolean)
    .join(" ");
  function field(key: TaskField, label: string, value: string) {
    return onEdit ? (
      <button
        type="button"
        className="event-card-field"
        aria-label={t("Edit {detail} ({value})", { detail: label, value })}
        data-event-field={key}
        onClick={() => onEdit(key)}
      >
        {value}
      </button>
    ) : (
      <span>{value}</span>
    );
  }
  return (
    <>
      <EventCardTitle>
        <h2 aria-label={task.title}>
          {field(
            "title",
            task.goalId === null ? t("Event name") : t("Task name"),
            task.title,
          )}
        </h2>
      </EventCardTitle>
      <EventCardDate>
        {!task.allDay && (
          <div className="event-card-time">
            {field("start", t("Start time"), clockTime(task.start))}
            <span className="sr-only">{t("to")}</span>
            <ArrowRight size={15} aria-hidden="true" />
            {field("end", t("End time"), clockTime(task.start + task.minutes))}
            <span className="event-card-duration">{duration}</span>
          </div>
        )}
        <p className="task-card-date">{field("date", t("Date"), dateLabel)}</p>
        {(task.allDay || repeat) && (
          <p className="event-card-date-meta">
            {task.allDay && <span>{t("All day")}</span>}
            {repeat && <span>{repeat}</span>}
          </p>
        )}
      </EventCardDate>
    </>
  );
}

function EventCardProperties({
  task,
  groupName,
}: {
  task: Task;
  groupName: string;
}) {
  const t = useInterfaceText();
  const standalone = task.goalId === null;
  return (
    <dl className="event-card-properties">
      <div className="event-card-row">
        <dt>
          <CalendarDots size={17} aria-hidden="true" />
          {standalone ? t("Calendar") : t("Goal")}
        </dt>
        <dd className="event-card-calendar">
          <span aria-hidden="true" />
          {groupName}
        </dd>
      </div>
    </dl>
  );
}
