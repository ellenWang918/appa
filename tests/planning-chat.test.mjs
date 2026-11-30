import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assistantChatHistory,
  parseChatComposerInput,
} from "../dist/runtime/src/planningChat.js";

test("Scheduling details answer an open chat question while named events can still be added directly", () => {
  const today = "2026-11-15";
  for (const reply of [
    "Every Sunday at 9 am",
    "Tomorrow at 9 am and weekly",
    "Every Sunday morning at 9",
  ]) {
    assert.equal(parseChatComposerInput(reply, today, true).candidate, false);
    assert.equal(parseChatComposerInput(reply, today, false).candidate, true);
  }

  const named = parseChatComposerInput(
    "Check peace lily every Sunday at 9 am",
    today,
    true,
  );
  assert.equal(named.event.title, "Check peace lily");
  assert.equal(named.event.repeat, "weekly");
});

test("Support messages with dates stay in chat while explicit events can still be added", () => {
  const today = "2026-11-30";
  const initial =
    "I told a client I'd send them a design update yesterday. I didn't. I've opened the file three times today.";
  const followup =
    "I still didn't send it. I think I got stuck on the idea of promising tomorrow.";
  assert.equal(parseChatComposerInput(initial, today, false).candidate, false);
  assert.equal(parseChatComposerInput(followup, today, true).candidate, false);
  assert.equal(
    parseChatComposerInput("Tomorrow at 9 am", today, true).candidate,
    false,
  );
  const scheduled = parseChatComposerInput(
    "Schedule a design review tomorrow at 9 am",
    today,
    true,
  );
  assert.equal(scheduled.event.title, "a design review");
  assert.equal(scheduled.event.start, 9 * 60);
});

test("Calendar chat retains the first request, recent clarification and the actual editable proposal for follow-ups", () => {
  const messages = [{ role: "user", text: "Run five kilometres" }];
  for (let index = 0; index < 12; index++)
    messages.push({ role: "assistant", text: `Clarification ${index}` });
  const original = structuredClone(messages);
  const draft = {
    goalName: "Run 5k",
    tasks: [{ title: "Walk for ten minutes", minutes: 10, dependsOn: [] }],
    kind: "project",
    perWeek: null,
    clarification: null,
  };
  const history = assistantChatHistory(messages, { plan: draft });
  assert.equal(history.length, 8);
  assert.equal(history[0].text, "Run five kilometres");
  assert.match(history.at(-1).text, /Walk for ten minutes/);
  assert.match(history.at(-1).text, /not saved/);
  assert.ok(history.every((message) => message.text.length <= 4000));
  assert.deepEqual(messages, original);
});
test("To do chat follow-ups include the reviewed item and unsaved requested action", () => {
  const messages = [
    { role: "user", text: "Rename buy milk" },
    { role: "assistant", text: "Review these changes" },
  ];
  const history = assistantChatHistory(messages, {
    todoRequest: {
      action: "rename",
      terms: ["buy milk"],
      status: "pending",
      title: "Buy oat milk",
      items: [],
      schedule: null,
    },
    todoChanges: [
      {
        id: "one",
        before: { id: "one", title: "Buy milk", minutes: 30, done: false },
        after: { id: "one", title: "Buy oat milk", minutes: 30, done: false },
      },
    ],
  });
  assert.match(history.at(-1).text, /Buy oat milk/);
  assert.match(history.at(-1).text, /not saved/);
  assert.match(history.at(-1).text, /rename/);
});
