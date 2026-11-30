import type {
  CalendarState,
  EventDeletionScope,
  EventRepeat,
  EventSeries,
  Goal,
  GoalColor,
  GoalEdit,
  GoalTaskTime,
  Plan,
  PlannerDraft,
  RecoveryChange,
  ScheduleOptions,
  Settings,
  Slot,
  Task,
  TaskEdit,
  CalendarMove,
  Todo,
  TodoMutation,
  UnscheduledGoalTask,
  PersonalCalendar,
  SavedCalendar,
} from "./types.js";
import {
  DEFAULT_CALENDAR_PREFERENCES,
  INTERFACE_LANGUAGES,
  isHolidayCalendar,
} from "./calendarPreferences.js";
import {
  eventForSeriesDate,
  eventOccurrenceDates,
  isEventOccurrence,
  isEventRepeat,
  seriesCanShareDate,
  virtualEventForId,
} from "./eventRepeat.js";
import {
  slotsFor,
  allDaySlotsFor,
  createCalendarQueries,
} from "./calendarQueries.js";
export {
  slotsFor,
  allDaySlotsFor,
  plannedMinutesFor,
} from "./calendarQueries.js";

import { COLORS } from "./goalPalette.js";
export { COLORS } from "./goalPalette.js";
export const PERSONAL_CALENDAR_ID = "personal-calendar";
export function personalCalendarFor(state: CalendarState) {
  return state.personalCalendar === undefined
    ? { name: "Personal tasks", color: "slate" as GoalColor, visible: true }
    : state.personalCalendar;
}
export function personalCalendars(state: CalendarState): SavedCalendar[] {
  const personal = personalCalendarFor(state);
  return personal
    ? [{ id: PERSONAL_CALENDAR_ID, ...personal }, ...(state.additionalCalendars ?? [])]
    : state.additionalCalendars ?? [];
}
export function calendarForEvent(
  state: CalendarState,
  event: { calendarId?: string },
): PersonalCalendar | null | undefined {
  return event.calendarId === undefined || event.calendarId === PERSONAL_CALENDAR_ID
    ? personalCalendarFor(state)
    : state.additionalCalendars?.find((group) => group.id === event.calendarId);
}
export function defaultCalendarId(state: CalendarState) {
  return personalCalendarFor(state)
    ? PERSONAL_CALENDAR_ID
    : state.additionalCalendars?.[0]?.id ?? PERSONAL_CALENDAR_ID;
}
export function availableGroupColours(state: CalendarState) {
  const used = new Set([
    ...state.goals.map((goal) => goal.color),
    ...personalCalendars(state).map((group) => group.color),
  ]);
  return COLORS.filter((color) => !used.has(color));
}
function unusedGroupColour(state: CalendarState, preferred?: GoalColor) {
  const available = availableGroupColours(state);
  if (preferred && available.includes(preferred)) return preferred;
  const colour = available[0];
  if (!colour)
    throw new Error(
      "All colours are in use. Free a colour before creating another goal or calendar.",
    );
  return colour;
}
export function createPersonalCalendar(
  state: CalendarState,
  name: string,
  color = unusedGroupColour(state, "slate"),
) {
  if (!name.trim() || name.trim().length > 120)
    throw new Error("Enter a calendar name of 1–120 characters.");
  if (!availableGroupColours(state).includes(color))
    throw new Error("Choose a colour that is not already in use.");
  const group = { name: name.trim(), color, visible: true };
  const next = personalCalendars(state).length
    ? { ...state, additionalCalendars: [...(state.additionalCalendars ?? []), { id: id(), ...group }] }
    : { ...state, personalCalendar: group };
  return commit(state, next, "Calendar created");
}
export function editPersonalCalendar(
  state: CalendarState,
  name: string,
  color: GoalColor,
  calendarId = PERSONAL_CALENDAR_ID,
) {
  const group = calendarForEvent(state, { calendarId });
  if (!group) throw new Error("This calendar is no longer available.");
  if (!name.trim() || name.trim().length > 120)
    throw new Error("Enter a calendar name of 1–120 characters.");
  if (!COLORS.includes(color))
    throw new Error("Choose a valid calendar colour.");
  const next = copy(state);
  if (calendarId === PERSONAL_CALENDAR_ID)
    next.personalCalendar = { ...group, name: name.trim(), color };
  else
    next.additionalCalendars = next.additionalCalendars?.map((item) =>
      item.id === calendarId ? { ...item, name: name.trim(), color } : item,
    );
  return commit(state, next, "Calendar updated");
}
export function togglePersonalCalendar(state: CalendarState, calendarId = PERSONAL_CALENDAR_ID) {
  const group = calendarForEvent(state, { calendarId });
  if (!group) return state;
  if (calendarId !== PERSONAL_CALENDAR_ID)
    return {
      ...state,
      additionalCalendars: state.additionalCalendars?.map((item) =>
        item.id === calendarId ? { ...item, visible: !item.visible } : item,
      ),
    };
  return { ...state, personalCalendar: { ...group, visible: !group.visible } };
}
export function revealEventCalendar(state: CalendarState, event: { calendarId?: string }) {
  return calendarForEvent(state, event)?.visible === false
    ? togglePersonalCalendar(state, event.calendarId)
    : state;
}
export function toggleGoalVisibility(state: CalendarState, goalId: string) {
  if (!state.goals.some((goal) => goal.id === goalId)) return state;
  return {
    ...state,
    goals: state.goals.map((goal) =>
      goal.id === goalId ? { ...goal, visible: goal.visible === false } : goal,
    ),
  };
}
export function editGoalCalendar(
  state: CalendarState,
  goalId: string,
  name: string,
  color: GoalColor,
) {
  if (!state.goals.some((goal) => goal.id === goalId))
    throw new Error("This goal is no longer available.");
  if (!name.trim() || name.trim().length > 120)
    throw new Error("Enter a goal name of 1–120 characters.");
  if (!COLORS.includes(color)) throw new Error("Choose a valid goal colour.");
  const next = copy(state);
  const goal = next.goals.find((goal) => goal.id === goalId)!;
  goal.name = name.trim();
  goal.color = color;
  return commit(state, next, "Goal updated");
}
export function deletePersonalCalendar(state: CalendarState, calendarId = PERSONAL_CALENDAR_ID) {
  const next = copy(state);
  const belongs = (task: Task) =>
    task.goalId === null && (task.calendarId ?? PERSONAL_CALENDAR_ID) === calendarId;
  const ids = new Set(
    next.tasks.filter(belongs).map((task) => task.id),
  );
  next.tasks = next.tasks.filter((task) => !belongs(task));
  next.eventSeries = (next.eventSeries ?? []).filter(
    (series) => (series.calendarId ?? PERSONAL_CALENDAR_ID) !== calendarId,
  );
  if (calendarId === PERSONAL_CALENDAR_ID) next.personalCalendar = null;
  else next.additionalCalendars = next.additionalCalendars?.filter((group) => group.id !== calendarId);
  for (const [key, value] of Object.entries(next.choices))
    if (ids.has(value)) delete next.choices[key];
  return commit(state, next, "Calendar deleted");
}
export function calendarDisplayState(state: CalendarState): CalendarState {
  const hiddenCalendars = new Set(personalCalendars(state).filter((group) => !group.visible).map((group) => group.id));
  const hiddenGoals = new Set(
    state.goals.filter((goal) => goal.visible === false).map((goal) => goal.id),
  );
  if (!hiddenCalendars.size && !hiddenGoals.size) return state;
  return {
    ...state,
    goals: state.goals.filter((goal) => !hiddenGoals.has(goal.id)),
    tasks: state.tasks.filter((task) =>
      task.goalId === null
        ? !hiddenCalendars.has(task.calendarId ?? PERSONAL_CALENDAR_ID)
        : !hiddenGoals.has(task.goalId),
    ),
    ...(hiddenCalendars.size && state.eventSeries
      ? { eventSeries: state.eventSeries.filter((series) => !hiddenCalendars.has(series.calendarId ?? PERSONAL_CALENDAR_ID)) }
      : {}),
  };
}
export const availableHours = (settings: Settings) =>
  settings.useAvailableTime === false
    ? { start: 0, end: 1440 }
    : { start: settings.start, end: settings.end };
export const id = () => globalThis.crypto.randomUUID();
export const copy = <T>(value: T): T => structuredClone(value);
export function localDate(timeZone = "Australia/Brisbane", now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key)!.value)
    .join("-");
}
export function localMinute(timeZone = "Australia/Brisbane", now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return (
    Number(parts.find((p) => p.type === "hour")!.value) * 60 +
    Number(parts.find((p) => p.type === "minute")!.value)
  );
}
export const addDays = (date: string, count: number) =>
  new Date(Date.parse(date + "T12:00:00Z") + count * 86400000)
    .toISOString()
    .slice(0, 10);
export function weekStart(date: string, startsOn = 1) {
  return addDays(
    date,
    -((new Date(date + "T12:00:00Z").getUTCDay() - startsOn + 7) % 7),
  );
}
export function isWeekend(date: string) {
  return [0, 6].includes(new Date(date + "T12:00:00Z").getUTCDay());
}
export const dateLabel = (
  date: string,
  options: Intl.DateTimeFormatOptions = {},
  language = "en-AU",
) =>
  new Intl.DateTimeFormat(language, { timeZone: "UTC", ...options }).format(
    new Date(date + "T12:00:00Z"),
  );
export const clockTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export function timeLabel(minute: number) {
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}
export function seed(today = localDate()): CalendarState {
  return {
    version: 1,
    revision: 0,
    sample: true,
    lastRecoveryDay: today,
    draft: null,
    undo: null,
    recovery: null,
    settings: {
      ...DEFAULT_CALENDAR_PREFERENCES,
      useAvailableTime: true,
      start: 1080,
      end: 1260,
      timezone: "Australia/Brisbane",
    },
    goals: [
      {
        id: "portfolio",
        name: "Launch portfolio",
        color: "indigo",
        status: "active",
        recurrence: null,
      },
      {
        id: "move",
        name: "Move more",
        color: "teal",
        status: "active",
        recurrence: {
          perWeek: 1,
          anchor: today,
          templates: [{ title: "Stretch", minutes: 25 }],
        },
      },
      {
        id: "japanese",
        name: "Learn Japanese",
        color: "amber",
        status: "later",
        recurrence: null,
      },
    ],
    choices: {},
    tasks: [
      {
        id: "outline",
        goalId: "portfolio",
        title: "List three projects",
        minutes: 20,
        date: today,
        start: 1080,
        slotId: "outline-slot",
        dependsOn: [],
        status: "pending",
      },
      {
        id: "draft",
        goalId: "portfolio",
        title: "Draft a case study",
        minutes: 25,
        date: addDays(today, 1),
        start: 1080,
        slotId: "draft-slot",
        dependsOn: ["outline"],
        status: "pending",
      },
      {
        id: "review",
        goalId: "portfolio",
        title: "Review the draft",
        minutes: 15,
        date: addDays(today, 2),
        start: 1080,
        slotId: "review-slot",
        dependsOn: ["draft"],
        status: "pending",
      },
      {
        id: "walk",
        goalId: "move",
        title: "Walk",
        minutes: 15,
        date: today,
        start: 1110,
        slotId: "move-slot",
        dependsOn: [],
        status: "pending",
        activityId: "move",
        occurrenceKey: addDays(today, -1),
      },
      {
        id: "stretch",
        goalId: "move",
        title: "Stretch",
        minutes: 25,
        date: today,
        start: 1110,
        slotId: "move-slot",
        dependsOn: [],
        status: "pending",
        activityId: "move",
        occurrenceKey: today,
      },
    ],
  };
}
export function blank(today = localDate()): CalendarState {
  return { ...seed(today), sample: false, goals: [], tasks: [] };
}
export const isBlocked = (state: CalendarState, task: Task) =>
  task.dependsOn.some(
    (taskId) => state.tasks.find((t) => t.id === taskId)?.status !== "done",
  );
export const goalFor = (state: CalendarState, task: Pick<Task, "goalId">) =>
  state.goals.find((g) => g.id === task.goalId);
export function isCalendarTask(task: Task) {
  return task.goalId !== null || task.scheduledTodo === true;
}

export function slotGoalColor(state: CalendarState, slot: Slot) {
  if (slot.tasks[0]?.goalId === null)
    return calendarForEvent(state, slot.tasks[0])?.color;
  if (slot.chosen) return goalFor(state, slot.chosen)?.color;
  const goalId = slot.tasks[0]?.goalId;
  if (goalId == null || slot.tasks.some((task) => task.goalId !== goalId))
    return undefined;
  return goalFor(state, slot.tasks[0])?.color;
}
function fits(
  state: CalendarState,
  date: string,
  start: number,
  minutes: number,
  ignoreId: string | null = null,
) {
  const slots = slotsFor(state, date, ignoreId);
  const hours = availableHours(state.settings);
  return (
    start >= hours.start &&
    start + minutes <= hours.end &&
    slots.every(
      (s) => start + minutes <= s.start || start >= s.start + s.duration,
    )
  );
}
export function prerequisiteEnd(
  state: CalendarState,
  task: Pick<Task, "goalId" | "dependsOn">,
): GoalTaskTime | null | undefined {
  let latest: GoalTaskTime | null = null;
  for (const key of task.dependsOn) {
    const before = state.tasks.find((candidate) => candidate.id === key);
    if (before?.status === "done") continue;
    if (before?.status !== "pending") return undefined;
    const end = goalFor(state, task)?.scheduleStepsIndividually
      ? { date: before.date, start: before.start + before.minutes }
      : { date: addDays(before.date, 1), start: 0 };
    if (
      !latest ||
      end.date > latest.date ||
      (end.date === latest.date && end.start > latest.start)
    )
      latest = end;
  }
  return latest;
}

export function followsPrerequisites(
  state: CalendarState,
  task: Pick<Task, "goalId" | "dependsOn">,
  time: GoalTaskTime,
) {
  const end = prerequisiteEnd(state, task);
  return (
    end === null ||
    (end !== undefined &&
      (time.date > end.date ||
        (time.date === end.date && time.start >= end.start)))
  );
}

export function suggestGoalTaskTime(
  state: CalendarState,
  minutes: number,
  today: string,
  minute: number,
): GoalTaskTime | undefined {
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60) return;
  const hours = availableHours(state.settings);
  const queries = createCalendarQueries(state);
  for (let offset = 0; offset < 7; offset++) {
    const date = addDays(today, offset);
    const slots = queries.slotsFor(date);
    let start = Math.max(
      hours.start,
      offset === 0 ? Math.ceil(minute / 5) * 5 : 0,
    );
    for (const slot of slots) {
      if (start + minutes <= slot.start) break;
      if (start < slot.start + slot.duration)
        start = Math.ceil((slot.start + slot.duration) / 5) * 5;
    }
    if (start + minutes <= hours.end) return { date, start };
  }
}

export function validateGoalTaskPlacement(
  state: CalendarState,
  taskId: string,
  time: GoalTaskTime,
  today: string,
  minute: number,
) {
  const task = state.unscheduledGoalTasks?.find((item) => item.id === taskId);
  if (!task || goalFor(state, task)?.status !== "active")
    throw new Error("This goal step is no longer available to schedule.");
  if (
    !validDate(time.date) ||
    !Number.isInteger(time.start) ||
    time.date < today ||
    (time.date === today && time.start < minute)
  )
    throw new Error("Choose a time that hasn’t passed.");
  if (!followsPrerequisites(state, task, time))
    throw new Error("Schedule this task after its unfinished prerequisites.");
  const hours = availableHours(state.settings);
  if (time.start < hours.start || time.start + task.minutes > hours.end)
    throw new Error("Choose a time within your available hours.");
  if (!fits(state, time.date, time.start, task.minutes))
    throw new Error(
      "This time overlaps another task or event. Choose a free time.",
    );
  return task;
}

function bookGoalTask(
  state: CalendarState,
  taskId: string,
  time: GoalTaskTime,
  today: string,
  minute: number,
) {
  const { suggestion: _suggestion, ...task } = validateGoalTaskPlacement(
    state,
    taskId,
    time,
    today,
    minute,
  );
  state.unscheduledGoalTasks = state.unscheduledGoalTasks?.filter(
    (item) => item.id !== taskId,
  );
  state.tasks.push({
    ...task,
    date: time.date,
    start: time.start,
    status: "pending",
    slotId: id(),
  });
  const goal = goalFor(state, task);
  if (goal?.visible === false) goal.visible = true;
}

export function scheduleGoalTask(
  state: CalendarState,
  taskId: string,
  time: GoalTaskTime,
  today = localDate(state.settings.timezone),
  minute = localMinute(state.settings.timezone),
) {
  const next = copy(state);
  bookGoalTask(next, taskId, time, today, minute);
  return commit(state, next, "Goal step scheduled");
}

export function goalTaskSuggestion(
  state: CalendarState,
  task: UnscheduledGoalTask,
  today: string,
  minute: number,
) {
  const time = task.suggestion;
  if (
    !time ||
    task.dependsOn.some(
      (key) =>
        state.tasks.find((candidate) => candidate.id === key)?.status !==
        "done",
    )
  )
    return;
  try {
    validateGoalTaskPlacement(state, task.id, time, today, minute);
    return time;
  } catch {
    return undefined;
  }
}

function suggestNextGoalTask(
  state: CalendarState,
  goalId: string,
  today: string,
  minute: number,
) {
  const steps = state.unscheduledGoalTasks?.filter(
    (task) => task.goalId === goalId,
  );
  if (!steps?.length) return;
  const ready = steps.find((task) =>
    task.dependsOn.every((key) =>
      state.tasks.some(
        (candidate) => candidate.id === key && candidate.status === "done",
      ),
    ),
  );
  const current = steps.find((task) =>
    goalTaskSuggestion(state, task, today, minute),
  );
  if (current === ready && current) return;
  for (const task of steps) delete task.suggestion;
  if (!ready) return;
  const time = suggestGoalTaskTime(state, ready.minutes, today, minute);
  if (time) ready.suggestion = time;
}

function place(
  state: CalendarState,
  task: Task,
  date: string,
  {
    conflict = false,
    earliest = availableHours(state.settings).start,
  }: { conflict?: boolean; earliest?: number } = {},
) {
  const duration = task.minutes;
  const hours = availableHours(state.settings);
  const now =
    state.settings.useAvailableTime === false
      ? {
          date: localDate(state.settings.timezone),
          minute: Math.ceil(localMinute(state.settings.timezone) / 5) * 5,
        }
      : null;
  if (duration > hours.end - hours.start)
    throw new Error(
      `“${task.title}” is longer than your available hours. Edit its duration first.`,
    );
  for (let day = 0; day < 730; day++) {
    const target = addDays(date, day),
      first =
        day === 0
          ? Math.max(
              earliest,
              hours.start,
              now?.date === target ? now.minute : 0,
            )
          : Math.max(hours.start, now?.date === target ? now.minute : 0);
    const existing = slotsFor(state, target, task.id);
    if (conflict && task.activityId) {
      const related = existing.find(
        (s) =>
          !s.done &&
          !s.chosen &&
          s.start >= first &&
          s.tasks.some((t) => t.activityId === task.activityId),
      );
      if (related) {
        const longest = Math.max(
          duration,
          ...related.tasks.map((t) => t.minutes),
        );
        if (
          related.start + longest <= hours.end &&
          existing.every(
            (s) =>
              s.id === related.id ||
              related.start + longest <= s.start ||
              related.start >= s.start + s.duration,
          )
        ) {
          delete state.choices[`${target}/${related.id}`];
          Object.assign(task, {
            date: target,
            start: related.start,
            slotId: related.id,
          });
          return;
        }
      }
    }
    for (let start = first; start + duration <= hours.end; start += 5) {
      if (fits(state, target, start, duration, task.id)) {
        Object.assign(task, { date: target, start, slotId: id() });
        return;
      }
    }
    if (conflict && day === 0) {
      const pending = existing.filter(
        (s) => !s.done && !s.chosen && s.start >= first,
      );
      for (let begin = 0; begin < pending.length; begin++)
        for (let end = begin; end < pending.length; end++) {
          const group = pending.slice(begin, end + 1),
            longest = Math.max(
              duration,
              ...group.flatMap((s) => s.tasks.map((t) => t.minutes)),
            );
          const start = group[0].start,
            keys = new Set(group.map((s) => s.id));
          if (
            start + longest > hours.end ||
            existing.some(
              (s) =>
                !keys.has(s.id) &&
                start < s.start + s.duration &&
                start + longest > s.start,
            )
          )
            continue;
          const slotId = group[0].id;
          for (const slot of group) {
            delete state.choices[`${target}/${slot.id}`];
            for (const member of slot.tasks)
              Object.assign(member, { slotId, start });
          }
          Object.assign(task, { date: target, start, slotId });
          return;
        }
    }
  }
  throw new Error("No feasible date was found. Review your available hours.");
}
function moveDependents(state: CalendarState) {
  if (!state.tasks.length) return;
  for (let pass = 0; pass < state.tasks.length; pass++) {
    let changed = false;
    for (const task of state.tasks.filter(
      (t) => t.status === "pending" && goalFor(state, t)?.status === "active",
    )) {
      const end = prerequisiteEnd(state, task);
      if (
        end &&
        (task.date < end.date ||
          (task.date === end.date && task.start < end.start))
      ) {
        place(state, task, end.date, { earliest: end.start });
        changed = true;
      }
    }
    if (!changed) return;
  }
  throw new Error("Task dependencies could not be scheduled.");
}
function snapshot(state: CalendarState) {
  const result = copy(state);
  result.undo = null;
  return result;
}
export function taskFor(state: CalendarState, taskId: string) {
  return (
    state.tasks.find((task) => task.id === taskId) ??
    virtualEventForId(state, taskId)
  );
}
function materializeTask(state: CalendarState, taskId: string) {
  const task = taskFor(state, taskId);
  if (task && !state.tasks.some((item) => item.id === taskId))
    state.tasks.push(task);
  return task;
}
function commit(before: CalendarState, after: CalendarState, label: string) {
  if (label !== "Recovery") after.recovery = null;
  after.revision = before.revision + 1;
  after.undo = { label, before: snapshot(before), revision: after.revision };
  return after;
}
export function applyCalendarMoves(
  state: CalendarState,
  moves: CalendarMove[],
  today = localDate(state.settings.timezone),
) {
  if (
    !moves.length ||
    moves.length > 100 ||
    new Set(moves.map((move) => move.id)).size !== moves.length
  )
    throw new Error("Choose 1–100 distinct calendar entries to move.");
  const next = copy(state);
  for (const move of moves) {
    const task = materializeTask(next, move.id);
    if (
      !task ||
      task.status !== "pending" ||
      (task.goalId !== null && goalFor(next, task)?.status !== "active")
    )
      throw new Error("Only pending calendar entries can be moved.");
    if (
      task.date !== move.fromDate ||
      task.start !== move.fromStart ||
      task.minutes !== move.minutes ||
      !!task.allDay !== move.allDay
    )
      throw new Error("The calendar changed. Ask appa for a fresh proposal.");
    if (
      !validDate(move.toDate) ||
      move.toDate < today ||
      !Number.isInteger(move.toStart) ||
      move.toStart < 0 ||
      move.toStart + task.minutes > 1440 ||
      (task.allDay && move.toStart !== 0)
    )
      throw new Error("Choose a valid future date and time for each entry.");
    if (
      task.goalId !== null &&
      (move.toStart < availableHours(next.settings).start ||
        move.toStart + task.minutes > availableHours(next.settings).end)
    )
      throw new Error("Goal tasks must stay within your available hours.");
    for (const [key, id] of Object.entries(next.choices))
      if (id === task.id) delete next.choices[key];
    task.date = move.toDate;
    task.start = move.toStart;
    task.slotId = id();
  }
  for (const task of next.tasks.filter((item) =>
    item.status === "pending" && goalFor(next, item)?.status === "active",
  )) {
    if (!followsPrerequisites(next, task, task))
      throw new Error(
        "Schedule dependent steps after their unfinished prerequisites. Include the dependent steps or choose another time.",
      );
  }
  validateBackup(next, today);
  return commit(state, next, "Calendar replanned");
}
export function editTask(
  state: CalendarState,
  taskId: string,
  edit: TaskEdit,
  today = localDate(state.settings.timezone),
) {
  return applyTaskEdit(state, taskId, edit, today);
}

// Timeline previews change only timing. Share every edit validation rule without
// cloning lifetime history or allocating an Undo snapshot for each pointer move.
export function validateTaskMove(
  state: CalendarState,
  taskId: string,
  date: string,
  start: number,
  minutes: number,
  today: string,
) {
  const task = taskFor(state, taskId);
  if (!task || task.allDay) throw new Error("Only timed tasks can be moved.");
  applyTaskEdit(
    state,
    taskId,
    { title: task.title, date, start, minutes },
    today,
    true,
  );
}

function applyTaskEdit(
  state: CalendarState,
  taskId: string,
  edit: TaskEdit,
  today: string,
  preview = false,
) {
  const next = preview
    ? {
        ...state,
        tasks: state.tasks.map((task) =>
          task.id === taskId ? { ...task } : task,
        ),
        choices: { ...state.choices },
      }
    : copy(state);
  const task = materializeTask(next, taskId);
  if (
    !task ||
    task.status !== "pending" ||
    (task.goalId !== null && goalFor(next, task)?.status !== "active")
  )
    throw new Error("Only pending tasks in active goals can be edited.");
  if (task.goalId === null) {
    const series = next.eventSeries?.find(
      (item) => item.id === task.eventSeriesId,
    );
    const repeat = edit.repeat ?? series?.repeat ?? "none";
    if (repeat !== (series?.repeat ?? "none")) {
      if (series)
        stopSeriesFrom(next, series, task.eventOccurrenceDate!, {
          keepId: task.id,
        });
    }
    validateEvent(next, edit, task.id);
    if (repeat !== (series?.repeat ?? "none") && repeat !== "none")
      attachEventSeries(next, task, edit, repeat);
    Object.assign(task, eventDetails(edit));
    if (!edit.allDay) delete task.allDay;
    validateRepeatConflicts(next, today);
    return preview ? next : commit(state, next, "Event updated");
  }
  if (edit.repeat && edit.repeat !== "none")
    throw new Error("Repeat is available for standalone events only.");
  if (edit.allDay)
    throw new Error("All day is available for standalone events only.");
  if (
    typeof edit.title !== "string" ||
    !edit.title.trim() ||
    edit.title.trim().length > 180
  )
    throw new Error("Enter a task name of 1–180 characters.");
  if (!validDate(edit.date) || edit.date < today)
    throw new Error("Choose today or a future date.");
  if (!Number.isInteger(edit.minutes) || edit.minutes < 5 || edit.minutes > 60)
    throw new Error("Choose a duration of 5–60 minutes.");
  if (
    !Number.isInteger(edit.start) ||
    edit.start < availableHours(next.settings).start ||
    edit.start + edit.minutes > availableHours(next.settings).end
  )
    throw new Error("Choose a time within your available hours.");
  const moved = task.date !== edit.date || task.start !== edit.start;
  if (moved || task.minutes !== edit.minutes) {
    if (!followsPrerequisites(next, task, edit))
      throw new Error("Schedule this task after its unfinished prerequisites.");
    const edited = { ...task, ...edit };
    const staged = {
      ...next,
      tasks: next.tasks.map((item) => (item.id === task.id ? edited : item)),
    };
    if (
      next.tasks.some(
        (item) =>
          item.status === "pending" &&
          item.dependsOn.includes(task.id) &&
          !followsPrerequisites(staged, item, item),
      )
    )
      throw new Error(
        "Move the later steps first, then schedule this task before them.",
      );
  }
  if (moved) {
    const choiceKey = `${task.date}/${task.slotId}`;
    if (next.choices[choiceKey] === task.id) delete next.choices[choiceKey];
    task.slotId = id();
  }
  Object.assign(task, edit, { title: edit.title.trim() });
  // Check both the destination and the reservation left behind in a shared slot.
  for (const date of new Set([
    state.tasks.find((item) => item.id === taskId)!.date,
    task.date,
  ])) {
    const slots = slotsFor(next, date);
    if (
      slots.some(
        (slot, index) =>
          (slot.tasks[0].goalId !== null &&
            (slot.start < availableHours(next.settings).start ||
              slot.start + slot.duration >
                availableHours(next.settings).end)) ||
          (index > 0 &&
            slot.start < slots[index - 1].start + slots[index - 1].duration),
      )
    )
      throw new Error(
        "This time overlaps another task or shared reservation. Choose a free time.",
      );
  }
  return preview ? next : commit(state, next, "Task updated");
}

function validateEvent(
  state: CalendarState,
  event: TaskEdit,
  ignoreId: string | null = null,
) {
  if (
    typeof event.title !== "string" ||
    !event.title.trim() ||
    event.title.trim().length > 180
  )
    throw new Error("Enter an event name of 1–180 characters.");
  if (!validDate(event.date)) throw new Error("Choose a valid date.");
  if (event.allDay !== undefined && typeof event.allDay !== "boolean")
    throw new Error("Choose whether this event is all day.");
  if (
    event.repeat !== undefined &&
    event.repeat !== "none" &&
    !isEventRepeat(event.repeat)
  )
    throw new Error("Choose a valid repeat interval.");
  if (event.allDay) return;
  if (
    !Number.isInteger(event.start) ||
    event.start < 0 ||
    event.start >= 1440 ||
    !Number.isInteger(event.minutes) ||
    event.minutes < 5 ||
    event.start + event.minutes > 1440
  )
    throw new Error(
      "Choose an end time at least 5 minutes after the start, within the same day.",
    );
  if (
    slotsFor(state, event.date, ignoreId).some(
      (slot) =>
        event.start < slot.start + slot.duration &&
        event.start + event.minutes > slot.start,
    )
  )
    throw new Error(
      "This time overlaps another event or planned task. Choose a free time.",
    );
}

function eventDetails(event: TaskEdit): TaskEdit {
  return {
    title: event.title.trim(),
    date: event.date,
    start: event.allDay ? 0 : event.start,
    minutes: event.allDay ? 1440 : event.minutes,
    ...(event.allDay ? { allDay: true } : {}),
  };
}

function attachEventSeries(
  state: CalendarState,
  task: Task,
  edit: TaskEdit,
  repeat: EventRepeat,
) {
  const details = eventDetails(edit);
  const series: EventSeries = {
    id: id(),
    ...(task.calendarId ? { calendarId: task.calendarId } : {}),
    repeat,
    anchor: edit.date,
    title: details.title,
    start: details.start,
    minutes: details.minutes,
    ...(details.allDay ? { allDay: true } : {}),
    ...(task.scheduledTodo ? { scheduledTodo: true } : {}),
    excludedDates: [],
  };
  (state.eventSeries ??= []).push(series);
  task.eventSeriesId = series.id;
  task.eventOccurrenceDate = edit.date;
}

function stopSeriesFrom(
  state: CalendarState,
  series: EventSeries,
  date: string,
  retainHistory?: { keepId: string },
) {
  if (date <= series.anchor) {
    state.eventSeries = state.eventSeries?.filter(
      (item) => item.id !== series.id,
    );
  } else {
    series.until = addDays(date, -1);
    series.excludedDates = series.excludedDates.filter(
      (value) => value <= series.until!,
    );
  }
  state.tasks = state.tasks.filter((task) => {
    if (task.eventSeriesId !== series.id || task.eventOccurrenceDate! < date)
      return true;
    if (
      retainHistory &&
      (task.id === retainHistory.keepId || task.status === "done")
    ) {
      delete task.eventSeriesId;
      delete task.eventOccurrenceDate;
      return true;
    }
    delete state.choices[`${task.date}/${task.slotId}`];
    return false;
  });
}

const overlaps = (
  a: Pick<Task, "start" | "minutes">,
  b: Pick<Task, "start" | "minutes">,
) => a.start < b.start + b.minutes && a.start + a.minutes > b.start;

function validateRepeatConflicts(state: CalendarState, today: string) {
  validateSchedule(state, today);
  const series = state.eventSeries ?? [];
  const rank = { daily: 0, weekly: 1, fortnightly: 2, monthly: 3, yearly: 4 };
  for (let i = 0; i < series.length; i++) {
    for (let j = i + 1; j < series.length; j++) {
      const a = series[i],
        b = series[j];
      if (a.allDay || b.allDay || !overlaps(a, b) || !seriesCanShareDate(a, b))
        continue;
      const from = [today, a.anchor, b.anchor].sort().at(-1)!;
      // Gregorian months repeat after 400 years; 800 also preserves fortnight parity.
      const cycleEnd = `${Math.min(9999, Number(from.slice(0, 4)) + 800)}-12-31`;
      const through = [
        cycleEnd,
        a.until ?? cycleEnd,
        b.until ?? cycleEnd,
      ].sort()[0];
      if (through < from) continue;
      const rarer = rank[a.repeat] > rank[b.repeat] ? a : b;
      for (const date of eventOccurrenceDates(rarer, from, through)) {
        const eventA = eventForSeriesDate(state, a, date);
        const eventB = eventForSeriesDate(state, b, date);
        if (
          eventA &&
          eventB &&
          !eventA.allDay &&
          !eventB.allDay &&
          overlaps(eventA, eventB)
        )
          throw new Error(
            "This repeat overlaps another event. Choose a different time or repeat interval.",
          );
      }
    }
  }
}

function validateEventSeries(input: unknown): EventSeries[] | undefined {
  if (input === undefined) return;
  if (!Array.isArray(input))
    throw new Error("The backup contains invalid event repeats.");
  const series = input.map((value: EventSeries) => {
    if (
      !value ||
      typeof value.id !== "string" ||
      !/^[A-Za-z0-9_-]+$/.test(value.id) ||
      !isEventRepeat(value.repeat) ||
      !validDate(value.anchor) ||
      (value.until !== undefined &&
        (!validDate(value.until) || value.until < value.anchor)) ||
      typeof value.title !== "string" ||
      !value.title.trim() ||
      value.title.length > 180 ||
      !Number.isInteger(value.start) ||
      value.start < 0 ||
      !Number.isInteger(value.minutes) ||
      value.minutes < 5 ||
      value.start + value.minutes > 1440 ||
      (value.scheduledTodo !== undefined && value.scheduledTodo !== true) ||
      (value.allDay !== undefined && typeof value.allDay !== "boolean") ||
      (value.allDay && (value.start !== 0 || value.minutes !== 1440)) ||
      !Array.isArray(value.excludedDates) ||
      value.excludedDates.some(
        (date) =>
          !validDate(date) ||
          !isEventOccurrence({ ...value, excludedDates: [] }, date),
      )
    )
      throw new Error("The backup contains an invalid event repeat.");
    return {
      id: value.id,
      ...(value.calendarId !== undefined ? { calendarId: value.calendarId } : {}),
      repeat: value.repeat,
      anchor: value.anchor,
      title: value.title,
      start: value.start,
      minutes: value.minutes,
      excludedDates: [...new Set(value.excludedDates)],
      ...(value.until ? { until: value.until } : {}),
      ...(value.allDay ? { allDay: true } : {}),
      ...(value.scheduledTodo ? { scheduledTodo: value.scheduledTodo } : {}),
    };
  });
  if (new Set(series.map((item) => item.id)).size !== series.length)
    throw new Error("The backup has duplicate event repeats.");
  return series;
}

export function createEvent(
  state: CalendarState,
  event: TaskEdit,
  today = localDate(state.settings.timezone),
) {
  return createEvents(state, [event], today);
}

export function createEvents(
  state: CalendarState,
  events: readonly TaskEdit[],
  today = localDate(state.settings.timezone),
) {
  if (!events.length) return state;
  const next = copy(state);
  for (const event of events) appendEvent(next, event);
  if (events.some(({ repeat }) => repeat && repeat !== "none"))
    validateRepeatConflicts(next, today);
  return commit(state, next, events.length === 1 ? "Event created" : "Events created");
}

function appendEvent(next: CalendarState, event: TaskEdit, todoId?: string) {
  if (typeof event.title === "string" && !event.title.trim())
    event = { ...event, title: "New event" };
  const newCalendarColour = validateNewEvent(next, event);
  const calendarId = event.calendarId ?? defaultCalendarId(next);
  if (newCalendarColour)
    next.personalCalendar = {
      name: "Personal tasks",
      color: newCalendarColour,
      visible: true,
    };
  const task: Task = {
    ...eventDetails(event),
    id: todoId ?? id(),
    goalId: null,
    ...(todoId ? { scheduledTodo: true } : {}),
    ...(calendarId !== PERSONAL_CALENDAR_ID ? { calendarId } : {}),
    slotId: id(),
    dependsOn: [],
    status: "pending",
  };
  next.tasks.push(task);
  if (event.repeat && event.repeat !== "none")
    attachEventSeries(next, task, event, event.repeat);
  return task;
}

function validateNewEvent(state: CalendarState, event: TaskEdit) {
  validateEvent(state, event);
  const calendarId = event.calendarId ?? defaultCalendarId(state);
  if (calendarForEvent(state, { calendarId })) return;
  if (calendarId !== PERSONAL_CALENDAR_ID || state.additionalCalendars?.length)
    throw new Error("This calendar is no longer available.");
  return unusedGroupColour(state, "slate");
}

export function removeEvent(
  state: CalendarState,
  eventId: string,
  scope: EventDeletionScope = "occurrence",
) {
  const event = taskFor(state, eventId);
  if (!event || event.goalId !== null)
    throw new Error("This event is no longer available.");
  const next = copy(state);
  const series = next.eventSeries?.find(
    (item) => item.id === event.eventSeriesId,
  );
  if (scope === "following") {
    if (!series || !event.eventOccurrenceDate)
      throw new Error("This recurring event is no longer available.");
    stopSeriesFrom(next, series, event.eventOccurrenceDate);
    return commit(
      state,
      next,
      event.scheduledTodo ? "Future occurrences deleted" : "Future events deleted",
    );
  }
  next.tasks = next.tasks.filter((task) => task.id !== eventId);
  if (
    series &&
    event.eventOccurrenceDate &&
    !series.excludedDates.includes(event.eventOccurrenceDate)
  )
    series.excludedDates.push(event.eventOccurrenceDate);
  delete next.choices[`${event.date}/${event.slotId}`];
  return commit(state, next, event.scheduledTodo ? "Task deleted" : "Event deleted");
}
export function convertEventToScheduledTodo(
  state: CalendarState,
  eventId: string,
) {
  const next = copy(state);
  const event = materializeTask(next, eventId);
  if (!event || event.goalId !== null)
    throw new Error("This event is no longer available.");
  if (event.scheduledTodo) return state;
  event.scheduledTodo = true;
  return commit(state, next, "Changed to task");
}

export function unscheduleEvent(state: CalendarState, eventId: string) {
  const event = taskFor(state, eventId);
  if (!event || event.goalId !== null)
    throw new Error("This event is no longer available.");
  const next = removeEvent(state, eventId);
  next.todos = [
    ...(next.todos ?? []),
    {
      id: event.id,
      title: event.title,
      minutes: event.allDay ? 30 : event.minutes,
      done: event.status === "done",
    },
  ];
  return commit(state, next, "Event moved to To do list");
}

export function duplicateGoalStep(
  state: CalendarState,
  taskId: string,
  today = localDate(state.settings.timezone),
) {
  const task = state.tasks.find((item) => item.id === taskId);
  const goal = task && goalFor(state, task);
  if (!task || goal?.status !== "active" || goal.recurrence)
    throw new Error("Only project steps can be duplicated.");
  const next = copy(state);
  if (goal.scheduleStepsIndividually) {
    const step = {
      id: id(),
      goalId: goal.id,
      title: task.title,
      minutes: task.minutes,
      dependsOn: [...task.dependsOn],
    };
    const next = copy(state);
    next.unscheduledGoalTasks = [...(next.unscheduledGoalTasks ?? []), step];
    return commit(state, next, "Step duplicated");
  }
  const duplicate: Task = { ...copy(task), id: id(), status: "pending" };
  const afterPrerequisites = task.dependsOn
    .map((key) => taskFor(state, key))
    .flatMap((item) =>
      item && item.status !== "done" ? [addDays(item.date, 1)] : [],
    );
  const firstDate = [today, task.date, ...afterPrerequisites].sort().at(-1)!;
  place(
    next,
    duplicate,
    firstDate,
    firstDate === task.date ? { earliest: task.start + task.minutes } : {},
  );
  next.tasks.push(duplicate);
  validateBackup(next, today);
  return commit(state, next, "Step duplicated");
}

export function removeGoalStep(
  state: CalendarState,
  taskId: string,
  today = localDate(state.settings.timezone),
) {
  const next = copy(state);
  const task = next.tasks.find((item) => item.id === taskId);
  if (!task || task.goalId === null || task.status !== "pending")
    throw new Error("Only pending goal steps can be removed.");
  if (task.activityId) task.status = "skipped";
  else {
    next.tasks = next.tasks.filter((item) => item.id !== taskId);
    const goal = goalFor(next, task);
    if (goal?.stepOrder)
      goal.stepOrder = goal.stepOrder.filter((key) => key !== taskId);
    for (const item of [...next.tasks, ...(next.unscheduledGoalTasks ?? [])]) {
      item.dependsOn = item.dependsOn.filter((key) => key !== taskId);
    }
  }
  const choice = `${task.date}/${task.slotId}`;
  if (next.choices[choice] === taskId) delete next.choices[choice];
  validateBackup(next, today);
  return commit(
    state,
    next,
    task.activityId ? "Step skipped" : "Step deleted",
  );
}
export function addTodo(state: CalendarState, title: string, minutes = 30) {
  if (typeof title !== "string" || !title.trim() || title.trim().length > 180)
    throw new Error("Enter a task name of 1–180 characters.");
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440)
    throw new Error("Choose a duration of 5–1440 minutes.");
  const next = copy(state);
  next.todos = [
    ...(next.todos ?? []),
    { id: id(), title: title.trim(), minutes, done: false },
  ];
  return commit(state, next, "To do added");
}
export function toggleTodo(state: CalendarState, todoId: string) {
  const next = copy(state);
  const todo = next.todos?.find((item) => item.id === todoId);
  if (!todo) throw new Error("This to do is no longer available.");
  todo.done = !todo.done;
  return commit(state, next, todo.done ? "To do completed" : "To do reopened");
}
export function applyTodoMutations(
  state: CalendarState,
  mutations: TodoMutation[],
  today = localDate(state.settings.timezone),
) {
  if (!Array.isArray(mutations) || !mutations.length || mutations.length > 100)
    throw new Error("Choose 1–100 to do changes.");
  const ids = mutations.flatMap((item) =>
    item.action === "add" ? [] : [item.id],
  );
  if (new Set(ids).size !== ids.length)
    throw new Error("Choose each to do only once.");
  let next = copy(state);
  for (const mutation of mutations) {
    if (mutation.action === "add") {
      next = addTodo(next, mutation.title, mutation.minutes);
      continue;
    }
    const todo = next.todos?.find((item) => item.id === mutation.id);
    if (!todo) throw new Error("This to do is no longer available.");
    if (mutation.action === "schedule") {
      next = scheduleTodo(
        next,
        todo.id,
        mutation.event.date,
        mutation.event.start,
        today,
        !!mutation.event.allDay,
        mutation.event,
      );
    } else if (mutation.action === "delete") {
      next.todos = next.todos!.filter((item) => item.id !== mutation.id);
    } else if (mutation.action === "rename") {
      if (
        typeof mutation.title !== "string" ||
        !mutation.title.trim() ||
        mutation.title.trim().length > 180
      )
        throw new Error("Enter a task name of 1–180 characters.");
      todo.title = mutation.title.trim();
    } else if (mutation.action === "complete" || mutation.action === "reopen") {
      todo.done = mutation.action === "complete";
    } else throw new Error("This to do action is not supported.");
  }
  validateBackup(next, today);
  return commit(state, next, "To do list updated");
}
function todoEventDetails(
  state: CalendarState,
  todoId: string,
  date: string,
  start: number,
  allDay: boolean,
  details?: TaskEdit,
): TaskEdit {
  const todo = state.todos?.find((item) => item.id === todoId);
  if (!todo || todo.done)
    throw new Error("Only unfinished to dos can be scheduled.");
  return details ?? {
    title: todo.title,
    date,
    start: allDay ? 0 : start,
    minutes: allDay ? 1440 : todo.minutes,
    ...(allDay ? { allDay: true } : {}),
  };
}

export function validateTodoPlacement(
  state: CalendarState,
  todoId: string,
  date: string,
  start: number,
) {
  validateNewEvent(state, todoEventDetails(state, todoId, date, start, false));
}

export function scheduleTodo(
  state: CalendarState,
  todoId: string,
  date: string,
  start: number,
  today = localDate(state.settings.timezone),
  allDay = false,
  details?: TaskEdit,
) {
  const event = todoEventDetails(state, todoId, date, start, allDay, details);
  const next = copy(state);
  const task = appendEvent(next, event, todoId);
  if (task.eventSeriesId) validateRepeatConflicts(next, today);
  next.todos = next.todos?.filter((item) => item.id !== todoId);
  return revealEventCalendar(commit(state, next, "To do scheduled"), task);
}
export function selectChoice(
  state: CalendarState,
  date: string,
  slotId: string,
  taskId: string,
) {
  const next = copy(state),
    slot = slotsFor(next, date).find((s) => s.id === slotId),
    task = slot?.tasks.find((t) => t.id === taskId);
  if (!slot || !task || slot.done || task.status !== "pending")
    throw new Error("This activity is no longer available.");
  next.choices[`${date}/${slotId}`] = taskId;
  const updated = slotsFor(next, date).find((s) => s.id === slotId)!;
  if (
    updated.start + updated.duration > availableHours(next.settings).end ||
    slotsFor(next, date).some(
      (s) =>
        s.id !== slotId &&
        updated.start < s.start + s.duration &&
        updated.start + updated.duration > s.start,
    )
  )
    throw new Error(
      "That choice no longer fits. Free some time or choose a shorter activity.",
    );
  return commit(state, next, "Activity choice");
}
export function completeTask(
  state: CalendarState,
  taskId: string,
  today = localDate(state.settings.timezone),
  minute = localMinute(state.settings.timezone),
) {
  const next = copy(state),
    task = materializeTask(next, taskId);
  if (
    !task ||
    task.status !== "pending" ||
    task.date !== today ||
    isBlocked(next, task)
  )
    throw new Error("This task is not actionable today.");
  const slot = (
    task.allDay ? allDaySlotsFor(next, task.date) : slotsFor(next, task.date)
  ).find((s) => s.id === task.slotId);
  if (
    !slot ||
    slot.done ||
    (slot.tasks.length > 1 && slot.chosen?.id !== task.id)
  )
    throw new Error("Choose one activity before completing this slot.");
  task.status = "done";
  next.choices[`${task.date}/${task.slotId}`] = task.id;
  for (const alternative of slot.tasks)
    if (alternative.id !== task.id && alternative.activityId)
      alternative.status = "skipped";
  if (task.goalId && goalFor(next, task)?.scheduleStepsIndividually)
    suggestNextGoalTask(next, task.goalId, today, minute);
  return commit(state, next, "Task completion");
}
export function reopenTask(state: CalendarState, taskId: string) {
  const next = copy(state);
  const task = next.tasks.find((item) => item.id === taskId);
  if (!task || task.status !== "done")
    throw new Error("Only completed tasks can be marked incomplete.");
  task.status = "pending";
  if (goalFor(next, task)?.scheduleStepsIndividually) {
    if (next.tasks.some((item) => item.status === "pending" &&
        item.dependsOn.includes(task.id) && !followsPrerequisites(next, item, item)))
      throw new Error("Move the later steps before reopening this prerequisite.");
    for (const item of next.unscheduledGoalTasks ?? []) {
      if (item.dependsOn.includes(task.id)) delete item.suggestion;
    }
  }
  return commit(state, next, "Task reopened");
}
export function catchUp(
  state: CalendarState,
  today = localDate(state.settings.timezone),
  minute = availableHours(state.settings).start,
  force = false,
) {
  if (!force && state.lastRecoveryDay === today) return state;
  const next = copy(state),
    beforeTasks = new Map(state.tasks.map((task) => [task.id, task]));
  const overdue = next.tasks.filter(
    (t) =>
      t.status === "pending" &&
      t.date < today &&
      goalFor(next, t)?.status === "active",
  );
  next.lastRecoveryDay = today;
  if (!overdue.length) return next;
  const recurring = new Map();
  let consolidated = 0;
  for (const task of overdue
    .filter((t) => t.activityId)
    .sort((a, b) => b.date.localeCompare(a.date))) {
    if (recurring.has(task.activityId)) {
      task.status = "consolidated";
      consolidated++;
    } else recurring.set(task.activityId, task.id);
  }
  const hours = availableHours(next.settings);
  const target = minute >= hours.end ? addDays(today, 1) : today;
  for (const task of overdue
    .filter((t) => t.status === "pending")
    .sort((a, b) => a.date.localeCompare(b.date)))
    place(next, task, target, {
      conflict: true,
      earliest:
        target === today
          ? Math.max(hours.start, Math.ceil(minute / 5) * 5)
          : hours.start,
    });
  moveDependents(next);
  let moved = 0;
  const changes: RecoveryChange[] = [];
  for (const task of next.tasks) {
    const before = beforeTasks.get(task.id)!;
    const movedSlot = task.date !== before.date || task.start !== before.start;
    if (!movedSlot && task.status === before.status) continue;
    if (movedSlot) moved++;
    changes.push({
      id: task.id,
      title: task.title,
      from: before.date,
      fromStart: before.start,
      to: task.date,
      toStart: task.start,
      minutes: task.minutes,
      color:
        task.goalId === null
          ? calendarForEvent(state, task)?.color
          : goalFor(state, task)?.color,
      entryType: isCalendarTask(task) ? "task" : "event",
      status: task.status,
    });
  }
  const choices = slotsFor(next, target).filter(
    (slot) => slot.tasks.length > 1 && !slot.done && !slot.chosen,
  ).length;
  next.recovery = { date: today, moved, consolidated, changes, choices };
  return commit(state, next, "Recovery");
}
export function undoChange(state: CalendarState) {
  if (!state.undo || state.undo.revision !== state.revision)
    throw new Error("There is no current change to undo.");
  const restored = copy(state.undo.before);
  restored.revision = state.revision + 1;
  restored.undo = null;
  restored.lastRecoveryDay = state.lastRecoveryDay;
  restored.recovery = null;
  return restored;
}
export function validatePlan(input: unknown): Plan {
  const plan = input as Plan | null | undefined;
  if (
    !plan ||
    typeof plan.goalName !== "string" ||
    !plan.goalName.trim() ||
    plan.goalName.length > 120 ||
    !["project", "recurring"].includes(plan.kind)
  )
    throw new Error("The plan needs a goal name and a valid goal type.");
  if (plan.clarification && typeof plan.clarification === "string")
    return { ...plan, tasks: [] };
  if (
    !Array.isArray(plan.tasks) ||
    !plan.tasks.length ||
    plan.tasks.length > 30
  )
    throw new Error("Add between 1 and 30 tasks.");
  if (
    plan.kind === "recurring" &&
    (typeof plan.perWeek !== "number" ||
      !Number.isInteger(plan.perWeek) ||
      plan.perWeek < 1 ||
      plan.perWeek > 7)
  )
    throw new Error("Choose 1–7 sessions per week.");
  const tasks = plan.tasks.map((t, index) => {
    if (
      typeof t.title !== "string" ||
      !t.title.trim() ||
      t.title.length > 180 ||
      !Number.isInteger(t.minutes) ||
      t.minutes < 5 ||
      t.minutes > 60
    )
      throw new Error(
        "Each task needs a title and a duration of 5–60 minutes.",
      );
    if (
      !Array.isArray(t.dependsOn) ||
      t.dependsOn.some((d) => !Number.isInteger(d) || d < 0 || d >= index)
    )
      throw new Error(
        "A prerequisite must refer to an earlier task. Reorder or remove the dependency.",
      );
    return {
      title: t.title.trim(),
      minutes: t.minutes,
      dependsOn: [...new Set(t.dependsOn)],
    };
  });
  return {
    goalName: plan.goalName.trim(),
    kind: plan.kind,
    perWeek: plan.kind === "recurring" ? plan.perWeek : null,
    clarification: null,
    tasks,
  };
}
export function approvePlan(
  state: CalendarState,
  raw: unknown,
  {
    later = false,
    today = localDate(state.settings.timezone),
    minute = localMinute(state.settings.timezone),
    projectStart,
  }: ScheduleOptions = {},
) {
  const plan = validatePlan(raw);
  if (plan.clarification)
    throw new Error("Answer the clarification before scheduling.");
  const next = copy(state);
  const goalId = id(),
    goal: CalendarState["goals"][number] = {
      id: goalId,
      name: plan.goalName,
      color: unusedGroupColour(state),
      status: later ? "later" : "active",
      recurrence:
        plan.kind === "recurring"
          ? {
              perWeek: plan.perWeek!,
              anchor: today,
              templates: plan.tasks.map((t) => ({
                title: t.title,
                minutes: t.minutes,
              })),
            }
          : null,
    };
  next.goals.push(goal);
  if (plan.kind === "project" && projectStart !== undefined) {
    goal.scheduleStepsIndividually = true;
    const taskIds = plan.tasks.map(() => id());
    goal.stepOrder = taskIds;
    const steps = plan.tasks.map(({ title, minutes, dependsOn }, index) => ({
      id: taskIds[index],
      goalId,
      title,
      minutes,
      dependsOn: dependsOn.map((dependency) => taskIds[dependency]),
    }));
    next.unscheduledGoalTasks = [
      ...(next.unscheduledGoalTasks ?? []),
      ...steps,
    ];
    if (!later && projectStart)
      bookGoalTask(next, steps[0].id, projectStart, today, minute);
    next.draft = null;
    next.sample = false;
    return commit(state, next, later ? "Saved in Later" : "Plan approved");
  }
  const created: Task[] = [];
  for (let index = 0; index < plan.tasks.length; index++) {
    const source = plan.tasks[index],
      task: Task = {
        id: id(),
        goalId,
        title: source.title,
        minutes: source.minutes,
        date: today,
        start: availableHours(next.settings).start,
        slotId: id(),
        dependsOn: source.dependsOn.map((d) => created[d].id),
        status: "pending",
      };
    if (plan.kind === "recurring") {
      task.activityId = goalId;
      task.occurrenceKey = addDays(
        today,
        Math.floor((index * 7) / plan.perWeek!),
      );
      task.dependsOn = [];
    }
    created.push(task);
    const dependencies = task.dependsOn
      .map((key) => created.find((t) => t.id === key)?.date)
      .filter((date): date is string => !!date)
      .sort();
    const first =
      plan.kind === "recurring"
        ? task.occurrenceKey!
        : dependencies.length
          ? addDays(dependencies.at(-1)!, 1)
          : today;
    task.date = first;
    if (!later) place(next, task, first, { conflict: true });
    next.tasks.push(task);
  }
  if (!later) moveDependents(next);
  next.draft = null;
  next.sample = false;
  return commit(state, next, later ? "Saved in Later" : "Plan approved");
}
export function deleteGoal(
  state: CalendarState,
  goalId: string,
  today = localDate(state.settings.timezone),
) {
  if (!state.goals.some((goal) => goal.id === goalId))
    throw new Error("This goal is no longer available.");
  const next = copy(state);
  const removedIds = new Set(
    next.tasks.filter((task) => task.goalId === goalId).map((task) => task.id),
  );
  next.goals = next.goals.filter((goal) => goal.id !== goalId);
  next.tasks = next.tasks.filter((task) => !removedIds.has(task.id));
  if (next.unscheduledGoalTasks)
    next.unscheduledGoalTasks = next.unscheduledGoalTasks.filter((task) => task.goalId !== goalId);
  for (const task of next.tasks)
    task.dependsOn = task.dependsOn.filter((key) => !removedIds.has(key));
  for (const [key, taskId] of Object.entries(next.choices))
    if (removedIds.has(taskId)) delete next.choices[key];
  try {
    validateBackup(next, today);
  } catch {
    throw new Error(
      "This goal could not be deleted because a remaining shared reservation would conflict. Move the other activity to a free time, then try again.",
    );
  }
  return commit(state, next, "Goal deleted");
}

export function goalStepsInOrder<Step extends { id: string }>(
  goal: Goal,
  steps: Step[],
): Step[] {
  if (!goal.stepOrder) return steps;
  const positions = new Map(goal.stepOrder.map((id, index) => [id, index]));
  return [...steps].sort(
    (a, b) => (positions.get(a.id) ?? positions.size) - (positions.get(b.id) ?? positions.size),
  );
}

export function editGoal(
  state: CalendarState,
  goalId: string,
  edit: GoalEdit,
  today = localDate(state.settings.timezone),
) {
  const next = copy(state);
  const goal = next.goals.find((item) => item.id === goalId);
  if (!goal || goal.status !== "active")
    throw new Error("Only active goals can be edited.");
  if (edit.color !== undefined && !COLORS.includes(edit.color))
    throw new Error("Choose a valid goal colour.");
  if (
    typeof edit.name !== "string" ||
    !edit.name.trim() ||
    edit.name.trim().length > 120
  )
    throw new Error("Enter a goal name of 1–120 characters.");
  if (!["project", "recurring"].includes(edit.kind))
    throw new Error("Choose a valid goal type.");
  const originalPending = state.tasks.filter(
    (task) => task.goalId === goalId && task.status === "pending",
  );
  const unscheduled = state.unscheduledGoalTasks?.filter((task) => task.goalId === goalId) ?? [];
  const editable = [...originalPending, ...unscheduled];
  const editableIds = new Set(editable.map((task) => task.id));
  const knownIds = new Set([
    ...state.tasks.map((task) => task.id),
    ...(state.unscheduledGoalTasks ?? []).map((task) => task.id),
    ...(state.todos ?? []).map((task) => task.id),
  ]);
  const completed = state.tasks.filter(
    (task) => task.goalId === goalId && task.status === "done",
  );
  if (
    !Array.isArray(edit.steps) ||
    edit.steps.length > Math.max(30, editable.length) ||
    (!edit.steps.length && (edit.kind === "recurring" || !completed.length))
  )
    throw new Error(
      "Keep at least one step, or a completed step, and add no more than 30 steps.",
    );
  if (
    edit.kind === "recurring" &&
    (!Number.isInteger(edit.perWeek) || edit.perWeek! < 1 || edit.perWeek! > 7)
  )
    throw new Error("Choose 1–7 sessions per week.");
  const allowed = new Set(completed.map((task) => task.id));
  const ids = new Set<string>();
  const steps = edit.steps.map((step) => {
    if (
      typeof step.id !== "string" ||
      !step.id ||
      ids.has(step.id) ||
      (knownIds.has(step.id) && !editableIds.has(step.id))
    )
      throw new Error("Each editable step needs its own valid identity.");
    if (
      typeof step.title !== "string" ||
      !step.title.trim() ||
      step.title.trim().length > 180 ||
      !Number.isInteger(step.minutes) ||
      step.minutes < 5 ||
      step.minutes > 60
    )
      throw new Error(
        "Each task needs a title and a duration of 5–60 minutes.",
      );
    if (
      !Array.isArray(step.dependsOn) ||
      (edit.kind === "recurring" && step.dependsOn.length) ||
      step.dependsOn.some((key) => !allowed.has(key))
    )
      throw new Error(
        "Choose completed or earlier steps as prerequisites. Recurring activities cannot have prerequisites.",
      );
    ids.add(step.id);
    allowed.add(step.id);
    return {
      ...step,
      title: step.title.trim(),
      dependsOn: [...new Set(step.dependsOn)],
    };
  });
  goal.name = edit.name.trim();
  if (edit.color !== undefined) goal.color = edit.color;
  if (edit.kind === "project")
    goal.stepOrder = [...completed.map(({ id }) => id), ...ids];
  else delete goal.stepOrder;
  const wasRecurring = !!goal.recurrence;
  const templates = steps.map(({ title, minutes }) => ({ title, minutes }));
  const recurringUnchanged =
    wasRecurring &&
    edit.kind === "recurring" &&
    goal.recurrence!.perWeek === edit.perWeek &&
    JSON.stringify(goal.recurrence!.templates) === JSON.stringify(templates);
  if (recurringUnchanged) return commit(state, next, "Goal updated");
  if (goal.scheduleStepsIndividually && edit.kind === "project") {
    const byId = new Map(steps.map((step) => [step.id, step]));
    const scheduledIds = new Set(originalPending.map((task) => task.id));
    next.tasks = next.tasks.flatMap((task) => {
      if (!scheduledIds.has(task.id)) return [task];
      const step = byId.get(task.id);
      return step ? [{ ...task, ...step }] : [];
    });
    const sameUnscheduled = steps.filter((step) => !scheduledIds.has(step.id));
    next.unscheduledGoalTasks = [
      ...(next.unscheduledGoalTasks ?? []).filter(
        (task) => task.goalId !== goalId,
      ),
      ...sameUnscheduled.map((step) => {
        const old = unscheduled.find((task) => task.id === step.id);
        return {
          ...step,
          goalId,
          ...(old?.minutes === step.minutes &&
          old.suggestion &&
          JSON.stringify(old.dependsOn) === JSON.stringify(step.dependsOn)
            ? { suggestion: old.suggestion }
            : {}),
        };
      }),
    ];
    for (const [key, taskId] of Object.entries(next.choices)) {
      if (scheduledIds.has(taskId) && !byId.has(taskId))
        delete next.choices[key];
    }
    validateBackup(next, today);
    return commit(state, next, "Goal updated");
  }
  if (edit.kind === "recurring") {
    delete goal.scheduleStepsIndividually;
    if (next.unscheduledGoalTasks)
      next.unscheduledGoalTasks = next.unscheduledGoalTasks.filter((task) => task.goalId !== goalId);
    const anchor =
      wasRecurring && goal.recurrence!.perWeek === edit.perWeek
        ? goal.recurrence!.anchor
        : today;
    goal.recurrence = { anchor, perWeek: edit.perWeek!, templates };
    validateRecurringHours(next.goals, next.settings);
    next.tasks = next.tasks.filter(
      (task) => task.goalId !== goalId || task.status !== "pending",
    );
  } else {
    goal.recurrence = null;
    next.tasks = next.tasks.filter(
      (task) => task.goalId !== goalId || task.status !== "pending",
    );
    // Historical occurrences keep their progress and schedule after recurrence is disabled.
    for (const task of next.tasks.filter((task) => task.goalId === goalId)) {
      delete task.activityId;
      delete task.occurrenceKey;
    }
    const pending = steps.map((step) => {
      const old = !wasRecurring
        ? originalPending.find((task) => task.id === step.id)
        : undefined;
      const task: Task = old
        ? { ...copy(old), ...step }
        : {
            ...step,
            goalId,
            status: "pending",
            date: today,
            start: availableHours(next.settings).start,
            slotId: id(),
          };
      return { task, old };
    });
    // Removing a prerequisite leaves the existing reservation valid.
    const unchanged = pending.filter(
      ({ task, old }) =>
        old &&
        task.minutes === old.minutes &&
        task.dependsOn.every((key) => old.dependsOn.includes(key)),
    );
    next.tasks.push(...unchanged.map(({ task }) => task));
    const kept = new Set(unchanged.map(({ task }) => task.id));
    for (const { task, old } of pending.filter(
      ({ task }) => !kept.has(task.id),
    )) {
      const dependencies = task.dependsOn
        .map((key) => next.tasks.find((item) => item.id === key))
        .filter((item): item is Task => !!item && item.status !== "done");
      const first = [
        today,
        old?.date || today,
        ...dependencies.map((item) => addDays(item.date, 1)),
      ]
        .sort()
        .at(-1)!;
      place(next, task, first);
      next.tasks.push(task);
    }
    moveDependents(next);
  }
  for (const [key, taskId] of Object.entries(next.choices)) {
    if (
      !next.tasks.some(
        (task) => task.id === taskId && `${task.date}/${task.slotId}` === key,
      )
    )
      delete next.choices[key];
  }
  const scheduled =
    edit.kind === "recurring" ? extendRecurrences(next, today, goalId) : next;
  const remaining = new Map(scheduled.tasks.map((task) => [task.id, task]));
  scheduled.tasks = state.tasks
    .flatMap((task) => {
      const updated = remaining.get(task.id);
      remaining.delete(task.id);
      return updated ? [updated] : [];
    })
    .concat([...remaining.values()]);
  validateBackup(scheduled, today);
  return commit(state, scheduled, "Goal updated");
}
export function activateGoal(
  state: CalendarState,
  goalId: string,
  {
    today = localDate(state.settings.timezone),
    minute = localMinute(state.settings.timezone),
  }: Pick<ScheduleOptions, "today" | "minute"> = {},
) {
  const next = copy(state),
    goal = next.goals.find((g) => g.id === goalId);
  if (!goal || goal.status !== "later")
    throw new Error("This goal is already active.");
  goal.status = "active";
  if (goal.visible === false) goal.visible = true;
  const pending = next.tasks.filter(
    (t) => t.goalId === goalId && t.status === "pending",
  );
  if (!goal.recurrence) {
    goal.scheduleStepsIndividually = true;
    const legacyIds = new Set(pending.map((task) => task.id));
    next.tasks = next.tasks.filter((task) => !legacyIds.has(task.id));
    next.unscheduledGoalTasks = [
      ...(next.unscheduledGoalTasks ?? []),
      ...goalStepsInOrder(goal, pending).map(({ id, title, minutes, dependsOn }) => ({
        id,
        title,
        minutes,
        dependsOn,
        goalId,
      })),
    ];
    for (const [key, taskId] of Object.entries(next.choices)) {
      if (legacyIds.has(taskId)) delete next.choices[key];
    }
    suggestNextGoalTask(next, goalId, today, minute);
    return commit(state, next, "Goal activated");
  }
  goal.recurrence.anchor = today;
  for (let i = 0; i < pending.length; i++) {
    const task = pending[i];
    task.occurrenceKey = addDays(
      today,
      Math.floor((i * 7) / goal.recurrence.perWeek),
    );
    place(next, task, task.occurrenceKey);
  }
  moveDependents(next);
  return commit(state, next, "Goal activated");
}
export function extendRecurrences(
  state: CalendarState,
  today = localDate(state.settings.timezone),
  goalId?: string,
) {
  const next = copy(state);
  for (const goal of next.goals.filter(
    (g) =>
      g.status === "active" && g.recurrence && (!goalId || g.id === goalId),
  )) {
    const { anchor, perWeek, templates } = goal.recurrence!;
    const days = Math.floor(
        (Date.parse(today) - Date.parse(anchor)) / 86400000,
      ),
      first = Math.max(0, Math.floor((days * perWeek) / 7) - 1);
    for (let n = first; n < first + perWeek * 3 + 3; n++) {
      const date = addDays(anchor, Math.floor((n * 7) / perWeek));
      if (date < today || date > addDays(today, 14)) continue;
      if (
        next.tasks.some(
          (t) => t.activityId === goal.id && t.occurrenceKey === date,
        )
      )
        continue;
      const source = templates[n % templates.length],
        task: Task = {
          id: id(),
          goalId: goal.id,
          title: source.title,
          minutes: source.minutes,
          date,
          start: availableHours(next.settings).start,
          slotId: id(),
          dependsOn: [],
          status: "pending",
          activityId: goal.id,
          occurrenceKey: date,
        };
      place(next, task, date);
      next.tasks.push(task);
    }
  }
  return next;
}
export function updateSettings(
  state: CalendarState,
  settings: Settings,
  today = localDate(settings.timezone),
) {
  const next = copy(state);
  next.settings = validateSettings(settings);
  validateRecurringHours(next.goals, next.settings);
  const hours = availableHours(next.settings);
  const previousHours = availableHours(state.settings);
  if (
    hours.start <= previousHours.start &&
    hours.end >= previousHours.end &&
    next.settings.timezone === state.settings.timezone
  ) {
    validateSchedule(next, today);
    return commit(state, next, "Calendar settings");
  }
  for (const date of new Set(
    next.tasks
      .filter((t) => t.status === "done" && t.date >= today)
      .map((t) => t.date),
  )) {
    const finished = slotsFor(next, date).filter(
      (s) => s.done && s.tasks[0].goalId !== null,
    );
    if (
      finished.some(
        (s) => s.start < hours.start || s.start + s.duration > hours.end,
      )
    )
      throw new Error(
        "These settings exclude work already completed today. Include that time, or change the settings tomorrow.",
      );
  }
  const tasks = next.tasks
    .filter(
      (t) =>
        t.status === "pending" &&
        t.date >= today &&
        goalFor(next, t)?.status === "active",
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const originals = [...new Set(tasks.map((t) => t.date))].flatMap((date) =>
    slotsFor(state, date)
      .filter((slot) =>
        slot.tasks.some((t) => t.goalId !== null && t.status === "pending"),
      )
      .map((slot) => ({
        ...slot,
        wasDone: slot.done,
        tasks: slot.tasks.filter((t) => t.status === "pending"),
        chosen: slot.done ? null : slot.chosen,
        duration: slot.done
          ? Math.max(
              ...slot.tasks
                .filter((t) => t.status === "pending")
                .map((t) => t.minutes),
            )
          : slot.duration,
      })),
  );
  for (const task of tasks) task.date = "9999-01-01";
  for (const original of originals) {
    const representative = {
      ...next.tasks.find((t) => t.id === original.tasks[0].id)!,
      minutes: original.duration,
    };
    place(
      next,
      representative,
      original.wasDone ? addDays(original.date, 1) : original.date,
      { conflict: !original.chosen },
    );
    for (const member of original.tasks) {
      const task = next.tasks.find((t) => t.id === member.id)!;
      Object.assign(task, {
        date: representative.date,
        start: representative.start,
        slotId: representative.slotId,
      });
    }
    if (original.chosen)
      next.choices[`${representative.date}/${representative.slotId}`] =
        original.chosen.id;
  }
  moveDependents(next);
  validateSchedule(next, today);
  return commit(state, next, "Planning settings");
}
function validateSettings(input: unknown): Settings {
  const s = input as Settings | null | undefined;
  if (!s) throw new Error("Choose valid goal settings.");
  const useAvailableTime =
    s.useAvailableTime === undefined ? true : s.useAvailableTime;
  if (typeof useAvailableTime !== "boolean")
    throw new Error("Choose whether to set available time.");
  const validHours =
    Number.isInteger(s.start) &&
    Number.isInteger(s.end) &&
    s.start >= 0 &&
    s.end <= 1440 &&
    s.end - s.start >= 5;
  if (useAvailableTime && !validHours)
    throw new Error(
      "Available hours must span at least 5 minutes within one day.",
    );
  try {
    if (typeof s.timezone !== "string" || !s.timezone)
      throw new Error("Missing timezone");
    new Intl.DateTimeFormat("en", { timeZone: s.timezone }).format();
  } catch {
    throw new Error("Choose a valid timezone.");
  }
  const language =
    s.language === undefined
      ? DEFAULT_CALENDAR_PREFERENCES.language
      : s.language;
  const showWeekNumbers =
    s.showWeekNumbers === undefined
      ? DEFAULT_CALENDAR_PREFERENCES.showWeekNumbers
      : s.showWeekNumbers;
  const weekStartsOn =
    s.weekStartsOn === undefined
      ? DEFAULT_CALENDAR_PREFERENCES.weekStartsOn
      : s.weekStartsOn;
  const holidayCalendar =
    s.holidayCalendar === undefined
      ? DEFAULT_CALENDAR_PREFERENCES.holidayCalendar
      : s.holidayCalendar;
  if (!INTERFACE_LANGUAGES.some((entry) => entry.value === language))
    throw new Error("Choose a supported interface language.");
  if (typeof showWeekNumbers !== "boolean")
    throw new Error("Choose whether to show week numbers.");
  if (!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6)
    throw new Error("Choose a valid first day of the week.");
  if (!isHolidayCalendar(holidayCalendar))
    throw new Error("Choose a supported public holiday calendar.");
  return {
    useAvailableTime,
    start: validHours ? s.start : 1080,
    end: validHours ? s.end : 1260,
    timezone: s.timezone,
    language,
    showWeekNumbers,
    weekStartsOn,
    holidayCalendar,
  };
}
function validateRecurringHours(
  goals: CalendarState["goals"],
  settings: Settings,
) {
  const hours = availableHours(settings);
  const availableMinutes = hours.end - hours.start;
  for (const goal of goals)
    if (
      goal.status === "active" &&
      goal.recurrence?.templates.some((t) => t.minutes > availableMinutes)
    )
      throw new Error(
        `Recurring steps for “${goal.name}” exceed your available hours. Increase the available window first.`,
      );
}
function validateSchedule(state: CalendarState, today: string) {
  const hours = availableHours(state.settings);
  const queries = createCalendarQueries(state);
  for (const date of new Set(
    state.tasks.filter((t) => t.date >= today).map((t) => t.date),
  )) {
    const slots = queries.slotsFor(date);
    if (
      slots.some(
        (s, i) =>
          (s.tasks[0].goalId !== null &&
            (s.start < hours.start || s.start + s.duration > hours.end)) ||
          (i > 0 && s.start < slots[i - 1].start + slots[i - 1].duration),
      )
    )
      throw new Error(
        "The backup schedule exceeds capacity or has overlapping slots.",
      );
  }
}
export function validateBackup(input: unknown, today?: string): CalendarState {
  const raw = input as CalendarState | null | undefined;
  if (
    !raw ||
    raw.version !== 1 ||
    !Array.isArray(raw.goals) ||
    !Array.isArray(raw.tasks)
  )
    throw new Error("This is not a supported calendar backup.");
  const settings = validateSettings(raw.settings);
  today ??= localDate(settings.timezone);
  const goals = raw.goals.map((g) => {
    if (
      typeof g.id !== "string" ||
      typeof g.name !== "string" ||
      !g.name.trim() ||
      g.name.length > 120 ||
      !COLORS.includes(g.color) ||
      (g.visible !== undefined && typeof g.visible !== "boolean") ||
      (g.scheduleStepsIndividually !== undefined &&
        (g.scheduleStepsIndividually !== true || !!g.recurrence)) ||
      (g.stepOrder !== undefined &&
        (!!g.recurrence ||
          !Array.isArray(g.stepOrder) ||
          g.stepOrder.some((id) => typeof id !== "string" || !id) ||
          new Set(g.stepOrder).size !== g.stepOrder.length)) ||
      !["active", "later"].includes(g.status)
    )
      throw new Error("The backup contains an invalid goal.");
    if (
      g.recurrence &&
      (!Number.isInteger(g.recurrence.perWeek) ||
        g.recurrence.perWeek < 1 ||
        g.recurrence.perWeek > 7 ||
        !validDate(g.recurrence.anchor) ||
        !Array.isArray(g.recurrence.templates) ||
        !g.recurrence.templates.length ||
        g.recurrence.templates.some(
          (t) =>
            typeof t.title !== "string" ||
            !t.title.trim() ||
            !Number.isInteger(t.minutes) ||
            t.minutes < 5 ||
            t.minutes > 60,
        ))
    )
      throw new Error("The backup contains an invalid recurring goal.");
    return {
      id: g.id,
      name: g.name,
      color: g.color,
      ...(g.visible !== undefined ? { visible: g.visible } : {}),
      ...(g.scheduleStepsIndividually ? { scheduleStepsIndividually: true as const } : {}),
      ...(g.stepOrder ? { stepOrder: [...g.stepOrder] } : {}),
      status: g.status,
      recurrence: g.recurrence ? copy(g.recurrence) : null,
    };
  });
  if (new Set(goals.map((g) => g.id)).size !== goals.length)
    throw new Error("The backup has duplicate goals.");
  validateRecurringHours(goals, settings);
  const additionalCalendars = raw.additionalCalendars;
  if (
    additionalCalendars !== undefined &&
    (!Array.isArray(additionalCalendars) ||
      additionalCalendars.some((group) =>
        !group ||
        typeof group.id !== "string" ||
        !group.id ||
        group.id === PERSONAL_CALENDAR_ID ||
        typeof group.name !== "string" ||
        !group.name.trim() ||
        group.name.length > 120 ||
        !COLORS.includes(group.color) ||
        typeof group.visible !== "boolean",
      ) ||
      new Set(additionalCalendars.map(({ id }) => id)).size !== additionalCalendars.length)
  )
    throw new Error("The backup contains an invalid calendar.");
  const additionalIds = new Set(additionalCalendars?.map(({ id }) => id));
  const eventSeries = validateEventSeries(raw.eventSeries);
  if (eventSeries?.some((series) => series.calendarId !== undefined && !additionalIds.has(series.calendarId)))
    throw new Error("The backup contains an invalid event calendar.");
  const goalById = new Map(goals.map((goal) => [goal.id, goal]));
  const seriesById = new Map(eventSeries?.map((series) => [series.id, series]));
  const slotOwners = new Map<string, Set<string>>();
  for (const task of raw.tasks) {
    if (!task || typeof task !== "object")
      throw new Error("The backup contains an invalid task.");
    const key = JSON.stringify([task.date, task.slotId]);
    if (!slotOwners.has(key)) slotOwners.set(key, new Set());
    slotOwners.get(key)!.add(task.id);
  }
  const tasks = raw.tasks.map((t) => {
    if (
      typeof t.id !== "string" ||
      (t.goalId !== null && !goalById.has(t.goalId)) ||
      (t.scheduledTodo !== undefined &&
        (t.scheduledTodo !== true || t.goalId !== null)) ||
      (t.calendarId !== undefined && (t.goalId !== null || !additionalIds.has(t.calendarId))) ||
      typeof t.title !== "string" ||
      !t.title.trim() ||
      t.title.length > 180 ||
      !Number.isInteger(t.minutes) ||
      t.minutes < 5 ||
      t.minutes > (t.goalId === null ? 1440 : 60) ||
      !validDate(t.date) ||
      !Number.isInteger(t.start) ||
      t.start < 0 ||
      t.start + t.minutes > 1440 ||
      typeof t.slotId !== "string" ||
      !Array.isArray(t.dependsOn) ||
      !["pending", "done", "skipped", "consolidated"].includes(t.status)
    )
      throw new Error("The backup contains an invalid task.");
    if (
      (t.allDay !== undefined && typeof t.allDay !== "boolean") ||
      (t.allDay && (t.goalId !== null || t.start !== 0 || t.minutes !== 1440))
    )
      throw new Error("The backup contains an invalid all-day event.");
    if (t.eventSeriesId !== undefined || t.eventOccurrenceDate !== undefined) {
      const series = seriesById.get(t.eventSeriesId!);
      if (
        t.goalId !== null ||
        !series ||
        series.calendarId !== t.calendarId ||
        (series.scheduledTodo && !t.scheduledTodo) ||
        !validDate(t.eventOccurrenceDate) ||
        !isEventOccurrence(series, t.eventOccurrenceDate)
      )
        throw new Error("The backup contains an invalid event occurrence.");
    }
    if (
      t.goalId === null &&
      (t.dependsOn.length > 0 ||
        t.activityId !== undefined ||
        t.occurrenceKey !== undefined ||
        !["pending", "done"].includes(t.status) ||
        slotOwners.get(JSON.stringify([t.date, t.slotId]))!.size > 1)
    )
      throw new Error("The backup contains an invalid standalone event.");
    if (
      t.activityId &&
      (t.activityId !== t.goalId ||
        !validDate(t.occurrenceKey) ||
        !goalById.get(t.goalId)?.recurrence)
    )
      throw new Error("The backup contains an invalid recurring occurrence.");
    return {
      id: t.id,
      goalId: t.goalId,
      ...(t.calendarId !== undefined ? { calendarId: t.calendarId } : {}),
      title: t.title,
      minutes: t.minutes,
      date: t.date,
      start: t.start,
      slotId: t.slotId,
      dependsOn: [...t.dependsOn],
      status: t.status,
      ...(t.allDay ? { allDay: true } : {}),
      ...(t.scheduledTodo ? { scheduledTodo: t.scheduledTodo } : {}),
      ...(t.eventSeriesId
        ? {
            eventSeriesId: t.eventSeriesId,
            eventOccurrenceDate: t.eventOccurrenceDate,
          }
        : {}),
      ...(t.activityId
        ? { activityId: t.activityId, occurrenceKey: t.occurrenceKey }
        : {}),
    };
  });
  const unscheduledGoalTasks = raw.unscheduledGoalTasks === undefined
    ? undefined
    : validateUnscheduledGoalTasks(raw.unscheduledGoalTasks, goalById);
  const goalSteps = [...tasks, ...(unscheduledGoalTasks ?? [])];
  if (new Set(goalSteps.map((t) => t.id)).size !== goalSteps.length)
    throw new Error("The backup has duplicate tasks.");
  const occurrences = tasks
    .filter((task) => task.eventSeriesId)
    .map((task) => `${task.eventSeriesId}/${task.eventOccurrenceDate}`);
  if (new Set(occurrences).size !== occurrences.length)
    throw new Error("The backup has duplicate event occurrences.");
  const visited = new Set(),
    visiting = new Set();
  const stepById = new Map(goalSteps.map((task) => [task.id, task]));
  for (const goal of goals) {
    if (goal.stepOrder?.some((id) => stepById.get(id)?.goalId !== goal.id))
      throw new Error("The backup contains an invalid goal step order.");
  }
  function visit(t: Task | UnscheduledGoalTask) {
    if (visiting.has(t.id))
      throw new Error("The backup has a dependency cycle.");
    if (visited.has(t.id)) return;
    visiting.add(t.id);
    for (const key of t.dependsOn) {
      const dep = stepById.get(key);
      if (!dep || dep.goalId !== t.goalId)
        throw new Error("The backup has an invalid prerequisite.");
      visit(dep);
    }
    visiting.delete(t.id);
    visited.add(t.id);
  }
  goalSteps.forEach(visit);
  const draft = validDraft(raw.draft) ? copy(raw.draft) : null;
  if (
    raw.personalCalendar !== undefined &&
    raw.personalCalendar !== null &&
    (typeof raw.personalCalendar.name !== "string" ||
      !raw.personalCalendar.name.trim() ||
      raw.personalCalendar.name.length > 120 ||
      !COLORS.includes(raw.personalCalendar.color) ||
      typeof raw.personalCalendar.visible !== "boolean")
  )
    throw new Error("The backup contains an invalid calendar group.");
  const next: CalendarState = {
    ...(raw.personalCalendar !== undefined
      ? { personalCalendar: copy(raw.personalCalendar) }
      : {}),
    ...(additionalCalendars !== undefined
      ? { additionalCalendars: additionalCalendars.map(({ id, name, color, visible }) => ({ id, name, color, visible })) }
      : {}),
    version: 1,
    revision: Number.isInteger(raw.revision) ? raw.revision : 0,
    sample: !!raw.sample,
    goals,
    tasks,
    ...(unscheduledGoalTasks ? { unscheduledGoalTasks } : {}),
    ...(raw.todos !== undefined
      ? { todos: validateTodos(raw.todos, goalSteps) }
      : {}),
    ...(eventSeries ? { eventSeries } : {}),
    settings,
    choices: {},
    draft,
    undo: null,
    recovery: null,
    lastRecoveryDay: validDate(raw.lastRecoveryDay) ? raw.lastRecoveryDay : "",
  };
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  for (const [key, value] of Object.entries(raw.choices || {}))
    if (
      taskById.has(value) &&
      `${taskById.get(value)!.date}/${taskById.get(value)!.slotId}` === key
    )
      next.choices[key] = value;
  for (const task of tasks) {
    if (task.status === "pending" && goalFor(next, task)?.scheduleStepsIndividually &&
        !followsPrerequisites(next, task, task))
      throw new Error("Schedule dependent steps after their unfinished prerequisites.");
  }
  validateRepeatConflicts(next, today);
  return next;
}
function validateUnscheduledGoalTasks(
  input: unknown,
  goals: ReadonlyMap<string, CalendarState["goals"][number]>,
): UnscheduledGoalTask[] {
  if (!Array.isArray(input))
    throw new Error("The backup contains invalid unscheduled goal steps.");
  const suggestedGoals = new Set<string>();
  return input.map((task) => {
    if (
      !task ||
      typeof task.id !== "string" ||
      !task.id ||
      !goals.get(task.goalId)?.scheduleStepsIndividually ||
      typeof task.title !== "string" ||
      !task.title.trim() ||
      task.title.length > 180 ||
      !Number.isInteger(task.minutes) ||
      task.minutes < 5 ||
      task.minutes > 60 ||
      !Array.isArray(task.dependsOn)
    )
      throw new Error("The backup contains an invalid unscheduled goal step.");
    const suggestion = task.suggestion;
    if (suggestion !== undefined) {
      if (
        !suggestion ||
        !validDate(suggestion.date) ||
        !Number.isInteger(suggestion.start) ||
        suggestion.start < 0 ||
        suggestion.start + task.minutes > 1440 ||
        suggestedGoals.has(task.goalId)
      )
        throw new Error("The backup contains an invalid goal task suggestion.");
      suggestedGoals.add(task.goalId);
    }
    return {
      id: task.id,
      goalId: task.goalId,
      title: task.title,
      minutes: task.minutes,
      dependsOn: [...task.dependsOn],
      ...(suggestion
        ? { suggestion: { date: suggestion.date, start: suggestion.start } }
        : {}),
    };
  });
}
function validateTodos(input: unknown, tasks: Pick<Task, "id">[]): Todo[] {
  if (!Array.isArray(input))
    throw new Error("The backup contains an invalid to do list.");
  const seen = new Set(tasks.map((task) => task.id));
  return input.map((todo) => {
    if (
      !todo ||
      typeof todo.id !== "string" ||
      !todo.id ||
      seen.has(todo.id) ||
      typeof todo.title !== "string" ||
      !todo.title.trim() ||
      todo.title.length > 180 ||
      typeof todo.done !== "boolean" ||
      !Number.isInteger(todo.minutes) ||
      todo.minutes < 5 ||
      todo.minutes > 1440
    )
      throw new Error("The backup contains an invalid to do list.");
    seen.add(todo.id);
    return {
      id: todo.id,
      title: todo.title,
      minutes: todo.minutes,
      done: todo.done,
    };
  });
}
function validDate(date: unknown): date is string {
  return (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(date + "T12:00:00Z")) &&
    new Date(date + "T12:00:00Z").toISOString().slice(0, 10) === date
  );
}
function validDraft(input: unknown): input is PlannerDraft {
  const draft = input as PlannerDraft | null | undefined;
  if (
    !draft ||
    typeof draft.intention !== "string" ||
    draft.intention.length > 4000 ||
    (draft.source !== undefined && draft.source !== "ai" && draft.source !== "manual")
  )
    return false;
  const p = draft.plan;
  if (p === null) return true;
  if (
    !p ||
    typeof p.goalName !== "string" ||
    p.goalName.length > 120 ||
    !["project", "recurring"].includes(p.kind) ||
    !Array.isArray(p.tasks) ||
    p.tasks.length > 30 ||
    (p.clarification !== null && typeof p.clarification !== "string")
  )
    return false;
  return p.tasks.every(
    (t, i) =>
      typeof t.title === "string" &&
      t.title.length <= 180 &&
      Number.isFinite(t.minutes) &&
      Array.isArray(t.dependsOn) &&
      t.dependsOn.every((d) => Number.isInteger(d) && d >= 0 && d < i),
  );
}
export function importBackup(
  state: CalendarState,
  raw: unknown,
  today?: string,
) {
  return commit(state, validateBackup(raw, today), "Backup import");
}
export function resetWorkspace(
  state: CalendarState,
  today = localDate(state.settings.timezone),
) {
  return commit(state, blank(today), "Fresh workspace");
}
