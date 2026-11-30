import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { clockTime, dateLabel, isWeekend } from "../../calendar";
import { layoutTimelineEvents } from "../../timelineLayout";
import type { CalendarState, RecoveryChange } from "../../types";
import { Dialog } from "../ui/Primitives";
import { useInterfaceText } from "../workspace/InterfaceLanguage";

const hourHeight = 60;
type ReviewSlot = { change: RecoveryChange; start: number; duration: number };
type ReviewDays = Map<string, ReviewSlot[]>;

export function RecoveryDialog({
  recovery,
  language,
  onClose,
  onUndo,
}: {
  recovery: NonNullable<CalendarState["recovery"]>;
  language: string;
  onClose: () => void;
  onUndo?: () => void;
}) {
  const t = useInterfaceText();
  const calendarRef = useRef<HTMLDivElement>(null);
  const before: ReviewDays = new Map();
  const after: ReviewDays = new Map();
  let firstMinute = 1440;
  let lastMinute = 0;
  let showYear = false;

  function addSlot(
    days: ReviewDays,
    date: string,
    start: number,
    change: RecoveryChange,
  ) {
    if (!days.has(date)) days.set(date, []);
    days.get(date)!.push({ change, start, duration: change.minutes });
    firstMinute = Math.min(firstMinute, start);
    lastMinute = Math.max(lastMinute, start + change.minutes);
    showYear ||= date.slice(0, 4) !== recovery.date.slice(0, 4);
  }

  for (const change of recovery.changes) {
    addSlot(before, change.from, change.fromStart, change);
    if (change.status !== "consolidated")
      addSlot(after, change.to, change.toStart, change);
  }

  const firstHour = Math.floor(firstMinute / 60);
  const hourCount = Math.ceil(lastMinute / 60) - firstHour;
  const hours = Array.from(
    { length: hourCount + 1 },
    (_, i) => (firstHour + i) * 60,
  );
  const formatDate = (date: string) =>
    dateLabel(
      date,
      {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: showYear ? "numeric" : undefined,
      },
      language,
    );

  return (
    <Dialog
      title={t("Review change")}
      className="recovery-dialog"
      onClose={onClose}
    >
      <div className="dialog-body">
        {hours.length > 0 && (
          <div
            className="recovery-calendar-scroll"
            role="region"
            aria-label={t("Calendar comparison")}
            tabIndex={0}
          >
            <div
              className="recovery-calendar"
              ref={calendarRef}
              style={
                {
                  "--recovery-timeline-height": `${hourCount * hourHeight}px`,
                  "--recovery-before-days": before.size,
                  "--recovery-after-days": Math.max(1, after.size),
                  "--recovery-before-track": `${before.size}fr`,
                  "--recovery-after-track": `${Math.max(1, after.size)}fr`,
                } as CSSProperties
              }
            >
              <div
                className="time-gutter recovery-time-gutter"
                aria-hidden="true"
              >
                {hours.map((minute, i) => (
                  <span key={minute} style={{ top: i * hourHeight }}>
                    {clockTime(minute)}
                  </span>
                ))}
              </div>
              <RecoveryPanel
                side="before"
                label={t("Before")}
                days={before}
                hours={hours}
                formatDate={formatDate}
              />
              <RecoveryPanel
                side="after"
                label={t("After")}
                days={after}
                hours={hours}
                formatDate={formatDate}
              />
              <RecoveryArrows
                calendarRef={calendarRef}
                changes={recovery.changes}
              />
            </div>
          </div>
        )}
        {recovery.choices > 0 && (
          <p className="muted recovery-choice-note">
            {recovery.choices === 1
              ? t("1 shared slot needs a choice.")
              : t("{count} shared slots need a choice.", {
                  count: recovery.choices,
                })}
          </p>
        )}
      </div>
      {onUndo && (
        <footer className="dialog-actions">
          <button className="secondary" onClick={onUndo}>
            {t("Undo the change")}
          </button>
        </footer>
      )}
    </Dialog>
  );
}

function RecoveryPanel({
  side,
  label,
  days,
  hours,
  formatDate,
}: {
  side: "before" | "after";
  label: string;
  days: ReviewDays;
  hours: number[];
  formatDate: (date: string) => string;
}) {
  const t = useInterfaceText();
  const id = useId();
  const columns: [string, ReviewSlot[]][] = days.size
    ? [...days].sort(([a], [b]) => a.localeCompare(b))
    : [["", []]];
  const pixelsPerMinute = hourHeight / 60;

  return (
    <section
      className="recovery-panel"
      data-recovery-side={side}
      aria-labelledby={id}
    >
      <h3 className="recovery-panel-label" id={id}>
        {label}
      </h3>
      <div
        className="recovery-panel-days"
        style={{ "--recovery-days": columns.length } as CSSProperties}
      >
        {columns.map(([date, slots]) => (
          <section
            className="recovery-day"
            aria-labelledby={`${id}-${date}`}
            key={date}
          >
            <div className="recovery-date" id={`${id}-${date}`}>
              {date ? (
                <time dateTime={date}>{formatDate(date)}</time>
              ) : (
                t("Missed repeats consolidated")
              )}
            </div>
            <div
              className={`day-column${date && isWeekend(date) ? " is-weekend" : ""}`}
            >
              {hours.map((minute, i) => (
                <div
                  key={minute}
                  className="grid-line"
                  style={{ top: i * hourHeight }}
                />
              ))}
              {layoutTimelineEvents(
                slots.sort((a, b) => a.start - b.start),
                pixelsPerMinute,
              ).map(({ slot, height, lane, laneCount }) => {
                const range = `${clockTime(slot.start)}–${clockTime(slot.start + slot.duration)}`;
                const compact = height < 36;
                const detail =
                  slot.change.status === "consolidated"
                    ? `${range} · ${t("Consolidated missed repeat")}`
                    : range;
                return (
                  <div
                    key={slot.change.id}
                    className="timeline-event recovery-task-slot"
                    data-recovery-task={slot.change.id}
                    style={
                      {
                        top: (slot.start - hours[0]) * pixelsPerMinute + 1,
                        height,
                        "--event-lane-start": `${(lane / laneCount) * 100}%`,
                        "--event-lane-end": `${((laneCount - lane - 1) / laneCount) * 100}%`,
                      } as CSSProperties
                    }
                  >
                    <div
                      className="calendar-event"
                      data-goal-color={slot.change.color}
                      data-entry-type={slot.change.entryType}
                      title={`${slot.change.title} · ${detail}`}
                    >
                      <strong>
                        <span className="event-title">{slot.change.title}</span>
                        {compact && (
                          <span className="event-start" aria-hidden="true">
                            {clockTime(slot.start)}
                          </span>
                        )}
                      </strong>
                      <span className={compact ? "sr-only" : "event-minutes"}>
                        {detail}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

function RecoveryArrows({
  calendarRef,
  changes,
}: {
  calendarRef: RefObject<HTMLDivElement | null>;
  changes: readonly RecoveryChange[];
}) {
  const markerId = useId();
  const [arrows, setArrows] = useState<{ id: string; path: string }[]>([]);

  useEffect(() => {
    const calendar = calendarRef.current;
    if (!calendar) return;
    const slotsFor = (side: "before" | "after") =>
      new Map(
        Array.from(
          calendar.querySelectorAll<HTMLElement>(
            `[data-recovery-side="${side}"] [data-recovery-task]`,
          ),
          (slot) => [slot.dataset.recoveryTask, slot],
        ),
      );
    const before = slotsFor("before");
    const after = slotsFor("after");

    const measure = () => {
      const bounds = calendar.getBoundingClientRect();
      if (!bounds.width) return;
      setArrows(
        changes.flatMap(({ id }) => {
          const source = before.get(id)?.getBoundingClientRect();
          const target = after.get(id)?.getBoundingClientRect();
          if (!source || !target) return [];
          const startX = source.right - bounds.left;
          const startY = source.top + source.height / 2 - bounds.top;
          const endX = target.left - bounds.left - 2;
          const endY = target.top + target.height / 2 - bounds.top;
          const midX = (startX + endX) / 2;
          return [
            {
              id,
              path: `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`,
            },
          ];
        }),
      );
    };

    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(calendar);
    calendar
      .querySelectorAll(".recovery-day")
      .forEach((column) => resize.observe(column));
    return () => resize.disconnect();
  }, [calendarRef, changes]);

  if (!arrows.length) return null;
  return (
    <svg className="recovery-arrows" aria-hidden="true">
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 8 8"
          markerWidth="8"
          markerHeight="8"
          markerUnits="userSpaceOnUse"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M 1 1 L 7 4 L 1 7" />
        </marker>
      </defs>
      {arrows.map((arrow) => (
        <path key={arrow.id} d={arrow.path} markerEnd={`url(#${markerId})`} />
      ))}
    </svg>
  );
}
