import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEventInput } from "../dist/runtime/src/eventComposer.js";

const today = "2026-10-28";
const parse = (text, date = today) => parseEventInput(text, date);

test("Daily phrases keep a repeat chip and use today when no date is given", () => {
  for (const [text, phrase, date, start] of [
    ["Stretch every day at 09:00", "every day", today, 540],
    ["Stretch every morning at 6", "every morning", today, 360],
    ["Stretch every morning 9:00", "every morning", today, 540],
    ["Stretch every evening at 6", "every evening", today, 1080],
    ["Stretch tomorrow at 9am every day", "every day", "2026-10-29", 540],
  ]) {
    const result = parse(text);
    assert.equal(result.issue, null, text);
    assert.deepEqual(result.event, {
      title: "Stretch", date, start, minutes: 30, allDay: false, repeat: "daily",
    });
    const chip = result.tokens.find(({ kind }) => kind === "repeat");
    assert.equal(text.slice(chip.start, chip.end), phrase);
  }

  const incomplete = parse("Stretch every morning");
  assert.equal(incomplete.event, null);
  assert.match(incomplete.issue, /^Add a time/);
  assert.deepEqual(incomplete.tokens.map(({ kind }) => kind), ["repeat"]);

  const batch = parse("Stretch every morning at 6 and Walk every evening at 7");
  assert.equal(batch.issue, null);
  assert.deepEqual(batch.events.map(({ title, date, start, repeat }) => [
    title, date, start, repeat,
  ]), [
    ["Stretch", today, 360, "daily"],
    ["Walk", today, 1140, "daily"],
  ]);
});

test("A date list shares the title and time range across separate events", () => {
  const date = "2026-11-15";
  const text = "part time work tomorrow and Tuesday from 11:00 to 16:00";
  const result = parse(text, date);
  assert.equal(result.issue, null);
  assert.equal(result.event, null);
  assert.deepEqual(
    result.events,
    ["2026-11-16", "2026-11-17"].map((day) => ({
      title: "part time work",
      date: day,
      start: 660,
      minutes: 300,
      allDay: false,
      repeat: "none",
    })),
  );
  assert.deepEqual(
    result.tokens
      .filter((token) => token.kind === "date")
      .map((token) => token.date),
    ["2026-11-16", "2026-11-17"],
  );
  const deduplicated = parse("work tomorrow and Monday at 11:00", date);
  assert.equal(deduplicated.event.title, "work");
  assert.equal(deduplicated.events, undefined);
  const list = parse("Leave Monday, 2026-11-20, and Tuesday all day", date);
  assert.deepEqual(
    list.events.map((event) => event.date),
    ["2026-11-16", "2026-11-20", "2026-11-17"],
  );
  assert.ok(list.events.every((event) => event.allDay));
});

test("Separate entries keep their own titles, schedules and inline tag offsets", () => {
  for (const separator of ["; ", "\n", " and "]) {
    const text = `Lunch tomorrow at noon${separator}Work Friday from 13:00 to 18:00`;
    const result = parse(text);
    assert.equal(result.issue, null, text);
    assert.deepEqual(
      result.events.map(({ title, start, minutes }) => [title, start, minutes]),
      [
        ["Lunch", 720, 30],
        ["Work", 780, 300],
      ],
    );
    const range = result.groups[1].tokens.find((token) => token.range);
    assert.equal(text.slice(range.start, range.range.startEnd), "from 13:00");
    assert.equal(text.slice(range.range.endStart, range.end), "18:00");
  }
});

test("Ambiguous alternatives and incomplete batches cannot create a partial event", () => {
  for (const text of [
    "Work tomorrow or Friday at noon",
    "Work tomorrow morning and Friday evening at 6",
    "Lunch tomorrow at noon; Work Friday",
    "Lunch; Work Friday at noon",
    "Lunch tomorrow at noon and Work Friday",
  ]) {
    const result = parse(text);
    assert.ok(result.issue, text);
    assert.equal(result.event, null, text);
    assert.equal(result.events, undefined, text);
  }
  const question = parse("What is on tomorrow; Work Friday at noon");
  assert.equal(question.candidate, false);
});

test("Inline composition extracts the reference event and preserves exact token offsets", () => {
  const text = "Review launch notes Fri 2:55 PM for 45 min";
  const result = parse(text);
  assert.equal(result.issue, null);
  assert.deepEqual(result.event, {
    title: "Review launch notes",
    date: "2026-10-30",
    start: 895,
    minutes: 45,
    allDay: false,
    repeat: "none",
  });
  assert.deepEqual(
    result.tokens.map((item) => item.kind),
    ["date", "time", "duration"],
  );
  for (const [index, item] of result.tokens.entries()) {
    assert.equal(text.slice(item.start, item.end), item.text);
    if (index) assert.ok(result.tokens[index - 1].end <= item.start);
  }
  assert.equal(text, "Review launch notes Fri 2:55 PM for 45 min");
});

test("Event title extraction removes scheduling syntax but keeps ordinary title words", () => {
  for (const [text, title] of [
    [
      "Add lunch with Alex on tomorrow at 2pm for 45 minutes",
      "lunch with Alex",
    ],
    ["Can you add an event called Lunch tomorrow at 14:00?", "Lunch"],
    [
      "Please create event Review launch notes on Friday at 14:55",
      "Review launch notes",
    ],
    ["Schedule meeting with Alex tomorrow at 9am", "meeting with Alex"],
    ["Prepare for launch on 30 October at 10:00", "Prepare for launch"],
    ["Lunch, tomorrow at noon, with Alex", "Lunch, with Alex"],
  ])
    assert.equal(parse(text).event?.title, title, text);
  assert.equal(parse("tomorrow at noon").event.title, "New event");
});

test("Dates are resolved from the caller's calendar day and exact numeric dates are validated", () => {
  assert.equal(
    parse("Lunch tomorrow at noon", "2026-12-31").event.date,
    "2027-01-01",
  );
  assert.equal(
    parse("Lunch this Friday at noon", "2026-10-30").event.date,
    "2026-10-30",
  );
  assert.equal(
    parse("Lunch Friday at noon", "2026-10-30").event.date,
    "2026-11-06",
  );
  assert.equal(
    parse("Lunch day after tomorrow at noon").event.date,
    "2026-10-30",
  );
  assert.equal(parse("Lunch on 30/10 at 12:00").event.date, "2026-10-30");
  assert.equal(
    parse("Lunch on October 30, 2026 at noon").event.date,
    "2026-10-30",
  );
  assert.equal(
    parse("Lunch on 30th Oct 2026 at noon").event.date,
    "2026-10-30",
  );
  assert.equal(parse("Lunch on 1 January at noon").event.date, "2027-01-01");
  assert.equal(parse("Holiday 2028-02-29 all day").event.date, "2028-02-29");
  for (const text of [
    "Lunch 2026-02-30 at noon",
    "Lunch 31/11 at noon",
    "Lunch 3/4 at noon",
    "Lunch on February 29 2027 at noon",
  ])
    assert.equal(parse(text).event, null, text);
});

test("Tonight uses the calendar's current date and defaults unqualified times to PM", () => {
  for (const [text, start, minutes = 30] of [
    ["Dinner tonight at 7", 1140],
    ["Dinner tonight 7", 1140],
    ["Dinner at 7:30 tonight", 1170],
    ["Dinner tonight 7–9", 1140, 120],
    ["Dinner tonight from 7 to 9:30", 1140, 150],
    ["Dinner tonight at 12", 720],
    ["Dinner tonight at 19:30", 1170],
    ["Dinner tonight at 7am", 420],
  ]) {
    const result = parse(text, "2026-12-31");
    assert.equal(result.issue, null, text);
    assert.deepEqual(result.event, {
      title: "Dinner",
      date: "2026-12-31",
      start,
      minutes,
      allDay: false,
      repeat: "none",
    });
    assert.deepEqual(result.tokens.map(({ kind }) => kind).sort(), [
      "date",
      "time",
    ]);
  }
  assert.equal(parse("Dinner tonight").details.date, today);
  assert.equal(parse("Dinner tonight").event, null);
  assert.equal(parse("Dinner today at 7").event, null);
  assert.equal(parse("What is on tonight at 7?").candidate, false);
});

test("Relative dates and day parts resolve together into date and time chips", () => {
  for (const [text, date, start] of [
    ["Review tomorrow morning at 6", "2026-11-16", 360],
    ["Review tomorrow morning 6:30", "2026-11-16", 390],
    ["Review tomorrow afternoon at 3", "2026-11-16", 900],
    ["Review at 6 tomorrow evening", "2026-11-16", 1080],
    ["Review this morning at 6", "2026-11-15", 360],
    ["Review day after tomorrow morning at 6", "2026-11-17", 360],
    ["Review tomorrow morning at 6pm", "2026-11-16", 1080],
  ]) {
    const result = parse(text, "2026-11-15");
    assert.equal(result.event?.date, date, text);
    assert.equal(result.event?.start, start, text);
    assert.equal(result.event?.title, "Review", text);
    assert.equal(result.tokens.length, 2, text);
  }
  assert.equal(parse("Review tomorrow morning").event, null);
});

test("Explicit clock ranges, durations, repeats and all-day events become one bounded event", () => {
  assert.equal(parse("Review tomorrow at 12am").event.start, 0);
  assert.equal(parse("Review tomorrow at 12pm").event.start, 720);
  assert.equal(parse("Review tomorrow at 14").event.start, 840);
  assert.equal(parse("Review tomorrow at 14:00").event.minutes, 30);
  assert.equal(parse("Review tomorrow at 2–3pm").event.minutes, 60);
  assert.equal(parse("Review tomorrow from 23:30 to 00:00").event.minutes, 30);
  assert.equal(parse("Review tomorrow 23:30–24:00").event.minutes, 30);
  assert.equal(parse("Review tomorrow at 9am for 1h30m").event.minutes, 90);
  assert.equal(
    parse("Review tomorrow at 9am for 1 hour and 15 minutes").event.minutes,
    75,
  );
  assert.equal(parse("Review tomorrow at 9am for 1.5 hours").event.minutes, 90);
  assert.equal(parse("Review every Friday at 9am").event.repeat, "weekly");
  assert.equal(
    parse("Review tomorrow at 9am every two weeks").event.repeat,
    "fortnightly",
  );
  assert.deepEqual(parse("Holiday tomorrow all day yearly").event, {
    title: "Holiday",
    date: "2026-10-29",
    start: 0,
    minutes: 1440,
    allDay: true,
    repeat: "yearly",
  });
});

test("Incomplete, ambiguous and invalid event-like input stays in the composer", () => {
  for (const text of [
    "Lunch tomorrow",
    "Lunch at 2pm",
    "Lunch tomorrow at 2",
    "Lunch Friday or Saturday at 2pm",
    "Lunch tomorrow at 2pm or 4pm",
    "Lunch tomorrow at 25:00",
    "Lunch tomorrow at 13pm",
    "Lunch tomorrow at 2:75pm",
    "Lunch tomorrow at 23:50",
    "Lunch tomorrow 11pm–1am",
    "Lunch tomorrow at 14:00–15:00 for 45 min",
    "Lunch tomorrow at 14:00 for 2 min",
    "Lunch tomorrow at 14:00 for 1.01 hours",
    "Lunch tomorrow at 14:00 for 45",
    "Lunch tomorrow all day at 2pm",
    "Lunch tomorrow at 2pm weekly daily",
    "Lunch tomorrow at 2pm for 30min and 45min",
    "Lunch in 30 minutes",
    "Lunch tomorrow at 2pm for -30 minutes",
    "Lunch tomorrow at 2pm for 30–45 minutes",
    "Lunch tomorrow at 14:00:00",
    "Lunch tomorrow at 2pm PST",
    "Lunch tomorrow at 2pm every weekday",
    "Lunch tomorrow at 2pm every 2 days",
  ]) {
    const result = parse(text);
    assert.equal(result.candidate, true, text);
    assert.equal(result.event, null, text);
    assert.ok(result.issue, text);
  }
  assert.equal(parse("Lunch tomorrow").details.date, "2026-10-29");
  assert.equal(parse("Lunch at 2pm").details.start, 840);
});

test("Weekly volunteering accepts a Wednesday typo and previews the inferred afternoon finish", () => {
  const result = parse(
    "i need to volunteering on every wendesday from 11:00 to 5:30",
    "2026-11-15",
  );
  assert.deepEqual(result.event, {
    title: "volunteering",
    date: "2026-11-18",
    start: 660,
    minutes: 390,
    allDay: false,
    repeat: "weekly",
  });
  assert.equal(result.tokens[0].text, "on every wendesday");
  assert.equal(result.tokens[1].range.end, 1050);
  assert.equal(parse("Volunteering tomorrow from 11:00 to 05:30").event, null);
  assert.equal(parse("Volunteering tomorrow from 11:00 to 5:30am").event, null);
  assert.equal(parse("Volunteering tomorrow from 23:00 to 5:30").event, null);
  assert.equal(
    parse("Volunteering tomorrow from 4:00 to 5:30").event.minutes,
    90,
  );
});

test("A range keeps exact raw spans for its two visible time tags", () => {
  for (const [raw, start, gap, end, endMinute] of [
    ["from 11:00 to 15:30", "from 11:00", " to ", "15:30", 930],
    ["11:00–5:30", "11:00", "–", "5:30", 1050],
    ["from 11:00 am until 3:30 pm", "from 11:00 am", " until ", "3:30 pm", 930],
  ]) {
    const text = `Volunteering tomorrow ${raw}`;
    const token = parse(text).tokens.find((token) => token.kind === "time");
    assert.equal(text.slice(token.start, token.range.startEnd), start);
    assert.equal(text.slice(token.range.startEnd, token.range.endStart), gap);
    assert.equal(text.slice(token.range.endStart, token.end), end);
    assert.equal(token.range.start, 660);
    assert.equal(token.range.end, endMinute);
  }
});

test("A known range start stays tagged while the end is incomplete or invalid", () => {
  for (const end of ["", "1", "1:", "15:", "15:3", "1pm", "15:30p"]) {
    const text = `appointment tomorrow from 2pm to ${end}`;
    const result = parse(text);
    assert.equal(result.event, null, text);
    assert.ok(result.issue, text);
    const time = result.tokens.find((token) => token.kind === "time");
    assert.equal(text.slice(time.start, time.range.startEnd), "from 2pm", text);
    assert.equal(time.range.start, 840, text);
    assert.equal(time.range.end, null, text);
  }

  for (const start of ["2pm", "14:00"]) {
    const result = parse(`appointment tomorrow from ${start} to 3:30pm`);
    assert.equal(result.event.start, 840);
    assert.equal(result.event.minutes, 90);
    assert.equal(
      result.tokens.find((token) => token.kind === "time").range.end,
      930,
    );
  }
});

test("Calendar questions, management commands and to-do scheduling cannot create new events", () => {
  for (const text of [
    "What is on tomorrow at 2pm?",
    "When was my last haircut?",
    "Show tomorrow at 2pm",
    "Please move lunch tomorrow at 2pm",
    "Can you delete lunch tomorrow at 2pm",
    "Reschedule lunch tomorrow at 2pm",
    "Mark lunch tomorrow at 2pm complete",
    "Schedule my to do call Mum tomorrow at 2pm",
    "Schedule call Mum from my list tomorrow at 2pm",
    "Schedule it tomorrow at 2pm",
    "Make it tomorrow at 2pm",
    "Schedule this task tomorrow at 2pm",
    "Add milk to my todo list",
    "Add a goal to learn French tomorrow at 2pm",
    "Help me plan my week tomorrow at 2pm",
    "Hello Appa",
  ]) {
    const result = parse(text);
    assert.equal(result.candidate, false, text);
    assert.equal(result.event, null, text);
    assert.deepEqual(result.tokens, [], text);
  }
});
