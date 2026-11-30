export type GoalColor = "indigo" | "teal" | "amber" | "rose" | "slate" | "clay";
export type CalendarView = "day" | "week" | "month" | "year";
export type TaskStatus = "pending" | "done" | "skipped" | "consolidated";
export type TimelineResizeEdge = "start" | "end";
export type EventRepeat =
  "daily" | "weekly" | "fortnightly" | "monthly" | "yearly";
export type EventRepeatChoice = EventRepeat | "none";
export interface PersonalCalendar {
  name: string;
  color: GoalColor;
  visible: boolean;
}
export interface SavedCalendar extends PersonalCalendar {
  id: string;
}
export interface EventSeries {
  id: string;
  calendarId?: string;
  repeat: EventRepeat;
  anchor: string;
  until?: string;
  title: string;
  start: number;
  minutes: number;
  allDay?: boolean;
  scheduledTodo?: true;
  excludedDates: string[];
}
export type EventDeletionScope = "occurrence" | "following";
export interface Settings {
  useAvailableTime: boolean;
  start: number;
  end: number;
  timezone: string;
  language: string;
  showWeekNumbers: boolean;
  weekStartsOn: number;
  holidayCalendar: string;
}
export interface HolidayLocation {
  country: string;
  state?: string;
  region?: string;
  label: string;
}
export interface PublicHoliday {
  name: string;
  startMinute: number;
  endMinute: number;
}
export type HolidayLookup = (date: string) => readonly PublicHoliday[];
export interface PlanTask {
  title: string;
  minutes: number;
  dependsOn: number[];
}
export interface Plan {
  goalName: string;
  kind: "project" | "recurring";
  perWeek: number | null;
  clarification: string | null;
  tasks: PlanTask[];
}
export interface PlannerDraft {
  intention: string;
  plan: Plan | null;
  source?: "ai" | "manual";
}
export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}
export interface Recurrence {
  perWeek: number;
  anchor: string;
  templates: Pick<PlanTask, "title" | "minutes">[];
}
export interface Goal {
  id: string;
  name: string;
  color: GoalColor;
  visible?: boolean;
  status: "active" | "later";
  recurrence: Recurrence | null;
  scheduleStepsIndividually?: true;
  stepOrder?: string[];
}
export interface GoalTaskTime {
  date: string;
  start: number;
}
export interface UnscheduledGoalTask {
  id: string;
  goalId: string;
  title: string;
  minutes: number;
  dependsOn: string[];
  suggestion?: GoalTaskTime;
}
export type SchedulableTodo = Todo | UnscheduledGoalTask;
export interface Task {
  id: string;
  calendarId?: string;
  // null identifies a personal calendar entry.
  goalId: string | null;
  title: string;
  minutes: number;
  date: string;
  start: number;
  slotId: string;
  dependsOn: string[];
  status: TaskStatus;
  activityId?: string;
  occurrenceKey?: string;
  allDay?: boolean;
  scheduledTodo?: true;
  eventSeriesId?: string;
  eventOccurrenceDate?: string;
}
export interface Slot {
  id: string;
  date: string;
  start: number;
  tasks: Task[];
  chosen: Task | undefined;
  done: boolean;
  duration: number;
}
export interface TaskEdit {
  title: string;
  calendarId?: string;
  date: string;
  start: number;
  minutes: number;
  allDay?: boolean;
  repeat?: EventRepeatChoice;
}
export interface Todo {
  id: string;
  title: string;
  minutes: number;
  done: boolean;
}
export type TodoMutation =
  | { action: "add"; title: string; minutes: number }
  | { action: "rename"; id: string; title: string }
  | { action: "complete" | "reopen" | "delete"; id: string }
  | { action: "schedule"; id: string; event: TaskEdit };
export interface TodoRequest {
  action:
    "list" | "add" | "rename" | "complete" | "reopen" | "delete" | "schedule";
  terms: string[];
  status: "pending" | "completed" | "all";
  items: { title: string; minutes: number }[];
  title: string | null;
  schedule: {
    date: string;
    start: number;
    minutes: number | null;
    allDay: boolean;
  } | null;
}
export interface TodoChange {
  id: string;
  before: Todo | null;
  after: Todo | null;
  event?: TaskEdit;
}
export interface EventDraft extends TaskEdit {
  id: string;
  reservationAllDay: boolean;
  unscheduled?: boolean;
  todoId?: string;
}
export interface GoalEdit {
  color?: GoalColor;
  name: string;
  kind: "project" | "recurring";
  perWeek: number | null;
  steps: Pick<Task, "id" | "title" | "minutes" | "dependsOn">[];
}
export interface RecoveryChange {
  id: string;
  title: string;
  from: string;
  fromStart: number;
  to: string;
  toStart: number;
  minutes: number;
  color?: GoalColor;
  entryType: "task" | "event";
  status: TaskStatus;
}
export interface CalendarState {
  personalCalendar?: PersonalCalendar | null;
  additionalCalendars?: SavedCalendar[];
  version: 1;
  revision: number;
  sample: boolean;
  lastRecoveryDay: string;
  draft: PlannerDraft | null;
  undo: { label: string; before: CalendarState; revision: number } | null;
  recovery: {
    date: string;
    moved: number;
    consolidated: number;
    changes: RecoveryChange[];
    choices: number;
  } | null;
  settings: Settings;
  goals: Goal[];
  tasks: Task[];
  unscheduledGoalTasks?: UnscheduledGoalTask[];
  todos?: Todo[];
  eventSeries?: EventSeries[];
  choices: Record<string, string>;
}
export interface ScheduleOptions {
  later?: boolean;
  today?: string;
  minute?: number;
  projectStart?: GoalTaskTime | null;
}
export interface Account {
  id: string;
  label: string;
}
export interface Model {
  id: string;
  name: string;
}
export interface SessionResponse {
  storage?: "sqlite";
  csrf: string;
  connected: boolean;
  account: Account | null;
  accounts: Account[];
  models: Model[];
  remembered?: boolean;
  notice?: string;
  signOutPending?: boolean;
}
export interface ApiRequests {
  "local-session": undefined;
  "calendar/load": { scope: string };
  "calendar/recovery": { scope: string };
  "calendar/bootstrap": {
    scope: string;
    legacy: unknown;
    legacyError?: boolean;
    legacyBackup?: string;
  };
  "calendar/save": {
    scope: string;
    state: CalendarState;
    expectedVersion: number;
  };
  assistant: {
    scope: string;
    messages: ChatMessage[];
    message: string;
    model?: string;
  };
  "calendar/preview": { scope: string; selectionId: string; ids: string[] };
  "calendar/apply": { scope: string; proposalId: string };
  "todos/preview": { scope: string; selectionId: string; ids: string[] };
  "todos/apply": { scope: string; proposalId: string };
  session: undefined;
  models: undefined;
  "auth/start": { accountId: string | null };
  "auth/disconnect": Record<string, never>;
  plan: { intention: string; model?: string };
}
export interface ApiResponses {
  "local-session": { csrf: string };
  "calendar/load": StoredCalendar;
  "calendar/recovery": { snapshot: CalendarRecoverySnapshot | null };
  "calendar/bootstrap": StoredCalendar;
  "calendar/save": StoredCalendar;
  assistant: AssistantResult;
  "calendar/preview": AssistantResult;
  "calendar/apply": StoredCalendar;
  "todos/preview": AssistantResult;
  "todos/apply": StoredCalendar;
  session: SessionResponse;
  models: { models: Model[] };
  "auth/start": { url: string };
  "auth/disconnect": { revoked: boolean; notice?: string };
  plan: { plan: Plan };
}

export interface StoredCalendar {
  state: CalendarState | null;
  storageVersion: number;
  needsRecovery?: boolean;
}

export interface CalendarRecoverySnapshot {
  state: CalendarState;
  savedAt: string;
}
export interface CalendarReference {
  id: string;
  title: string;
  date: string;
  start: number;
  minutes: number;
  allDay?: boolean;
  status: TaskStatus;
  goalName: string | null;
  recurring: boolean;
}
export interface CalendarMove {
  id: string;
  title: string;
  fromDate: string;
  fromStart: number;
  toDate: string;
  toStart: number;
  minutes: number;
  allDay: boolean;
}
export interface CalendarQuery {
  terms: string[];
  from: string;
  to: string;
  start: number;
  end: number;
  operation: "agenda" | "last" | "count" | "availability";
  completedOnly: boolean;
}
export interface AssistantIntent {
  kind: "support" | "clarify" | "goal" | "event" | "search" | "reschedule" | "todo";
  message: string;
  query: CalendarQuery;
  plan: Plan | null;
  event: TaskEdit | null;
  destination: { from: string; to: string; start: number; end: number };
  todo?: TodoRequest | null;
}
export interface AssistantResult {
  kind:
    | "support"
    | "clarify"
    | "goal"
    | "event"
    | "answer"
    | "selection"
    | "proposal"
    | "todo_answer"
    | "todo_selection"
    | "todo_proposal";
  message: string;
  references: CalendarReference[];
  plan?: Plan;
  event?: TaskEdit;
  selectionId?: string;
  proposalId?: string;
  moves?: CalendarMove[];
  todos?: Todo[];
  todoRequest?: TodoRequest;
  todoChanges?: TodoChange[];
}
