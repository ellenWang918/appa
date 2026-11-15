import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type {
  CalendarRecoverySnapshot,
  CalendarState,
  StoredCalendar,
  Task,
} from "../src/types.js";
import { calendarForEvent, validateBackup } from "../src/calendar.js";

export class CalendarConflict extends Error {}
const historyByteBudget = 32 * 1024 * 1024;
const historyCountLimit = 100;
export function calendarScope(value: unknown) {
  if (value !== "main" && value !== "reference")
    throw new Error("Choose a valid calendar workspace.");
  return value;
}
export function openCalendarStore(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(directory, "calendar.sqlite"));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS workspace (scope TEXT PRIMARY KEY, version INTEGER NOT NULL, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS migration_backup (scope TEXT PRIMARY KEY, source TEXT NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event (scope TEXT NOT NULL REFERENCES workspace(scope), id TEXT NOT NULL, date TEXT NOT NULL, start INTEGER NOT NULL, search_text TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(scope,id));
    CREATE INDEX IF NOT EXISTS event_date ON event(scope,date,start);
    CREATE TABLE IF NOT EXISTS goal (scope TEXT NOT NULL REFERENCES workspace(scope), id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(scope,id));
    CREATE TABLE IF NOT EXISTS event_series (scope TEXT NOT NULL REFERENCES workspace(scope), id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(scope,id));
    CREATE TABLE IF NOT EXISTS change_history (id INTEGER PRIMARY KEY, scope TEXT NOT NULL, previous_state TEXT NOT NULL, created TEXT NOT NULL, byte_size INTEGER);
    CREATE INDEX IF NOT EXISTS change_history_scope ON change_history(scope, id);
    CREATE TABLE IF NOT EXISTS proposal (id TEXT PRIMARY KEY, scope TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, expires INTEGER NOT NULL);
    PRAGMA user_version=1;
  `);
  const historyColumns = db.prepare("PRAGMA table_info(change_history)").all();
  if (!historyColumns.some(({ name }) => name === "byte_size"))
    db.exec("ALTER TABLE change_history ADD COLUMN byte_size INTEGER");
  const backfillHistorySizes = db.prepare(
    "UPDATE change_history SET byte_size = length(CAST(previous_state AS BLOB)) WHERE scope=? AND byte_size IS NULL",
  );
  // Keep the most recent checkpoint even if one calendar exceeds the budget.
  const pruneHistory = db.prepare(`
    WITH hourly AS (
      SELECT id,
             row_number() OVER (PARTITION BY substr(created, 1, 13) ORDER BY id DESC) AS hour_rank
      FROM change_history WHERE scope=?
    ),
    ranked AS (
      SELECT history.id, row_number() OVER (ORDER BY history.id DESC) AS newest,
             sum(coalesce(history.byte_size, length(CAST(history.previous_state AS BLOB))))
               OVER (ORDER BY history.id DESC ROWS UNBOUNDED PRECEDING) AS retained_bytes
      FROM hourly JOIN change_history AS history ON history.id=hourly.id
      WHERE hourly.hour_rank=1
    )
    DELETE FROM change_history
    WHERE scope=? AND id NOT IN (
      SELECT id FROM ranked WHERE newest=1 OR (newest<=? AND retained_bytes<=?)
    )
  `);
  function load(scope: string): StoredCalendar {
    const row = db
      .prepare("SELECT version,state FROM workspace WHERE scope=?")
      .get(scope);
    if (!row) return { storageVersion: 0, state: null };
    try {
      return {
        storageVersion: Number(row.version),
        state: validateBackup(JSON.parse(String(row.state))),
      };
    } catch {
      throw new Error(
        "The saved calendar could not be read. You can export an earlier recovery snapshot.",
      );
    }
  }
  function save(
    scope: string,
    input: unknown,
    expectedVersion: number,
    migration?: unknown,
  ): StoredCalendar {
    const state = validateBackup(input);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)
      throw new Error("Refresh the calendar before saving.");
    db.exec("BEGIN IMMEDIATE");
    try {
      const previous = db
        .prepare("SELECT version,state FROM workspace WHERE scope=?")
        .get(scope);
      if ((previous ? Number(previous.version) : 0) !== expectedVersion)
        throw new CalendarConflict(
          "The calendar changed in another window. Export your current work, then reload before trying again.",
        );
      const previousState = previous ? String(previous.state) : undefined;
      const before = previousState
        ? (JSON.parse(previousState) as CalendarState)
        : undefined;
      if (previousState) {
        const created = new Date().toISOString();
        const latest = db.prepare(
          "SELECT created FROM change_history WHERE scope=? ORDER BY id DESC LIMIT 1",
        ).get(scope);
        if (
          before?.revision !== state.revision ||
          String(latest?.created ?? "").slice(0, 13) !== created.slice(0, 13)
        )
          db.prepare(
            "INSERT INTO change_history(scope,previous_state,created,byte_size) VALUES (?,?,?,?)",
          ).run(scope, previousState, created, Buffer.byteLength(previousState));
      }
      const version = expectedVersion + 1;
      db.prepare(
        "INSERT INTO workspace(scope,version,state) VALUES (?,?,?) ON CONFLICT(scope) DO UPDATE SET version=excluded.version,state=excluded.state",
      ).run(scope, version, JSON.stringify(state));
      if (migration !== undefined)
        db.prepare(
          "INSERT OR IGNORE INTO migration_backup(scope,source,created) VALUES (?,?,?)",
        ).run(
          scope,
          typeof migration === "string" ? migration : JSON.stringify(migration),
          new Date().toISOString(),
        );
      const previousGoals = new Map(
        before?.goals.map((goal) => [goal.id, goal.name]),
      );
      const nextGoals = new Map(
        state.goals.map((goal) => [goal.id, goal.name]),
      );
      const eventRow = (
        task: Task,
        goals: Map<string, string>,
        source: CalendarState,
      ) => ({
        data: JSON.stringify(task),
        search: `${task.title} ${(task.goalId === null ? calendarForEvent(source, task)?.name : goals.get(task.goalId)) ?? ""}`,
      });
      const oldEvents = new Map(
        before?.tasks.map((task) => [
          task.id,
          eventRow(task, previousGoals, before),
        ]),
      );
      const newIds = new Set(state.tasks.map((task) => task.id));
      const removeEvent = db.prepare(
        "DELETE FROM event WHERE scope=? AND id=?",
      );
      for (const taskId of oldEvents.keys())
        if (!newIds.has(taskId)) removeEvent.run(scope, taskId);
      const insertEvent = db.prepare(
        "INSERT INTO event(scope,id,date,start,search_text,data) VALUES (?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET date=excluded.date,start=excluded.start,search_text=excluded.search_text,data=excluded.data",
      );
      for (const task of state.tasks) {
        const row = eventRow(task, nextGoals, state);
        const old = oldEvents.get(task.id);
        if (old?.data !== row.data || old?.search !== row.search)
          insertEvent.run(
            scope,
            task.id,
            task.date,
            task.start,
            row.search,
            row.data,
          );
      }
      function syncRecords(
        table: "goal" | "event_series",
        oldRecords: { id: string }[],
        records: { id: string }[],
      ) {
        const old = new Map(
          oldRecords.map((record) => [record.id, JSON.stringify(record)]),
        );
        const ids = new Set(records.map((record) => record.id));
        const remove = db.prepare(
          `DELETE FROM ${table} WHERE scope=? AND id=?`,
        );
        for (const recordId of old.keys())
          if (!ids.has(recordId)) remove.run(scope, recordId);
        const upsert = db.prepare(
          `INSERT INTO ${table}(scope,id,data) VALUES (?,?,?) ON CONFLICT(scope,id) DO UPDATE SET data=excluded.data`,
        );
        for (const record of records) {
          const json = JSON.stringify(record);
          if (old.get(record.id) !== json) upsert.run(scope, record.id, json);
        }
      }
      syncRecords("goal", before?.goals ?? [], state.goals);
      syncRecords(
        "event_series",
        before?.eventSeries ?? [],
        state.eventSeries ?? [],
      );
      pruneHistory.run(scope, scope, historyCountLimit, historyByteBudget);
      backfillHistorySizes.run(scope);
      db.exec("COMMIT");
      return { state, storageVersion: version };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return {
    load,
    save,
    latestRecovery(scope: string): CalendarRecoverySnapshot | null {
      const checkpoints = db.prepare(
        "SELECT previous_state, created FROM change_history WHERE scope=? ORDER BY id DESC",
      ).iterate(scope);
      for (const checkpoint of checkpoints) {
        try {
          const savedAt = new Date(String(checkpoint.created)).toISOString();
          const state = validateBackup(JSON.parse(String(checkpoint.previous_state)));
          return { state, savedAt };
        } catch {
          // Individual damaged checkpoints do not prevent exporting an older one.
        }
      }
      return null;
    },
    bootstrap(
      scope: string,
      legacy: unknown,
      legacyError = false,
      legacyBackup?: string,
    ) {
      const current = load(scope);
      if (current.state) return current;
      if (legacyError) return { ...current, needsRecovery: true };
      return save(scope, legacy, 0, legacyBackup ?? legacy);
    },
    matchingTasks(
      scope: string,
      terms: string[],
      from: string,
      to: string,
    ): Task[] {
      const clause = terms.length
        ? ` AND (${terms.map(() => "instr(lower(search_text),lower(?))>0").join(" OR ")})`
        : "";
      return db
        .prepare(
          `SELECT data FROM event WHERE scope=? AND date>=? AND date<=?${clause} ORDER BY date,start`,
        )
        .all(scope, from, to, ...terms)
        .map((row) => JSON.parse(String(row.data)) as Task);
    },
    putProposal(scope: string, kind: string, data: unknown, version: number) {
      const id = randomUUID();
      db.prepare("DELETE FROM proposal WHERE expires<?").run(Date.now());
      db.prepare(
        "INSERT INTO proposal(id,scope,version,kind,data,expires) VALUES (?,?,?,?,?,?)",
      ).run(
        id,
        scope,
        version,
        kind,
        JSON.stringify(data),
        Date.now() + 30 * 60_000,
      );
      return id;
    },
    proposal(scope: string, id: string, kind: string) {
      const row = db
        .prepare(
          "SELECT version,data FROM proposal WHERE id=? AND scope=? AND kind=? AND expires>?",
        )
        .get(id, scope, kind, Date.now());
      if (!row)
        throw new Error(
          "This proposal expired. Ask appa for a fresh proposal.",
        );
      if (Number(row.version) !== load(scope).storageVersion)
        throw new CalendarConflict(
          "The calendar changed since this proposal. Ask appa to prepare new times before applying changes.",
        );
      return {
        data: JSON.parse(String(row.data)) as unknown,
        version: Number(row.version),
      };
    },
    removeProposal(id: string) {
      db.prepare("DELETE FROM proposal WHERE id=?").run(id);
    },
    close() {
      db.close();
    },
  };
}
export type CalendarStore = ReturnType<typeof openCalendarStore>;
