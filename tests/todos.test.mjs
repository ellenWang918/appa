import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as cal from "../dist/runtime/src/calendar.js";
import { openCalendarStore } from "../dist/runtime/server/calendar-store.js";
import { calendarReplacementIsHighImpact } from "../dist/runtime/src/actionPatterns.js";

const today = "2026-10-19";

test("To dos need only a title, reserve no calendar time and remain untouched by catch-up", () => {
  const original = cal.blank(today);
  const state = cal.addTodo(original, "  Book a dentist appointment  ");
  assert.deepEqual(state.todos[0], {
    id: state.todos[0].id,
    title: "Book a dentist appointment",
    minutes: 30,
    done: false,
  });
  assert.equal("date" in state.todos[0], false);
  assert.equal("start" in state.todos[0], false);
  assert.equal(cal.plannedMinutesFor(state, today), 0);
  assert.deepEqual(cal.catchUp(state, "2026-10-21", 540).todos, state.todos);
  assert.deepEqual(cal.undoChange(state).tasks, original.tasks);
  assert.equal(cal.undoChange(state).todos, undefined);
  assert.throws(() => cal.addTodo(original, "  "), /task name/);
  assert.throws(() => cal.addTodo(original, "Task", 0), /duration/);
});

test("Completion can be toggled without assigning a time and Undo restores its status", () => {
  const state = cal.addTodo(cal.blank(today), "Read the article");
  const done = cal.toggleTodo(state, state.todos[0].id);
  assert.equal(done.todos[0].done, true);
  assert.equal(done.tasks.length, 0);
  assert.deepEqual(cal.undoChange(done).todos, state.todos);
  assert.deepEqual(cal.toggleTodo(done, done.todos[0].id).todos, state.todos);
  assert.throws(() => cal.toggleTodo(state, "missing"), /no longer available/);
});

test("A calendar drop preserves a scheduled to do's identity with one atomic Undo", () => {
  let state = cal.addTodo(cal.blank(today), "Make the call");
  state = cal.addTodo(state, "Buy groceries");
  const todo = state.todos[0];
  const next = cal.scheduleTodo(state, todo.id, today, 600, today);
  const event = next.tasks[0];
  assert.equal(event.id, todo.id);
  assert.equal(event.title, todo.title);
  assert.equal(event.start, 600);
  assert.equal(event.minutes, 30);
  assert.equal(event.date, today);
  assert.equal(event.goalId, null);
  assert.equal(event.scheduledTodo, true);
  assert.equal(next.revision, state.revision + 1);
  assert.deepEqual(next.todos, [state.todos[1]]);
  assert.deepEqual(cal.undoChange(next).todos, state.todos);
  assert.deepEqual(cal.undoChange(next).tasks, state.tasks);
  assert.throws(
    () => cal.scheduleTodo(next, todo.id, today, 660, today),
    /unfinished/,
  );
});

test("Scheduled to do styling survives repeat edits, completion and backup reload", () => {
  const state = cal.addTodo(cal.blank(today), "Send invoice");
  const id = state.todos[0].id;
  const scheduled = cal.scheduleTodo(state, id, today, 600, today);
  const repeated = cal.editTask(scheduled, id, {
    title: "Send invoice", date: today, start: 600, minutes: 30, repeat: "daily",
  }, today);
  const withEvent = cal.createEvent(repeated, {
    title: "Team meeting", date: today, start: 660, minutes: 45,
  }, today);
  const restored = cal.validateBackup(JSON.parse(JSON.stringify(withEvent)), today);
  assert.equal(cal.taskFor(restored, id).scheduledTodo, true);
  assert.equal(restored.eventSeries[0].scheduledTodo, true);
  assert.equal(cal.slotsFor(restored, cal.addDays(today, 1))[0].tasks[0].scheduledTodo, true);
  assert.equal(restored.tasks.find(task => task.title === "Team meeting").scheduledTodo, undefined);
  const done = cal.completeTask(restored, id, today);
  assert.equal(cal.taskFor(done, id).scheduledTodo, true);
  assert.equal(cal.taskFor(done, id).status, "done");
  assert.equal(cal.taskFor(cal.reopenTask(done, id), id).status, "pending");
  assert.equal(cal.unscheduleEvent(done, id).todos.find(todo => todo.id === id).done, true);
});

test("Converting an existing repeating event keeps its time and affects one occurrence", () => {
  const nextDay = cal.addDays(today, 1);
  const state = cal.createEvent(cal.blank(today), {
    title: "Ready for work", date: today, start: 600, minutes: 30, repeat: "daily",
  }, today);
  const event = cal.slotsFor(state, nextDay)[0].tasks[0];
  const converted = cal.convertEventToScheduledTodo(state, event.id);
  const restored = cal.validateBackup(JSON.parse(JSON.stringify(converted)), today);

  assert.deepEqual(cal.taskFor(restored, event.id), { ...event, scheduledTodo: true });
  assert.equal(cal.isCalendarTask(event), false);
  assert.equal(cal.isCalendarTask(cal.taskFor(restored, event.id)), true);
  assert.equal(cal.isCalendarTask(cal.seed(today).tasks[0]), true);
  assert.equal(cal.slotsFor(restored, today)[0].tasks[0].scheduledTodo, undefined);
  assert.equal(cal.slotsFor(restored, cal.addDays(today, 2))[0].tasks[0].scheduledTodo, undefined);
  assert.deepEqual(cal.taskFor(cal.undoChange(converted), event.id), event);
});

test("Conflicting, completed or invalid-date drops preserve the original list and calendar", () => {
  let state = cal.addTodo(cal.blank(today), "A task");
  state = cal.createEvent(
    state,
    { title: "Existing", date: today, start: 600, minutes: 60 },
    today,
  );
  const todo = state.todos[0];
  const before = JSON.stringify(state);
  assert.throws(
    () => cal.scheduleTodo(state, todo.id, today, 630, today),
    /overlaps/,
  );
  assert.throws(
    () => cal.scheduleTodo(state, todo.id, "invalid", 660, today),
    /date/,
  );
  assert.equal(JSON.stringify(state), before);
  const done = cal.toggleTodo(state, todo.id);
  assert.throws(
    () => cal.scheduleTodo(done, todo.id, today, 660, today),
    /unfinished/,
  );
});

test("A to do drag preview shares drop validation without creating an event or Undo", () => {
  const busy = cal.createEvent(
    cal.blank(today),
    { title: "Hidden reservation", date: today, start: 600, minutes: 60 },
    today,
  );
  const state = cal.addTodo(cal.togglePersonalCalendar(busy), "Make the call");
  const id = state.todos[0].id;
  const before = structuredClone(state);
  assert.throws(() => cal.validateTodoPlacement(state, id, today, 630), /overlaps/);
  assert.throws(() => cal.validateTodoPlacement(state, id, "invalid", 660), /date/);
  assert.throws(
    () => cal.validateTodoPlacement(cal.toggleTodo(state, id), id, today, 660),
    /unfinished/,
  );
  assert.equal(cal.validateTodoPlacement(state, id, today, 660), undefined);
  assert.deepEqual(state, before);
  const dropped = cal.scheduleTodo(state, id, today, 660, today);
  assert.equal(dropped.tasks.at(-1).id, id);
  assert.equal(dropped.undo.label, "To do scheduled");
});

test("Date-only drops become all-day events; the schedule editor can choose a different duration", () => {
  const state = cal.addTodo(cal.blank(today), "Buy groceries");
  const todo = state.todos[0];
  const allDay = cal.scheduleTodo(state, todo.id, today, 0, today, true);
  assert.equal(cal.allDaySlotsFor(allDay, today)[0].tasks[0].id, todo.id);
  assert.equal(allDay.tasks[0].scheduledTodo, true);
  assert.equal(cal.slotsFor(allDay, today).length, 0);
  assert.equal(allDay.tasks[0].minutes, 1440);
  const timed = cal.scheduleTodo(state, todo.id, today, 600, today, false, {
    title: "Pick up groceries",
    date: today,
    start: 600,
    minutes: 45,
  });
  assert.equal(timed.tasks[0].minutes, 45);
  assert.equal(timed.tasks[0].title, "Pick up groceries");
  assert.deepEqual(
    cal.validateBackup(JSON.parse(JSON.stringify(timed)), today).tasks,
    timed.tasks,
  );
});

test("Scheduling reveals a hidden personal calendar and still validates its reservations", () => {
  let state = cal.addTodo(cal.blank(today), "A task");
  state = cal.createEvent(
    state,
    { title: "Hidden event", date: today, start: 600, minutes: 60 },
    today,
  );
  state.personalCalendar = {
    ...cal.personalCalendarFor(state),
    visible: false,
  };
  const todo = state.todos[0];
  assert.throws(
    () => cal.scheduleTodo(state, todo.id, today, 615, today),
    /overlaps/,
  );
  const next = cal.scheduleTodo(state, todo.id, today, 720, today);
  assert.equal(next.personalCalendar.visible, true);
  assert.equal(cal.undoChange(next).personalCalendar.visible, false);
});

test("To dos survive backup/import and malformed or duplicate records are rejected", () => {
  let state = cal.addTodo(cal.blank(today), "Read");
  state = cal.toggleTodo(state, state.todos[0].id);
  assert.deepEqual(
    cal.validateBackup(JSON.parse(JSON.stringify(state)), today).todos,
    state.todos,
  );
  assert.deepEqual(
    cal.importBackup(cal.blank(today), state, today).todos,
    state.todos,
  );
  assert.equal(cal.validateBackup(cal.blank(today), today).todos, undefined);
  for (const patch of [
    null,
    {},
    [{ ...state.todos[0], done: "yes" }],
    [{ ...state.todos[0], minutes: -1 }],
    [state.todos[0], state.todos[0]],
  ])
    assert.throws(
      () => cal.validateBackup({ ...state, todos: patch }, today),
      /to do list/,
    );
  const scheduled = cal.scheduleTodo(
    cal.toggleTodo(state, state.todos[0].id),
    state.todos[0].id,
    today,
    600,
    today,
  );
  assert.throws(
    () => cal.validateBackup({ ...scheduled, todos: state.todos }, today),
    /to do list/,
  );
});

test("Clearing protects personal to dos, removes them with the calendar and supports Undo", () => {
  const state = cal.addTodo(cal.blank(today), "Keep this");
  assert.equal(calendarReplacementIsHighImpact(state), true);
  const cleared = cal.resetWorkspace(state, today);
  assert.equal(cleared.todos?.length ?? 0, 0);
  assert.deepEqual(cal.undoChange(cleared).todos, state.todos);
});

test("SQLite saves and reopens unscheduled items and completion status", () => {
  const directory = mkdtempSync(join(tmpdir(), "appa-todos-"));
  let store;
  try {
    store = openCalendarStore(directory);
    const state = cal.addTodo(cal.blank(today), "A saved task");
    const saved = store.save(
      "main",
      cal.toggleTodo(state, state.todos[0].id),
      0,
    );
    assert.equal(saved.state.todos[0].done, true);
    store.close();
    store = openCalendarStore(directory);
    assert.deepEqual(store.load("main").state.todos, saved.state.todos);
  } finally {
    store?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
