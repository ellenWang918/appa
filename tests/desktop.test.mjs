import * as c from "../dist/runtime/src/calendar.js";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startLocalApp } from "../dist/runtime/desktop/local-server.js";
import { isAllowedExternal } from "../dist/runtime/desktop/policy.js";
import { createChatgptService } from "../dist/runtime/server/chatgpt.js";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createCredentialStore } from "../dist/runtime/server/credential-store.js";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const cleanupRoots = [];
after(async () => {
  for (const root of cleanupRoots) {
    assert.ok(
      path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep),
    );
    await rm(root, { recursive: true, force: true });
  }
});

const deviceSecret = "test-private-desktop-session-1234567890";
const deviceCookie = "calendar-device=" + deviceSecret;
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "goal-calendar-test-"));
  cleanupRoots.push(root);
  const staticRoot = path.join(root, "public"),
    dataRoot = path.join(root, "data");
  await mkdir(path.join(staticRoot, "assets"), { recursive: true });
  await writeFile(
    path.join(staticRoot, "index.html"),
    "<!doctype html><title>Calendar</title>",
  );
  await writeFile(
    path.join(staticRoot, "assets", "app.js"),
    "export const calendar = true;",
  );
  return { staticRoot, dataRoot, deviceSecret };
}
test("Desktop serves only its own authenticated loopback session and blocks cross-origin requests", async (t) => {
  const runtime = await startLocalApp(await fixture(t));
  t.after(() => runtime.close());
  assert.equal((await fetch(runtime.origin)).status, 403);
  assert.equal((await fetch(runtime.origin + "/api/session")).status, 403);
  const headers = { Cookie: deviceCookie };
  const page = await fetch(runtime.origin, { headers });
  assert.equal(page.status, 200);
  assert.match(
    page.headers.get("content-security-policy"),
    /script-src 'self'/,
  );
  assert.equal(
    (await fetch(runtime.origin + "/assets/app.js", { headers })).status,
    200,
  );
  assert.equal(
    (
      await fetch(
        runtime.origin + "/assets/%2e%2e%2f%2e%2e%2fdata/desktop.json",
        { headers },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await fetch(runtime.origin, {
        headers: { ...headers, Origin: "https://example.com" },
      })
    ).status,
    403,
  );
  const session = await fetch(runtime.origin + "/api/session", { headers });
  assert.equal(session.status, 200);
  const connection = await session.json();
  assert.equal(connection.connected, false);
  assert.equal(connection.account, null);
  const cookie = session.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (
      await fetch(runtime.origin + "/api/auth/start", {
        method: "POST",
        headers: { Cookie: deviceCookie + "; " + cookie },
        body: "{}",
      })
    ).status,
    403,
  );
});
test("Desktop keeps its storage origin and host ID stable across restarts", async (t) => {
  const options = await fixture(t);
  const first = await startLocalApp(options);
  const origin = first.origin;
  const metadataPath = path.join(
    options.dataRoot,
    "connection",
    "registrations.json",
  );
  const firstId = JSON.parse(await readFile(metadataPath, "utf8")).hostId;
  await first.close();
  const second = await startLocalApp(options);
  t.after(() => second.close());
  assert.equal(second.origin, origin);
  assert.equal(
    JSON.parse(await readFile(metadataPath, "utf8")).hostId,
    firstId,
  );
});
test("Desktop refuses an occupied saved port instead of changing the calendar's storage origin", async (t) => {
  const options = await fixture(t);
  const first = await startLocalApp(options);
  t.after(() => first.close());
  await assert.rejects(() => startLocalApp(options), /saved local address/);
});
test("External links allow official sign-in/docs and this repository, rejecting executable and lookalike URLs", () => {
  for (const value of [
    "https://auth.openai.com/authorize?state=test",
    "https://developers.openai.com/siwc/token-sharing-open-source",
    "https://github.com/ellenWang918/appa/releases",
  ])
    assert.equal(isAllowedExternal(value), true);
  for (const value of [
    "file:///C:/Windows/system32/cmd.exe",
    "javascript:alert(1)",
    "https://auth.openai.com.evil.example/",
    "https://auth.openai.com@evil.example/",
    "https://auth.openai.com:8443/",
    "http://auth.openai.com/",
    "https://github.com/other/repo",
  ])
    assert.equal(isAllowedExternal(value), false);
});

for (const requireCallbackCookie of [true, false]) {
  test(`OAuth callback ${requireCallbackCookie ? "in browser mode requires its session cookie" : "from a desktop's system browser is bound by state and PKCE"}`, async (t) => {
    const { dataRoot } = await fixture(t);
    const service = createChatgptService({
      requireCallbackCookie,
      requestFetch: async (url) => {
        assert.equal(
          url,
          "https://auth.openai.com/.well-known/openid-configuration",
        );
        return Response.json({
          issuer: "https://auth.openai.com",
          authorization_endpoint: "https://auth.openai.com/authorize",
          token_endpoint: "https://auth.openai.com/token",
          jwks_uri: "https://auth.openai.com/jwks",
        });
      },
    });
    await service.initialize(dataRoot);
    const server = createServer((req, res) =>
      service.handle(req, res, () => res.end()),
    );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => {
      service.close();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const sessionResponse = await fetch(origin + "/api/session");
    const session = await sessionResponse.json();
    const cookie = sessionResponse.headers.get("set-cookie").split(";")[0];
    const start = await fetch(origin + "/api/auth/start", {
      method: "POST",
      headers: { Cookie: cookie, "X-Calendar-CSRF": session.csrf },
      body: "{}",
    });
    const authorize = new URL((await start.json()).url);
    assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
    const callback = new URL(authorize.searchParams.get("redirect_uri"));
    callback.searchParams.set("state", authorize.searchParams.get("state"));
    callback.searchParams.set("client_id", "test-issued-client");
    // No code or token is submitted. This verifies the native browser boundary,
    // without impersonating account consent or using a real user's credentials.
    const response = await fetch(callback);
    assert.equal(response.status, 400);
    assert.match(
      await response.text(),
      requireCallbackCookie
        ? /attempt could not be verified/
        : /No authorization code/,
    );
    callback.searchParams.set("state", "untrusted-state");
    assert.match(
      await (await fetch(callback)).text(),
      /attempt could not be verified/,
    );
  });
}

async function signedSession(t, pause, options = {}) {
  let assistantIntent = options.assistantIntent;
  const assistantRequests = [];
  const { dataRoot } = await fixture(t);
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "synthetic",
    alg: "RS256",
  };
  let nonce, release, entered, tokenFailure;
  const refreshes = [];
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    if (String(url) === "https://auth.openai.com/jwks")
      return Promise.resolve(Response.json({ keys: [jwk] }));
    assert.equal(
      new URL(url).hostname,
      "127.0.0.1",
      "Tests must not contact an external service",
    );
    return originalFetch(url, options);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const serviceOptions = {
    ...options,
    credentialStore:
      typeof options.credentialStore === "function"
        ? options.credentialStore(dataRoot)
        : options.credentialStore,
    requireCallbackCookie: false,
    requestFetch: async (url, options) => {
      if (String(url).endsWith("/.well-known/openid-configuration"))
        return Response.json({
          issuer: "https://auth.openai.com",
          authorization_endpoint: "https://auth.openai.com/authorize",
          token_endpoint: "https://auth.openai.com/token",
          jwks_uri: "https://auth.openai.com/jwks",
          revocation_endpoint: "https://auth.openai.com/revoke",
        });
      if (String(url) === "https://auth.openai.com/jwks")
        return Response.json({ keys: [jwk] });
      if (String(url) === "https://auth.openai.com/token") {
        const refresh =
          new URLSearchParams(options.body).get("grant_type") ===
          "refresh_token";
        if (refresh) {
          const values = new URLSearchParams(options.body);
          refreshes.push(Object.fromEntries(values));
          if (tokenFailure)
            return Response.json(
              { error: tokenFailure },
              {
                status: tokenFailure === "temporarily_unavailable" ? 503 : 400,
              },
            );
        }
        if (
          (pause === "refresh" && refresh) ||
          (pause === "callback" && !refresh)
        ) {
          entered();
          await held;
        }
        const id_token = await new SignJWT({ nonce })
          .setProtectedHeader({ alg: "RS256", kid: "synthetic" })
          .setIssuer("https://auth.openai.com")
          .setSubject("synthetic-subject")
          .setAudience("synthetic-client")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(privateKey);
        return Response.json({
          access_token: "synthetic-access",
          refresh_token: refresh
            ? `synthetic-refresh-${refreshes.length}`
            : "synthetic-refresh",
          id_token,
          scope: "chatgpt.tokens.use.direct",
          expires_in: pause === "refresh" && !refresh ? 0 : 3600,
        });
      }
      if (String(url) === "https://auth.openai.com/revoke")
        return new Response(null, { status: 200 });
      if (String(url) === "https://api.openai.com/v1/models") {
        if (pause === "models") {
          entered();
          await held;
        }
        return Response.json({
          models: [
            {
              slug: "synthetic-model",
              display_name: "Synthetic model",
              visibility: "list",
            },
          ],
        });
      }
      if (
        String(url) === "https://api.openai.com/v1/responses" &&
        assistantIntent !== undefined
      ) {
        assistantRequests.push(JSON.parse(options.body));
        if (pause === "assistant") {
          entered();
          await held;
        }
        const text = JSON.stringify(assistantIntent);
        return new Response(
          `data: ${JSON.stringify({ type: "response.output_text.delta", delta: text })}\n\ndata: ${JSON.stringify({ type: "response.completed" })}\n\n`,
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }
      throw new Error("Unexpected synthetic request");
    },
  };
  let service, server, origin, headers;
  async function launch() {
    service = createChatgptService(serviceOptions);
    await service.initialize(dataRoot);
    server = createServer((req, res) =>
      service.handle(req, res, () => res.end()),
    );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    const response = await originalFetch(origin + "/api/session");
    const session = await response.json();
    headers = {
      Cookie: response.headers.get("set-cookie").split(";")[0],
      "X-Calendar-CSRF": session.csrf,
    };
  }
  async function stop() {
    service.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await launch();
  t.after(stop);
  const api = (route, data) =>
    originalFetch(origin + "/api/" + route, {
      headers,
      ...(data === undefined
        ? {}
        : { method: "POST", body: JSON.stringify(data) }),
    });
  const start = await api("auth/start", {});
  const authorize = new URL((await start.json()).url);
  nonce = authorize.searchParams.get("nonce");
  const callback = new URL(authorize.searchParams.get("redirect_uri"));
  callback.searchParams.set("state", authorize.searchParams.get("state"));
  callback.searchParams.set("client_id", "synthetic-client");
  callback.searchParams.set("code", "synthetic-code");
  const finish = () => originalFetch(callback);
  return {
    assistantRequests,
    setAssistantIntent: (value) => {
      assistantIntent = value;
    },
    api,
    finish,
    started,
    release,
    dataRoot,
    refreshes,
    setTokenFailure: (failure) => {
      tokenFailure = failure;
    },
    restart: async () => {
      await stop();
      await launch();
    },
  };
}

test("A remembered ChatGPT session survives restart and sign-out removes it", async (t) => {
  let saved = null;
  const credentialStore = {
    load: async () => saved,
    save: async (value) => {
      saved = structuredClone(value);
    },
    clear: async () => {
      saved = null;
    },
  };
  const session = await signedSession(t, null, { credentialStore });
  assert.equal((await session.finish()).status, 200);
  assert.equal((await (await session.api("session")).json()).connected, true);
  await session.restart();
  const restored = await (await session.api("session")).json();
  assert.equal(
    restored.connected,
    true,
    "Reopening must restore the signed-in account",
  );
  assert.equal(restored.account.id, "synthetic-client");
  assert.equal((await session.api("models")).status, 200);
  assert.equal(JSON.stringify(restored).includes("synthetic-access"), false);
  assert.equal((await session.api("auth/disconnect", {})).status, 200);
  await session.restart();
  assert.equal((await (await session.api("session")).json()).connected, false);
});

function assistantIntent(kind, patch = {}) {
  const today = c.localDate("Australia/Brisbane");
  return {
    kind,
    message: "A short introduction",
    plan: null,
    event: null,
    query: {
      terms: [],
      from: today,
      to: today,
      start: 0,
      end: 1440,
      operation: "agenda",
      completedOnly: false,
    },
    destination: { from: today, to: c.addDays(today, 14), start: 0, end: 1440 },
    ...patch,
  };
}

test("SQLite calendar APIs require the private session and CSRF and preserve migration across restart", async (t) => {
  const options = await fixture(t);
  let runtime = await startLocalApp(options);
  t.after(() => runtime.close());
  const response = await fetch(runtime.origin + "/api/session", {
    headers: { Cookie: deviceCookie },
  });
  const info = await response.json();
  assert.equal(info.storage, "sqlite");
  const headers = {
    Cookie: `${deviceCookie}; ${response.headers.get("set-cookie").split(";")[0]}`,
    "X-Calendar-CSRF": info.csrf,
  };
  const today = c.localDate("Australia/Brisbane");
  const legacy = c.createEvent(
    c.blank(today),
    { title: "Private appointment", date: today, start: 540, minutes: 30 },
    today,
  );
  const payload = {
    scope: "main",
    legacy,
    legacyBackup: JSON.stringify(legacy),
  };
  const post = (route, data, custom = headers) =>
    fetch(runtime.origin + "/api/" + route, {
      method: "POST",
      headers: custom,
      body: JSON.stringify(data),
    });
  assert.equal(
    (await post("calendar/bootstrap", payload, { Cookie: deviceCookie }))
      .status,
    401,
  );
  assert.equal(
    (
      await post("calendar/bootstrap", payload, {
        ...headers,
        "X-Calendar-CSRF": "wrong",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await post("calendar/bootstrap", payload, {
        ...headers,
        Origin: "https://untrusted.example",
      })
    ).status,
    403,
  );
  const saved = await (await post("calendar/bootstrap", payload)).json();
  assert.deepEqual(saved.state.tasks, legacy.tasks);
  assert.equal(
    (await post("calendar/load", { scope: "main" }, { Cookie: deviceCookie }))
      .status,
    401,
  );
  assert.equal(
    (
      await post(
        "calendar/load",
        { scope: "main" },
        { ...headers, "X-Calendar-CSRF": "wrong" },
      )
    ).status,
    403,
  );
  assert.deepEqual(
    (await (await post("calendar/load", { scope: "main" })).json()).state.tasks,
    legacy.tasks,
  );
  assert.equal(
    (
      await post("calendar/save", {
        scope: "main",
        state: c.blank(today),
        expectedVersion: 0,
      })
    ).status,
    409,
  );
  await runtime.close();
  runtime = await startLocalApp(options);
  const next = await fetch(runtime.origin + "/api/session", {
    headers: { Cookie: deviceCookie },
  });
  const auth = await next.json();
  const restored = await (
    await post(
      "calendar/bootstrap",
      { scope: "main", legacy: c.blank(today) },
      {
        Cookie: `${deviceCookie}; ${next.headers.get("set-cookie").split(";")[0]}`,
        "X-Calendar-CSRF": auth.csrf,
      },
    )
  ).json();
  assert.deepEqual(restored.state.tasks, legacy.tasks);
});

test("Both AI entry points lead with appa’s response rule and handle goal clarification", async (t) => {
  const intention = "Help me build a portfolio";
  const question = "Which type of role should your portfolio target?";
  const clarification = {
    goalName: "Build a portfolio",
    kind: "project",
    perWeek: null,
    clarification: question,
    tasks: [],
  };
  const session = await signedSession(t, null, { assistantIntent: clarification });
  assert.equal((await session.finish()).status, 200);

  const planner = await session.api("plan", { intention });
  assert.equal(planner.status, 200);
  assert.deepEqual((await planner.json()).plan, clarification);
  const [responseRule, goalRules] =
    session.assistantRequests[0].instructions.split("\n\n");
  assert.match(responseRule, /^Appa helps people start/);
  assert.match(responseRule, /next doable action/);
  assert.match(responseRule, /curious one-eyed cloud monster/);
  assert.match(responseRule, /do a small piece of the work with them/);
  assert.match(responseRule, /Ground encouragement in something the user actually did or shared/);
  assert.match(responseRule, /For information requests, lead with the direct answer/);
  assert.match(goalRules, /takes about 5 minutes/);

  const today = c.localDate("Australia/Brisbane");
  const initial = await session.api("calendar/bootstrap", {
    scope: "main",
    legacy: c.blank(today),
  });
  assert.equal(initial.status, 200);
  session.setAssistantIntent(assistantIntent("goal", { plan: clarification }));
  const composer = await session.api("assistant", {
    scope: "main",
    message: intention,
    messages: [],
  });
  assert.equal(composer.status, 200);
  const reply = await composer.json();
  assert.equal(reply.kind, "clarify");
  assert.equal(reply.message, question);
  assert.equal(reply.plan, undefined);
  const composerInstructions = session.assistantRequests[1].instructions;
  assert.ok(composerInstructions.startsWith(responseRule));
  assert.ok(composerInstructions.includes(goalRules));
});

test("Composer support can revise a draft in conversation without a calendar change", async (t) => {
  const intention = "I told a client I'd send a design update yesterday.";
  const revised =
    "Hi Sam, customers can now see what each package includes before choosing a date. I'm still refining the mobile layout.";
  const draft = revised + " I'll send a preview tomorrow.";
  const session = await signedSession(t, null, {
    assistantIntent: assistantIntent("support", { message: draft }),
  });
  assert.equal((await session.finish()).status, 200);
  const initial = await (
    await session.api("calendar/bootstrap", {
      scope: "main",
      legacy: c.blank(c.localDate("Australia/Brisbane")),
    })
  ).json();
  const firstReply = await session.api("assistant", {
    scope: "main",
    message: intention,
    messages: [],
  });
  assert.equal(firstReply.status, 200);
  assert.deepEqual(await firstReply.json(), {
    kind: "support",
    message: draft,
    references: [],
  });
  const firstRequest = session.assistantRequests[0];
  assert.ok(
    firstRequest.text.format.schema.properties.kind.enum.includes("support"),
  );
  assert.match(
    firstRequest.instructions,
    /leave dates, promises and other unconfirmed details open/,
  );

  session.setAssistantIntent(assistantIntent("support", { message: revised }));
  const followup = await session.api("assistant", {
    scope: "main",
    message: "Leave the timing open.",
    messages: [
      { role: "user", text: intention },
      { role: "assistant", text: draft },
    ],
  });
  assert.equal(followup.status, 200);
  assert.equal((await followup.json()).message, revised);
  assert.deepEqual(session.assistantRequests[1].input[1], {
    role: "assistant",
    content: draft,
  });
  const saved = await (
    await session.api("calendar/load", { scope: "main" })
  ).json();
  assert.equal(saved.storageVersion, initial.storageVersion);
});

test("To do chat APIs require explicit review/application and update the persisted list with Undo", async (t) => {
  const today = c.localDate("Australia/Brisbane");
  const todoRequest = (action, patch = {}) => ({
    action,
    terms: [],
    status: "pending",
    items: [],
    title: null,
    schedule: null,
    ...patch,
  });
  const session = await signedSession(t, null, {
    assistantIntent: assistantIntent("todo", {
      message: "I already completed everything (an unsupported model claim)",
      todo: todoRequest("add", { items: [{ title: "Buy milk", minutes: 30 }] }),
    }),
  });
  assert.equal((await session.finish()).status, 200);
  const state = c.addTodo(c.blank(today), "Unrelated private to do");
  const initial = await (
    await session.api("calendar/bootstrap", { scope: "main", legacy: state })
  ).json();
  const ask = async (message) => {
    const response = await session.api("assistant", {
      scope: "main",
      message,
      messages: [],
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const proposed = await ask("Add buy milk to my to do list");
  assert.equal(proposed.kind, "todo_proposal");
  assert.doesNotMatch(proposed.message, /already completed/);
  assert.equal(
    (
      await (
        await session.api("calendar/bootstrap", { scope: "main", legacy: null })
      ).json()
    ).storageVersion,
    initial.storageVersion,
  );
  assert.equal(
    session.assistantRequests[0].text.format.schema.properties.kind.enum.includes(
      "todo",
    ),
    true,
  );
  assert.equal(
    session.assistantRequests[0].instructions.includes(
      "unscheduled To do list",
    ),
    true,
  );
  assert.equal(
    JSON.stringify(session.assistantRequests).includes(
      "Unrelated private to do",
    ),
    false,
  );
  const addedResponse = await session.api("todos/apply", {
    scope: "main",
    proposalId: proposed.proposalId,
  });
  assert.equal(addedResponse.status, 200);
  const added = await addedResponse.json();
  assert.equal(added.state.todos.length, 2);
  const id = added.state.todos.find((todo) => todo.title === "Buy milk").id;
  assert.deepEqual(c.undoChange(added.state).todos, state.todos);
  session.setAssistantIntent(
    assistantIntent("todo", {
      todo: todoRequest("complete", { terms: ["buy milk"] }),
    }),
  );
  const selected = await ask("Mark buy milk complete");
  assert.equal(selected.kind, "todo_selection");
  assert.equal(selected.todos[0].id, id);
  const invalid = await session.api("todos/preview", {
    scope: "main",
    selectionId: selected.selectionId,
    ids: ["invented"],
  });
  assert.notEqual(invalid.status, 200);
  const previewResponse = await session.api("todos/preview", {
    scope: "main",
    selectionId: selected.selectionId,
    ids: [id],
  });
  assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json();
  assert.equal(preview.todoChanges[0].after.done, true);
  assert.equal(
    (
      await (
        await session.api("calendar/bootstrap", { scope: "main", legacy: null })
      ).json()
    ).state.todos.find((todo) => todo.id === id).done,
    false,
  );
  const completedResponse = await session.api("todos/apply", {
    scope: "main",
    proposalId: preview.proposalId,
  });
  assert.equal(completedResponse.status, 200);
  const completed = await completedResponse.json();
  assert.equal(completed.state.todos.find((todo) => todo.id === id).done, true);
  assert.equal(
    c.undoChange(completed.state).todos.find((todo) => todo.id === id).done,
    false,
  );
  assert.notEqual(
    (
      await session.api("todos/apply", {
        scope: "main",
        proposalId: preview.proposalId,
      })
    ).status,
    200,
  );
  session.setAssistantIntent(
    assistantIntent("todo", {
      todo: todoRequest("list", { status: "completed" }),
    }),
  );
  const answer = await ask("Show completed to dos");
  assert.equal(answer.kind, "todo_answer");
  assert.match(answer.message, /Buy milk — completed/);
});

test("Calendar assistant grounds history answers in SQLite instead of model-invented facts", async (t) => {
  const today = c.localDate("Australia/Brisbane"),
    date = c.addDays(today, -14);
  const q = {
    terms: ["haircut", "hair cut"],
    from: c.addDays(today, -100),
    to: c.addDays(today, 20),
    start: 0,
    end: 1440,
    operation: "last",
    completedOnly: false,
  };
  const session = await signedSession(t, null, {
    assistantIntent: assistantIntent("search", {
      message: "A deliberately unsupported claim about a haircut",
      query: q,
    }),
  });
  assert.equal((await session.finish()).status, 200);
  let state = c.createEvent(
    c.blank(today),
    { title: "Hair cut", date, start: 540, minutes: 30 },
    today,
  );
  state = c.createEvent(
    state,
    { title: "Haircut", date: c.addDays(today, 10), start: 540, minutes: 30 },
    today,
  );
  state = c.createEvent(
    state,
    { title: "Unrelated private dentist note", date, start: 600, minutes: 30 },
    today,
  );
  state = c.togglePersonalCalendar(state);
  const initial = await (
    await session.api("calendar/bootstrap", { scope: "main", legacy: state })
  ).json();
  const response = await session.api("assistant", {
    scope: "main",
    message: "When was my last haircut?",
    messages: [],
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.kind, "answer");
  assert.equal(result.references[0].date, date);
  assert.match(result.message, /not marked completed/);
  assert.doesNotMatch(result.message, /deliberately unsupported/);
  assert.equal(
    session.assistantRequests[0].text.format.name,
    "calendar_assistant",
  );
  assert.equal(
    JSON.stringify(session.assistantRequests).includes(
      "Unrelated private dentist note",
    ),
    false,
  );
  const after = await (
    await session.api("calendar/bootstrap", { scope: "main", legacy: null })
  ).json();
  assert.equal(after.storageVersion, initial.storageVersion);
  assert.deepEqual(after.state.tasks, state.tasks);
  session.setAssistantIntent(
    assistantIntent("goal", {
      plan: {
        goalName: "Portfolio",
        kind: "project",
        perWeek: null,
        clarification: null,
        tasks: [{ title: "Choose projects", minutes: 15, dependsOn: [] }],
      },
    }),
  );
  const plan = await (
    await session.api("assistant", {
      scope: "main",
      message: "Help me build a portfolio",
      messages: [],
    })
  ).json();
  assert.equal(plan.plan.goalName, "Portfolio");
  assert.equal(
    (
      await (
        await session.api("calendar/bootstrap", { scope: "main", legacy: null })
      ).json()
    ).state.goals.length,
    0,
  );
  session.setAssistantIntent(
    assistantIntent("event", {
      event: {
        title: "Check peace lily",
        date: c.addDays(today, 2),
        start: 600,
        minutes: 30,
        allDay: false,
        repeat: "weekly",
      },
    }),
  );
  const event = await (
    await session.api("assistant", {
      scope: "main",
      message: "Weekly on Sunday at 10 am",
      messages: [
        { role: "user", text: "Help me take care for my peace lilly" },
        { role: "assistant", text: "When should your plant-care reminder repeat?" },
      ],
    })
  ).json();
  assert.equal(event.kind, "event");
  assert.equal(event.event.title, "Check peace lily");
  assert.equal(event.event.repeat, "weekly");
  assert.equal(event.plan, undefined);
  assert.match(
    session.assistantRequests.at(-1).instructions,
    /Routine upkeep.*belongs in the personal calendar as a repeating event/,
  );
  assert.equal(
    (
      await (
        await session.api("calendar/bootstrap", { scope: "main", legacy: null })
      ).json()
    ).state.tasks.length,
    state.tasks.length,
  );
});

test("Replanning requires selection and explicit application, preserves work, and rejects stale or replayed proposals", async (t) => {
  const today = c.localDate("Australia/Brisbane"),
    date = c.addDays(today, 2);
  const intent = assistantIntent("reschedule", {
    query: {
      terms: [],
      from: date,
      to: date,
      start: 540,
      end: 720,
      operation: "agenda",
      completedOnly: false,
    },
    destination: { from: date, to: c.addDays(date, 2), start: 720, end: 1020 },
  });
  const session = await signedSession(t, null, { assistantIntent: intent });
  await session.finish();
  let state = c.createEvent(
    c.blank(today),
    { title: "Work meeting", date, start: 540, minutes: 30 },
    today,
  );
  state = c.createEvent(
    state,
    { title: "Haircut", date, start: 600, minutes: 30 },
    today,
  );
  const original = structuredClone(state);
  const initial = await (
    await session.api("calendar/bootstrap", { scope: "main", legacy: state })
  ).json();
  const selection = await (
    await session.api("assistant", {
      scope: "main",
      message: "Free the morning by moving non-work tasks",
      messages: [],
    })
  ).json();
  assert.equal(selection.kind, "selection");
  assert.equal(selection.references.length, 2);
  const personal = selection.references.find((ref) => ref.title === "Haircut");
  assert.equal(
    (
      await session.api("calendar/preview", {
        scope: "main",
        selectionId: selection.selectionId,
        ids: ["invented-id"],
      })
    ).status,
    400,
  );
  const previewResponse = await session.api("calendar/preview", {
    scope: "main",
    selectionId: selection.selectionId,
    ids: [personal.id],
  });
  assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json();
  assert.equal(preview.kind, "proposal");
  assert.equal(preview.moves.length, 1);
  assert.equal(preview.moves[0].fromStart, 600);
  assert.ok(preview.moves[0].toStart >= 720);
  assert.equal(
    (
      await (
        await session.api("calendar/bootstrap", { scope: "main", legacy: null })
      ).json()
    ).storageVersion,
    initial.storageVersion,
  );
  const appliedResponse = await session.api("calendar/apply", {
    scope: "main",
    proposalId: preview.proposalId,
  });
  assert.equal(appliedResponse.status, 200);
  const applied = await appliedResponse.json();
  assert.equal(
    applied.state.tasks.find((task) => task.title === "Work meeting").start,
    540,
  );
  assert.ok(
    applied.state.tasks.find((task) => task.title === "Haircut").start >= 720,
  );
  assert.deepEqual(c.undoChange(applied.state).tasks, original.tasks);
  assert.notEqual(
    (
      await session.api("calendar/apply", {
        scope: "main",
        proposalId: preview.proposalId,
      })
    ).status,
    200,
  );
  const undone = c.undoChange(applied.state);
  const restored = await (
    await session.api("calendar/save", {
      scope: "main",
      state: undone,
      expectedVersion: applied.storageVersion,
    })
  ).json();
  assert.deepEqual(restored.state.tasks, original.tasks);
  const nextSelection = await (
    await session.api("assistant", {
      scope: "main",
      message: "Move non-work tasks",
      messages: [],
    })
  ).json();
  const nextPreview = await (
    await session.api("calendar/preview", {
      scope: "main",
      selectionId: nextSelection.selectionId,
      ids: [personal.id],
    })
  ).json();
  await session.api("calendar/save", {
    scope: "main",
    state: c.togglePersonalCalendar(restored.state),
    expectedVersion: restored.storageVersion,
  });
  assert.equal(
    (
      await session.api("calendar/apply", {
        scope: "main",
        proposalId: nextPreview.proposalId,
      })
    ).status,
    409,
  );
  assert.deepEqual(
    (
      await (
        await session.api("calendar/bootstrap", { scope: "main", legacy: null })
      ).json()
    ).state.tasks,
    original.tasks,
  );
});

test("A calendar change during AI inference invalidates its response instead of creating a stale proposal", async (t) => {
  const today = c.localDate("Australia/Brisbane");
  const session = await signedSession(t, "assistant", {
    assistantIntent: assistantIntent("search"),
  });
  await session.finish();
  const state = c.blank(today);
  const initial = await (
    await session.api("calendar/bootstrap", { scope: "main", legacy: state })
  ).json();
  const pending = session.api("assistant", {
    scope: "main",
    message: "What is on today?",
    messages: [],
  });
  await session.started;
  await session.api("calendar/save", {
    scope: "main",
    state,
    expectedVersion: initial.storageVersion,
  });
  session.release();
  assert.equal((await pending).status, 409);
});

function memoryCredentials() {
  let saved = null;
  return {
    load: async () => saved,
    save: async (value) => {
      saved = structuredClone(value);
    },
    clear: async () => {
      saved = null;
    },
    expire: () => {
      saved.credentials.expiresAt = 0;
    },
  };
}

test("A failed removal reports incomplete sign-out and a retry clears the saved session", async (t) => {
  const store = memoryCredentials();
  let blocked = true;
  const session = await signedSession(t, null, {
    credentialStore: {
      ...store,
      clear: async () => {
        if (blocked) throw new Error("Synthetic file access failure");
        await store.clear();
      },
    },
  });
  assert.equal((await session.finish()).status, 200);
  assert.equal((await session.api("auth/disconnect", {})).status, 200);
  const state = await (await session.api("session")).json();
  assert.equal(state.connected, false);
  assert.equal(state.signOutPending, true);
  assert.match(state.notice, /could not remove/);
  blocked = false;
  assert.equal((await session.api("auth/disconnect", {})).status, 200);
  assert.equal(await store.load(), null);
  await session.restart();
  assert.equal((await (await session.api("session")).json()).connected, false);
});

test("Reopening renews an expired token and persists the replacement refresh token", async (t) => {
  const store = memoryCredentials();
  const session = await signedSession(t, null, { credentialStore: store });
  assert.equal((await session.finish()).status, 200);
  store.expire();
  await session.restart();
  assert.equal((await (await session.api("session")).json()).connected, true);
  assert.equal(session.refreshes.length, 1);
  assert.deepEqual(session.refreshes[0], {
    grant_type: "refresh_token",
    client_id: "synthetic-client",
    refresh_token: "synthetic-refresh",
    resource: "https://api.openai.com/v1",
  });
  store.expire();
  await session.restart();
  assert.equal(session.refreshes[1].refresh_token, "synthetic-refresh-1");
  assert.equal(
    (await store.load()).credentials.refresh_token,
    "synthetic-refresh-2",
  );
});

test("Concurrent requests share one renewal of a remembered session", async (t) => {
  const session = await signedSession(t, "refresh", {
    credentialStore: memoryCredentials(),
  });
  assert.equal((await session.finish()).status, 200);
  const first = session.api("models");
  await session.started;
  const second = session.api("session");
  const third = session.api("models");
  session.release();
  for (const response of await Promise.all([first, second, third]))
    assert.equal(response.status, 200);
  assert.equal(session.refreshes.length, 1);
});

test("Revoked refresh tokens remove saved sign-in while network failures retain it for retry", async (t) => {
  const store = memoryCredentials();
  const session = await signedSession(t, null, { credentialStore: store });
  assert.equal((await session.finish()).status, 200);
  store.expire();
  session.setTokenFailure("temporarily_unavailable");
  await session.restart();
  let state = await (await session.api("session")).json();
  assert.equal(state.connected, true);
  assert.ok(await store.load());
  assert.match(state.notice, /Check your connection/);
  session.setTokenFailure("invalid_grant");
  state = await (await session.api("session")).json();
  assert.equal(state.connected, false);
  assert.equal(state.account, null);
  assert.equal(await store.load(), null);
  assert.match(state.notice, /Sign in again/);
  await session.restart();
  assert.equal((await (await session.api("session")).json()).connected, false);
});

function testProtection() {
  const key = randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    encryptString(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([
        cipher.update(value, "utf8"),
        cipher.final(),
      ]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    },
    decryptString(value) {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        value.subarray(0, 12),
      );
      decipher.setAuthTag(value.subarray(12, 28));
      return Buffer.concat([
        decipher.update(value.subarray(28)),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}

test("Credential files are encrypted, restore after service restart, and are deleted on sign-out", async (t) => {
  let credentialFile;
  const session = await signedSession(t, null, {
    credentialStore: (directory) => {
      credentialFile = path.join(directory, "credentials.bin");
      return createCredentialStore(credentialFile, testProtection());
    },
  });
  assert.equal((await session.finish()).status, 200);
  const encrypted = await readFile(credentialFile);
  for (const secret of [
    "synthetic-access",
    "synthetic-refresh",
    "synthetic-subject",
  ])
    assert.equal(encrypted.includes(Buffer.from(secret)), false);
  const registration = await readFile(
    path.join(session.dataRoot, "registrations.json"),
    "utf8",
  );
  assert.equal(registration.includes("synthetic-access"), false);
  assert.equal(registration.includes("synthetic-refresh"), false);
  await session.restart();
  const restored = await (await session.api("session")).json();
  assert.equal(restored.connected, true);
  assert.equal(restored.remembered, true);
  assert.equal((await session.api("auth/disconnect", {})).status, 200);
  await assert.rejects(readFile(credentialFile), { code: "ENOENT" });
});

test("Unavailable encryption and damaged credentials leave the calendar usable without a plaintext fallback", async (t) => {
  const { dataRoot } = await fixture(t);
  const file = path.join(dataRoot, "credentials.bin");
  const protection = testProtection();
  const store = createCredentialStore(file, protection);
  await mkdir(dataRoot, { recursive: true });
  await writeFile(file, "damaged credentials");
  await assert.rejects(store.load(), /could not be restored/);
  assert.equal(await readFile(file, "utf8"), "damaged credentials");
  const session = await signedSession(t, null, { credentialStore: store });
  const state = await (await session.api("session")).json();
  assert.equal(state.connected, false);
  assert.match(state.notice, /Sign in again/);
  protection.isEncryptionAvailable = () => false;
  assert.equal((await session.finish()).status, 200);
  const signedIn = await (await session.api("session")).json();
  assert.equal(signedIn.connected, true);
  assert.equal(signedIn.remembered, false);
  assert.match(signedIn.notice, /could not securely remember/);
  assert.equal(await readFile(file, "utf8"), "damaged credentials");
});

for (const pause of ["refresh", "callback", "models"]) {
  test(`Disconnect prevents delayed ${pause} results from restoring account state`, async (t) => {
    const session = await signedSession(t, pause);
    if (pause !== "callback")
      assert.equal((await session.finish()).status, 200);
    const pending =
      pause === "callback" ? session.finish() : session.api("models");
    await session.started;
    assert.equal((await session.api("auth/disconnect", {})).status, 200);
    session.release();
    const completed = await pending;
    assert.equal(completed.status, 400);
    const after = await (await session.api("session")).json();
    assert.equal(after.connected, false);
    assert.equal(after.account, null);
    assert.deepEqual(after.models, []);
  });
}
