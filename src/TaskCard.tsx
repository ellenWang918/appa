import { useActionGuard } from "./ActionGuard";
import { IconButton } from "./ui";
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarBlank,
  CalendarDots,
  Copy,
  CopySimple,
  DotsThree,
  FileText,
  LockSimple,
  Square,
  Trash,
  X,
} from "@phosphor-icons/react";
import type { CalendarState, Task, TaskEdit } from "./types";
import { useInterfaceText } from "./InterfaceLanguage";
import { TaskEditor } from "./TaskEditor";
import type { TaskField } from "./TaskEditor";
import { clockTime } from "./calendar";
import * as cal from "./calendar";
import { useFloatingCard } from "./useFloatingCard";
import { eventRepeatLabel } from "./eventRepeat";

export function TaskCard({
  state,
  task,
  anchor,
  today,
  onClose,
  onSave,
  onToggleCompletion,
  onCopy,
  onDuplicate,
  onRemoveDate,
  onRemove,
  onTask,
  onChoice,
}: {
  state: CalendarState;
  task: Task;
  anchor: HTMLElement | null;
  today: string;
  onClose: () => void;
  onSave: (edit: TaskEdit) => void;
  onToggleCompletion: () => void;
  onCopy: (text: string) => void;
  onDuplicate: () => void;
  onRemoveDate: () => void;
  onRemove: () => void;
  onTask: (task: Task) => void;
  onChoice: (task: Task) => void;
}) {
  const t = useInterfaceText();
  const guard = useActionGuard();
  const { ref, position } = useFloatingCard(anchor);
  const editButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<TaskField | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuRoot = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const goal = cal.goalFor(state, task);
  const standalone = task.goalId === null;
  const calendar = cal.personalCalendarFor(state);
  const groupName = goal?.name ?? calendar?.name ?? t("Event");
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
  const deleteLabel = standalone
    ? series
      ? t("Delete this occurrence")
      : t("Delete event")
    : task.activityId
      ? t("Skip this occurrence")
      : t("Delete step");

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
    ref.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!editing) editButton.current?.focus({ preventScroll: true });
  }, [editing]);
  useEffect(() => {
    if (menuOpen)
      menu.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [menuOpen]);
  useEffect(() => {
    function onPointer(event: PointerEvent) {
      if (guard.confirming()) return;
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
      if (guard.confirming()) return;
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
  }, [anchor, onClose, editing, menuOpen]);

  const properties = <EventCardProperties task={task} groupName={groupName} />;
  return (
    <section
      ref={ref}
      className="task-card"
      data-goal-color={goal?.color ?? calendar?.color}
      role="region"
      aria-label={standalone ? t("Event details") : t("Task details")}
      tabIndex={-1}
      style={position}
      onKeyDown={(event) => {
        if (
          editing ||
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
        {standalone ? t("Event") : t("Task")}
        <div className="event-card-header-actions">
          {!editing && (
            <div className="event-card-menu-root" ref={menuRoot}>
              <IconButton
                buttonRef={menuTrigger}
                className="event-card-menu-trigger"
                aria-label={standalone ? t("Event options") : t("Task options")}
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
                  aria-label={
                    standalone ? t("Event options") : t("Task options")
                  }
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
                  {standalone && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className="event-card-menu-section"
                      onClick={() => runMenuAction(onRemoveDate)}
                    >
                      <X size={17} aria-hidden="true" />
                      {t("Remove date")}
                    </button>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      aria-keyshortcuts="Delete"
                      className="event-card-menu-section event-card-menu-delete"
                      onClick={() => runMenuAction(onRemove)}
                    >
                      <Trash size={17} aria-hidden="true" />
                      {deleteLabel}
                      <kbd aria-hidden="true">Delete</kbd>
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
              standalone ? t("Close event details") : t("Close task details")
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
              {slot.tasks.map((item) => (
                <label key={item.id}>
                  <input
                    type="radio"
                    name={`task-card-${slot.id}`}
                    checked={slot.chosen?.id === item.id}
                    disabled={cal.isBlocked(state, item)}
                    onChange={() => onChoice(item)}
                  />
                  <span>
                    {item.title}
                    <small>
                      {item.minutes} {t("min")}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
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
      <div className="event-card-title event-card-row">
        <FileText size={17} aria-hidden="true" />
        <h2 aria-label={task.title}>
          {field(
            "title",
            task.goalId === null ? t("Event name") : t("Task name"),
            task.title,
          )}
        </h2>
      </div>
      <section className="event-card-date" aria-label={t("Date")}>
        <div className="event-card-row">
          <CalendarBlank size={17} aria-hidden="true" />
          <h3>{t("Date")}</h3>
        </div>
        <div className="event-card-date-values">
          {!task.allDay && (
            <div className="event-card-time">
              {field("start", t("Start time"), clockTime(task.start))}
              <span className="sr-only">{t("to")}</span>
              <ArrowRight size={15} aria-hidden="true" />
              {field(
                "end",
                t("End time"),
                clockTime(task.start + task.minutes),
              )}
              <span className="event-card-duration">{duration}</span>
            </div>
          )}
          <p className="task-card-date">
            {field("date", t("Date"), dateLabel)}
          </p>
          {(task.allDay || repeat) && (
            <p className="event-card-date-meta">
              {task.allDay && <span>{t("All day")}</span>}
              {repeat && <span>{repeat}</span>}
            </p>
          )}
        </div>
      </section>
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
