// Real React → authenticated local API → SQLite checks, using an isolated profile.
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const temporary = process.env.APPA_RENDERER_TEST_ROOT;
if (!temporary)
  throw new Error("Run renderer checks through npm run test:renderer.");
const profile = path.join(temporary, "profile");
mkdirSync(profile);
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.disableHardwareAcceleration();
let window;
let runtime;
let exitCode = 1;
app.on("window-all-closed", () => {});
const problems = [];
let run;
async function waitFor(expression, label = expression) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    if (await run(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Renderer timed out: ${label}`);
}
async function click(selector) {
  await waitFor(
    `!!document.querySelector(${JSON.stringify(selector)})`,
    selector,
  );
  await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
}
async function button(text, root = "document") {
  const expression = `[...((${root})?.querySelectorAll('button') ?? [])].find(button => button.textContent.trim() === ${JSON.stringify(text)})`;
  await waitFor(`!!(${expression}) && !(${expression}).disabled`, text);
  await run(`(${expression}).click()`);
}
async function type(selector, value) {
  await waitFor(
    `!!document.querySelector(${JSON.stringify(selector)})`,
    selector,
  );
  await run(
    `(() => { const input = document.querySelector(${JSON.stringify(selector)}); if (input.isContentEditable) { input.focus(); input.textContent = ${JSON.stringify(value)}; const range = document.createRange(); range.selectNodeContents(input); range.collapse(false); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); } else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`,
  );
  await new Promise((resolve) => setTimeout(resolve, 25));
}
async function stored() {
  return run(
    `(async () => { const session = await (await fetch('/api/session')).json(); return (await fetch('/api/calendar/load', { method:'POST', headers:{'Content-Type':'application/json','X-Calendar-CSRF':session.csrf}, body:JSON.stringify({scope:'main'}) })).json(); })()`,
  );
}
async function durable() {
  await waitFor(
    `window.dispatchEvent(new Event('beforeunload', {cancelable:true}))`,
    "all edits saved and drafts closed",
  );
}
async function addTodo(title) {
  await type(".todo-add input", title);
  await run(`document.querySelector('.todo-add').requestSubmit()`);
  await waitFor(
    `document.querySelector('.todo-cards')?.textContent.includes(${JSON.stringify(title)})`,
  );
}
async function assertCircle(selector) {
  const css = JSON.stringify(selector);
  await waitFor(`!!document.querySelector(${css})`, selector);
  assert.equal(await run(`(() => {
    const style = getComputedStyle(document.querySelector(${css}));
    return style.borderRadius === '50%' && style.width === style.height;
  })()`), true, selector);
}
async function themedTaskFill(selector, themePercent) {
  return run(`(() => {
    const cardStyle = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
    const swatch = document.createElement('span');
    swatch.style.backgroundColor = 'color-mix(in srgb, ' +
      cardStyle.getPropertyValue('--goal-surface') + ' ${themePercent}%, white)';
    document.body.appendChild(swatch);
    const fill = getComputedStyle(swatch).backgroundColor;
    swatch.remove();
    return fill;
  })()`);
}
app.whenReady().then(async () => {
  try {
    const { startLocalApp } =
      await import("../dist/runtime/desktop/local-server.js");
    const cal = await import("../dist/runtime/src/calendar.js");
    const { openCalendarStore } =
      await import("../dist/runtime/server/calendar-store.js");
    const secret = randomBytes(32).toString("hex");
    const dataRoot = path.join(temporary, "data");
    runtime = await startLocalApp({
      staticRoot: path.resolve(__dirname, "../dist/renderer-test"),
      dataRoot,
      deviceSecret: secret,
    });
    window = new BrowserWindow({
      show: false,
      width: 1440,
      height: 980,
      webPreferences: {
        preload: path.resolve(__dirname, "../dist/runtime/desktop/preload.cjs"),
        partition: `appa-renderer-${randomBytes(8).toString("hex")}`,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    window.webContents.on("console-message", (details) => {
      if (details.level === "error") problems.push(details.message);
    });
    window.webContents.on("render-process-gone", (_event, details) =>
      problems.push(`Renderer exited: ${details.reason}`),
    );
    await window.webContents.session.cookies.set({
      url: runtime.origin,
      name: "calendar-device",
      value: secret,
      httpOnly: true,
      sameSite: "strict",
      path: "/",
    });
    run = async (script) => {
      try {
        return await window.webContents.executeJavaScript(script);
      } catch (error) {
        throw new Error(`${error.message}\nRenderer script: ${script.slice(0, 200)}`, {cause: error});
      }
    };
    await window.loadURL(runtime.origin);
    await waitFor(`!!document.querySelector('.todo-add input')`);
    await durable();
    const motionAssetLoaded = (animated) => `(() => {
      const composer = document.querySelector('.composer-brand img');
      const sidebar = document.querySelector('.brand img');
      const source = document.querySelector('.composer-brand source');
      return composer?.complete && composer.naturalWidth > 0 && source && sidebar &&
        composer.src === sidebar.src &&
        composer.currentSrc === ${animated ? "new URL(source.srcset, document.baseURI).href" : "sidebar.src"};
    })()`;
    const debuggerSession = window.webContents.debugger;
    debuggerSession.attach();
    try {
      for (const value of ['no-preference', 'reduce']) {
        await debuggerSession.sendCommand('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value }],
        });
        await waitFor(motionAssetLoaded(value === 'no-preference'), `composer character with motion preference ${value}`);
        const hints = await run(`(() => {
          const pages = document.querySelector('.composer-hint-pages');
          const summary = document.querySelector('.composer-hint-summary');
          return [getComputedStyle(pages).animationName, getComputedStyle(summary).display, pages.children[1].textContent];
        })()`);
        assert.deepEqual(hints, value === 'no-preference'
          ? ['composer-hint-page', 'none', 'Plan a new goal with appa…']
          : ['none', 'block', 'Plan a new goal with appa…']);
      }
    } finally {
      await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [] });
      debuggerSession.detach();
    }
    await assertCircle('.mini-days .is-today');
    await assertCircle('.day-header[aria-current="date"] strong');
    await assertCircle('.planning-composer > button[type="submit"]');
    await assertCircle('.calendar-visibility');
    const weekHighlight = await run(`(() => {
      const week = document.querySelector('.mini-week.is-selected-week');
      const style = getComputedStyle(week, '::before');
      const row = week.getBoundingClientRect();
      const dates = week.querySelectorAll('button');
      const first = dates[0].getBoundingClientRect();
      const last = dates[dates.length - 1].getBoundingClientRect();
      const probe = document.createElement('span');
      Object.assign(probe.style, { position: 'absolute', top: '0', bottom: '0', left: style.left, right: style.right });
      week.append(probe);
      const pill = probe.getBoundingClientRect();
      probe.remove();
      return {
        radius: style.borderRadius,
        leftGap: first.x + first.width / 2 - pill.left,
        rightGap: pill.right - (last.x + last.width / 2),
        capLimit: row.height,
      };
    })()`);
    assert.equal(weekHighlight.radius, '999px');
    for (const gap of [weekHighlight.leftGap, weekHighlight.rightGap]) {
      assert.ok(gap > 0 && gap < weekHighlight.capLimit, JSON.stringify(weekHighlight));
    }
    assert.equal(await run(`getComputedStyle(document.querySelector('.floating-chat')).borderRadius`), '24px');

    await run(`window.signInLayoutFetch = window.fetch;
      window.fetch = async (...args) => {
        const response = await window.signInLayoutFetch(...args);
        if (!String(args[0]).endsWith('/api/session')) return response;
        const data = await response.json();
        return new Response(JSON.stringify({...data, accounts:[{id:'fixture', label:'Test account'}]}),
          {headers:{'Content-Type':'application/json'}});
      };
      window.dispatchEvent(new Event('focus'));`);
    const signInDraft = "Help me plan my week";
    await type('.composer-text', signInDraft);
    await waitFor(`!document.querySelector('.composer-hints')`);
    await run(`document.querySelector('.planning-composer').requestSubmit()`);
    await waitFor(`!!document.querySelector('.floating-chat.active .sign-in-controls select')`);
    const activeComposerBorder = await run(`(() => {
      const style = getComputedStyle(document.querySelector('.floating-chat.active'));
      return {color: style.borderTopColor, width: style.borderTopWidth, shadow: style.boxShadow, radius: style.borderRadius};
    })()`);
    assert.equal(activeComposerBorder.color, 'rgb(200, 34, 64)');
    assert.equal(activeComposerBorder.width, '1px');
    assert.equal(activeComposerBorder.radius, '24px');
    assert.match(activeComposerBorder.shadow, /0px 0px 0px 4px/);
    const signInLayout = `(() => {
      const panel = document.querySelector('.floating-chat');
      const select = panel.querySelector('.sign-in-controls select').getBoundingClientRect();
      const action = panel.querySelector('.sign-in-controls .primary').getBoundingClientRect();
      return {selectBottom:select.bottom, selectRight:select.right, actionBottom:action.bottom,
        actionLeft:action.left, actionTop:action.top, height:panel.getBoundingClientRect().height};
    })()`;
    const expandedSignIn = await run(signInLayout);
    assert.ok(expandedSignIn.height < 400);
    assert.ok(expandedSignIn.actionLeft > expandedSignIn.selectRight);
    assert.ok(Math.abs(expandedSignIn.actionBottom - expandedSignIn.selectBottom) <= 1);
    const [signInWidth, signInHeight] = window.getSize();
    window.setSize(360, signInHeight);
    try {
      await waitFor(`(() => { const layout = ${signInLayout}; return layout.actionTop > layout.selectBottom; })()`);
    } finally {
      window.setSize(signInWidth, signInHeight);
    }
    assert.equal(await run(`document.querySelector('.composer-text').textContent`), signInDraft);
    assert.equal(await run(`document.querySelector('.floating-chat-manual').textContent.trim()`), 'Write a plan myself');
    await run(`window.fetch = window.signInLayoutFetch;
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));`);
    await type('.composer-text', '');

    // A temporary transport failure must retain new edits and expose safe recovery.
    await run(
      `window.originalFetch = window.fetch.bind(window); window.failNextSave = true; window.fetch = (...args) => { if (String(args[0]).endsWith('/api/calendar/save') && window.failNextSave) { window.failNextSave = false; return Promise.reject(new TypeError('Synthetic temporary save failure')); } return window.originalFetch(...args); }; void 0;`,
    );
    await addTodo("Renderer saved item");
    await waitFor(
      `document.querySelector('.alert')?.textContent.includes('Retry save')`,
    );
    await addTodo("Renderer latest item");
    await button("Retry save");
    await waitFor(`!document.querySelector('.alert')`);
    await durable();
    assert.deepEqual(
      (await stored()).state.todos.map((todo) => todo.title),
      ["Renderer saved item", "Renderer latest item"],
    );
    const loaded = new Promise((resolve) =>
      window.webContents.once("did-finish-load", resolve),
    );
    window.webContents.reload();
    await loaded;
    await waitFor(
      `document.querySelector('.todo-cards')?.textContent.includes('Renderer latest item')`,
    );
    console.log("PASS renderer: failed save → retry latest edits → reload");

    // Event creation/editing and keyboard resizing must use real handlers and Undo.
    await button("Create event");
    await type('.event-creator input[name="title"]', "Renderer appointment");
    const tomorrow = cal.addDays(
      cal.localDate(Intl.DateTimeFormat().resolvedOptions().timeZone),
      1,
    );
    await type('.event-creator input[type="date"]', tomorrow);
    await type('.event-creator input[name="start"]', "09:00");
    await type('.event-creator input[name="end"]', "09:30");
    await button("Save event");
    await waitFor(`!document.querySelector('.event-creator')`);
    await durable();
    let event = (await stored()).state.tasks.find(
      (task) => task.title === "Renderer appointment",
    );
    assert.equal(event.start, 540);
    assert.equal(event.minutes, 30);
    await click(`.timeline-event[data-task-id="${event.id}"] .calendar-event`);
    await click('.task-card [aria-label="Event options"]');
    await waitFor(`document.activeElement?.textContent.includes('Copy')`);
    assert.equal(await run(`document.querySelectorAll('.event-card-menu [role="menuitem"]').length`), 5);
    await click('.event-card-menu [aria-keyshortcuts="Control+D Meta+D"]');
    await waitFor(`document.querySelector('.event-creator input[name="title"]')?.value === 'Renderer appointment'`);
    await button("Cancel", "document.querySelector('.event-creator')");
    await waitFor(`!document.querySelector('.event-creator')`);
    await click(`.timeline-event[data-task-id="${event.id}"] .calendar-event`);
    for (const field of ["date", "start", "end", "title"]) {
      await click(`.task-card [data-event-field="${field}"]`);
      assert.equal(await run(`document.activeElement.name`), field);
      if (field !== "title") {
        await button("Cancel", "document.querySelector('.task-card')");
      }
    }
    await type(
      '.task-card-editor input[name="title"]',
      "Renderer edited appointment",
    );
    await button("Update", "document.querySelector('.task-card')");
    await durable();
    assert.equal(
      (await stored()).state.tasks.find((task) => task.id === event.id).title,
      "Renderer edited appointment",
    );
    await click(".task-card-close");
    await run(
      `document.querySelector('.timeline-event[data-task-id="${event.id}"] .event-resize-handle.end').dispatchEvent(new KeyboardEvent('keydown', { key:'ArrowDown', bubbles:true }));`,
    );
    await durable();
    assert.equal(
      (await stored()).state.tasks.find((task) => task.id === event.id).minutes,
      35,
    );
    await button("Undo", "document.querySelector('.undo-toast')");
    await durable();
    assert.equal(
      (await stored()).state.tasks.find((task) => task.id === event.id).minutes,
      30,
    );
    await run(
      `(() => { const source = document.querySelector('.timeline-event[data-task-id="${event.id}"] .calendar-event'); window.testTransfer = new DataTransfer(); source.dispatchEvent(new DragEvent('dragstart', {bubbles:true, dataTransfer:window.testTransfer, clientY:source.getBoundingClientRect().top})); })()`,
    );
    await run(
      `(() => { const column = document.querySelector('.timeline-event[data-task-id="${event.id}"]').closest('.day-column'); const rect = column.getBoundingClientRect(); column.dispatchEvent(new DragEvent('dragover', {bubbles:true, cancelable:true, dataTransfer:window.testTransfer, clientY:rect.top + rect.height * 660 / 1440})); })()`,
    );
    await run(
      `(() => { const column = document.querySelector('.timeline-event[data-task-id="${event.id}"]').closest('.day-column'); const rect = column.getBoundingClientRect(); column.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:window.testTransfer, clientY:rect.top + rect.height * 660 / 1440})); })()`,
    );
    await durable();
    assert.equal(
      (await stored()).state.tasks.find((task) => task.id === event.id).start,
      660,
    );
    await button("Undo", "document.querySelector('.undo-toast')");
    await durable();
    assert.equal(
      (await stored()).state.tasks.find((task) => task.id === event.id).start,
      540,
    );
    console.log("PASS renderer: create → edit → resize/drag → Undo → SQLite");

    // Dirty draft navigation must wait for an explicit discard.
    await button("Create event");
    await type('.event-creator input[name="title"]', "Unsaved draft");
    await button("Cancel", "document.querySelector('.event-creator')");
    await waitFor(
      `document.querySelector('dialog[open]')?.textContent.includes('Discard changes?')`,
    );
    await button("Keep editing");
    assert.equal(
      await run(
        `document.querySelector('.event-creator input[name="title"]').value`,
      ),
      "Unsaved draft",
    );
    await button("Cancel", "document.querySelector('.event-creator')");
    await button("Discard changes");
    await waitFor(`!document.querySelector('.event-creator')`);
    console.log(
      "PASS renderer: dirty draft keeps edits until explicit discard",
    );

    // Supply only an AI proposal, then exercise the actual reviewed local apply route.
    await durable();
    const store = openCalendarStore(dataRoot);
    const current = store.load("main");
    const proposalId = store.putProposal(
      "main",
      "todos",
      [{ action: "add", title: "Reviewed renderer item", minutes: 30 }],
      current.storageVersion,
    );
    store.close();
    await run(`window.originalFetch = window.fetch.bind(window); window.fetch = async (...args) => {
      const url = String(args[0]);
      if (url.endsWith('/api/assistant')) {
        await new Promise(resolve => { window.finishAssistantReply = resolve; });
        return new Response(JSON.stringify({kind:'todo_proposal', message:'Review this synthetic item.', references:[], proposalId:${JSON.stringify(proposalId)}, todoChanges:[{id:'preview',before:null,after:{id:'preview',title:'Reviewed renderer item',minutes:30,done:false}}]}), {headers:{'Content-Type':'application/json'}});
      }
      const response = await window.originalFetch(...args);
      if (url.endsWith('/api/session')) { const data = await response.json(); return new Response(JSON.stringify({...data, connected:true, models:[{id:'synthetic-model',name:'Synthetic model'}]}), {headers:{'Content-Type':'application/json'}}); }
      return response;
    }; window.dispatchEvent(new Event('focus'));`);
    await type('[role="textbox"][aria-label="Message appa"]', "Add a reviewed item");
    await run(
      `document.querySelector('[role="textbox"][aria-label="Message appa"]').closest('form').requestSubmit()`,
    );
    await waitFor(`!!window.finishAssistantReply && !!document.querySelector('.composer-send-loader')`);
    assert.equal(await run(`(() => {
      const send = document.querySelector('.planning-composer button[type="submit"]');
      return send.disabled && send.getAttribute('aria-busy') === 'true' &&
        send.getAttribute('aria-label') === 'Waiting for appa’s reply…';
    })()`), true);
    await run(`window.finishAssistantReply()`);
    await waitFor(`document.body.textContent.includes('Apply to do changes')`);
    assert.equal(await run(`!!document.querySelector('.composer-send-loader')`), false);
    assert.equal(
      (await stored()).state.todos.some(
        (todo) => todo.title === "Reviewed renderer item",
      ),
      false,
    );
    await button("Apply to do changes");
    await waitFor(
      `document.querySelector('.todo-cards')?.textContent.includes('Reviewed renderer item')`,
    );
    await durable();
    assert.equal(
      (await stored()).state.todos.some(
        (todo) => todo.title === "Reviewed renderer item",
      ),
      true,
    );
    await button("Undo", "document.querySelector('.undo-toast')");
    await durable();
    assert.equal(
      (await stored()).state.todos.some(
        (todo) => todo.title === "Reviewed renderer item",
      ),
      false,
    );
    console.log(
      "PASS renderer: proposal changes nothing until Apply; Undo restores state",
    );

    // Date/time chips are local: finishing creates the calendar box with no AI/review window.
    const composer = '[role="textbox"][aria-label="Message appa"]';
    await run(`window.eventRequests = 0; window.fetch = async (...args) => {
      const url = String(args[0]);
      if (url.endsWith('/api/assistant')) { window.eventRequests++; throw new Error('Direct events must not call AI'); }
      const response = await window.originalFetch(...args);
      if (url.endsWith('/api/session')) { const data = await response.json(); return new Response(JSON.stringify({...data, connected:false, models:[]}), {headers:{'Content-Type':'application/json'}}); }
      return response;
    }; window.dispatchEvent(new Event('focus')); document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));`);
    const sendChat = () => run(`document.querySelector(${JSON.stringify(composer)}).closest('form').requestSubmit()`);
    const compact = async () => {
      assert.equal(await run(`document.querySelector('.floating-chat').classList.contains('active')`), false);
      assert.equal(await run(`!!document.querySelector('.event-creator, .task-card, .chat-event-proposal')`), false);
    };
    const capture = async (name) => {
      if (!process.env.APPA_RENDERER_SCREENSHOTS) return;
      const [width, height] = window.getSize();
      window.setSize(width + 1, height);
      window.setSize(width, height);
      await new Promise(resolve => setTimeout(resolve, 200));
      mkdirSync(process.env.APPA_RENDERER_SCREENSHOTS, {recursive:true});
      writeFileSync(path.join(process.env.APPA_RENDERER_SCREENSHOTS, name), (await window.webContents.capturePage()).toPNG());
    };
    const beforeEvent = await stored();
    for (const [end, duration] of [
      ['10:45', '45 min'],
      ['11:00', '60 min'],
      ['11:30', '1 hr 30 min'],
      ['15:00', '5 hr'],
    ]) {
      await type(composer, `Part time job tomorrow from 10:00 to ${end}`);
      await waitFor(`document.querySelector('.composer-feedback')?.textContent.endsWith(${JSON.stringify(`· ${duration}`)})`);
    }
    await type(composer, 'Review launch notes tomorrow at 2:55pm for 45 min');
    await waitFor(`document.querySelector('[data-event-token="time"]')?.textContent.includes('14:55')`);
    assert.equal(await run(`document.querySelectorAll('[data-event-token="date"]').length`), 1);
    assert.equal(await run(`document.querySelectorAll('[data-event-token="time"]').length`), 1);
    assert.equal(await run(`!!document.querySelector('[data-event-token="schedule"]')`), false);
    assert.equal(await run(`document.querySelector('[data-event-token="duration"]').textContent`), '45 min');
    await compact();
    await capture('inline-event-typing.png');
    await click('[data-event-token="time"]');
    await type('.composer-token-picker input[type="time"]', '14:00');
    await capture('inline-event-picker.png');
    await button('Done', "document.querySelector('.composer-token-picker')");
    await waitFor(`document.querySelector('[data-event-token="time"]')?.textContent.includes('14:00')`);
    await compact();
    // A real key event exercises Enter and the contenteditable handler.
    await run(`document.querySelector(${JSON.stringify(composer)}).focus()`);
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});
    window.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
    await waitFor(`document.querySelector('.composer-text').textContent === ''`);
    await durable();
    let direct = (await stored()).state.tasks.find(task => task.title === 'Review launch notes');
    assert.ok(direct);
    assert.equal(direct.start, 840);
    assert.equal(direct.minutes, 45);
    assert.equal(direct.date, tomorrow);
    assert.equal(await run('window.eventRequests'), 0);
    await compact();
    await waitFor(`!!document.querySelector('.timeline-event[data-task-id="${direct.id}"] .calendar-event.selected')`);
    const timelineHeight = await run(`document.querySelector('.time-grid').getBoundingClientRect().height`);
    assert.ok(timelineHeight >= 40 * 24);
    await capture('inline-event-created.png');
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    assert.deepEqual((await stored()).state.tasks, beforeEvent.state.tasks);

    await type(composer, 'Quick check tomorrow at 14:00 for 5 min; Next task tomorrow at 14:05 for 15 min; Follow up tomorrow at 14:20 for 60 min');
    await sendChat();
    await waitFor(`['Quick check', 'Next task', 'Follow up'].every(name =>
      Array.from(document.querySelectorAll('.timeline-event .event-title'))
        .some(title => title.textContent.trim() === name))`);
    await durable();
    assert.equal(await run(`document.querySelector('.time-grid').getBoundingClientRect().height`), timelineHeight);
    const shortCardGeometry = `['Quick check', 'Next task', 'Follow up'].map(name => {
      const card = Array.from(document.querySelectorAll('.timeline-event .calendar-event'))
        .find(event => event.querySelector('.event-title')?.textContent.trim() === name);
      const title = card.querySelector('strong');
      return {
        fontSize: parseFloat(getComputedStyle(title).fontSize),
        title: title.getBoundingClientRect().toJSON(),
        card: card.getBoundingClientRect().toJSON(),
      };
    })`;
    const shortCards = await run(shortCardGeometry);
    for (const {title, card, fontSize} of shortCards) {
      assert.equal(fontSize, 11);
      assert.ok(card.height >= 28);
      assert.ok(title.height > 0 && title.top >= card.top && title.bottom <= card.bottom);
    }
    assert.ok(shortCards[0].card.right < shortCards[1].card.left);
    assert.ok(Math.abs(shortCards[1].card.top - shortCards[0].card.top - timelineHeight * 5 / 1440) < 1);
    const shortTasks = (await stored()).state.tasks
      .filter(task => ['Quick check', 'Next task', 'Follow up'].includes(task.title))
      .sort((a, b) => a.start - b.start);
    assert.deepEqual(shortTasks.map(task => [task.start, task.minutes]), [[840, 5], [845, 15], [860, 60]]);
    const setHourHeight = `document.querySelector('.time-grid').style`;
    try {
      await run(`${setHourHeight}.setProperty('--hour-height', '96px')`);
      await waitFor(`${shortCardGeometry}[2].card.height === 94`);
      const tallerSlots = await run(shortCardGeometry);
      assert.deepEqual(tallerSlots.map(({ card }) => card.height), [28, 28, 94]);
      for (const { title, card } of tallerSlots.slice(0, 2)) {
        assert.ok(Math.abs((title.top + title.bottom) - (card.top + card.bottom)) < 1);
      }
      const [, short, following] = tallerSlots.map(({ card }) => card);
      assert.ok(following.top < short.bottom);
      assert.ok(following.right < short.left || short.right < following.left);
    } finally {
      await run(`${setHourHeight}.removeProperty('--hour-height')`);
    }
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();

    await type(composer, 'Stretch every morning');
    await waitFor(`document.querySelector('[data-event-token="repeat"]')?.textContent === 'Every morning'`);
    assert.match(await run(`document.querySelector('.composer-feedback').textContent`), /^Add a time/);
    await type(composer, 'Stretch every morning at 6:10');
    await waitFor(`document.querySelector('[data-event-token="time"]')?.textContent === '06:10'`);
    await sendChat();
    await durable();
    const stretchState = (await stored()).state;
    const stretch = stretchState.eventSeries.find(series => series.title === 'Stretch');
    assert.equal(stretch.repeat, 'daily');
    assert.equal(stretch.start, 370);
    const stretchTask = stretchState.tasks.find(task => task.eventSeriesId === stretch.id);
    await click(`.timeline-event[data-task-id="${stretchTask.id}"] .calendar-event`);
    const eventOptions = '.task-card button[aria-label="Event options"]';
    const eventMenu = "document.querySelector('.event-card-menu')";
    const futureDeleteDialog = "document.querySelector('dialog[open]')";
    await click(eventOptions);
    assert.match(await run(`${eventMenu}.querySelector('[aria-keyshortcuts="Delete"]').textContent.trim()`), /^Delete this event/);
    await button('Delete all future events', eventMenu);
    await button('Cancel', futureDeleteDialog);
    assert.ok((await stored()).state.eventSeries.some(series => series.id === stretch.id));
    await click(eventOptions);
    await button('Delete all future events', eventMenu);
    await button('Delete all future events', futureDeleteDialog);
    await durable();
    assert.equal((await stored()).state.eventSeries.some(series => series.id === stretch.id), false);

    const press = async (keyCode, modifiers = []) => {
      window.webContents.sendInputEvent({type:'keyDown', keyCode, modifiers});
      window.webContents.sendInputEvent({type:'keyUp', keyCode, modifiers});
      await new Promise(resolve => setTimeout(resolve, 35));
    };
    const rawComposer = () => run(`Array.from(document.querySelector('.composer-text').childNodes).map(n => n.dataset?.raw ?? n.textContent).join('')`);
    const caretAtTag = async (kind, side) => run(`(() => {
      const root = document.querySelector('.composer-text');
      const tag = root.querySelector('[data-event-token="${kind}"]');
      root.focus();
      const range = document.createRange();
      range.${side === 'before' ? 'setStartBefore' : 'setStartAfter'}(tag);
      range.collapse(true);
      const selection = window.getSelection();
      selection.removeAllRanges(); selection.addRange(range);
    })()`);

    // A deletion unwraps the touched tag first, then the next key edits ordinary text.
    await type(composer, 'Backspace test tomorrow at 2pm');
    await caretAtTag('time', 'after');
    await press('Backspace');
    assert.equal(await rawComposer(), 'Backspace test tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="time"]')`), false);
    assert.equal(await run(`!!document.querySelector('[data-event-token="date"]')`), true);
    await press('Backspace');
    assert.equal(await rawComposer(), 'Backspace test tomorrow at 2p');
    assert.equal(await run(`!!document.querySelector('[data-event-token="time"]')`), false);
    await window.webContents.insertText('m');
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(await rawComposer(), 'Backspace test tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="time"]')`), true, 'repairing the text must recreate the time tag');
    await compact();

    await type(composer, '');
    await type(composer, 'Forward deletion test tomorrow at 2pm');
    await caretAtTag('date', 'before');
    await press('Delete');
    assert.equal(await rawComposer(), 'Forward deletion test tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="date"]')`), false);
    await press('Delete');
    assert.equal(await rawComposer(), 'Forward deletion test omorrow at 2pm');
    await window.webContents.insertText('t');
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(await rawComposer(), 'Forward deletion test tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="date"]')`), true, 'repair after forward Delete must recreate the date tag');
    await compact();

    // Every recognised detail can recover after unwrapping and ordinary text editing.
    for (const [kind, source] of [
      ['date', 'Repair date tomorrow'],
      ['date', 'Repair ISO 2026-10-30'],
      ['time', 'Repair clock tomorrow at 14:55'],
      ['duration', 'Repair duration tomorrow at 2pm for 45 minutes'],
      ['repeat', 'Repair repeat tomorrow at 2pm every week'],
      ['allDay', 'Repair whole day tomorrow all day'],
    ]) {
      await type(composer, '');
      await type(composer, source);
      await caretAtTag(kind, 'after');
      await press('Backspace');
      assert.equal(await rawComposer(), source, `${kind}: first Backspace only unwraps`);
      assert.equal(await run(`!!document.querySelector('[data-event-token="${kind}"]')`), false);
      await press('Backspace');
      assert.equal(await rawComposer(), source.slice(0, -1), `${kind}: next Backspace deletes one character`);
      assert.equal(await run(`!!document.querySelector('[data-event-token="${kind}"]')`), false, `${kind}: deletion stays plain even when the shorter text is still valid`);
      await window.webContents.insertText(source.at(-1));
      await new Promise(resolve => setTimeout(resolve, 35));
      assert.equal(await rawComposer(), source, `${kind}: repair preserves the complete raw text`);
      assert.equal(await run(`!!document.querySelector('[data-event-token="${kind}"]')`), true, `${kind}: typing a valid detail recognises the tag again`);
      await compact();
    }

    // Typing elsewhere must not re-wrap an untouched detail that is still being edited.
    await type(composer, '');
    await type(composer, 'Other edits tomorrow at 2pm');
    await caretAtTag('date', 'after');
    await press('Backspace');
    await run(`(() => {const root=document.querySelector('.composer-text'); const range=document.createRange(); range.setStart(root.firstChild,0); range.collapse(true); const selection=window.getSelection(); selection.removeAllRanges(); selection.addRange(range);})()`);
    await window.webContents.insertText('New ');
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(await rawComposer(), 'New Other edits tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="date"]')`), false, 'an unrelated title insertion must leave the unwrapped date alone');
    assert.equal(await run(`!!document.querySelector('[data-event-token="time"]')`), true);
    await run(`(() => {const root=document.querySelector('.composer-text'); const text=Array.from(root.childNodes).find(node=>node.nodeType===Node.TEXT_NODE && node.textContent.includes('tomorrow')); const range=document.createRange(); range.setStart(text,text.textContent.indexOf('tomorrow')+8); range.collapse(true); const selection=window.getSelection(); selection.removeAllRanges(); selection.addRange(range);})()`);
    await press('Backspace');
    assert.equal(await rawComposer(), 'New Other edits tomorro at 2pm');
    await window.webContents.insertText('w');
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(await rawComposer(), 'New Other edits tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="date"]')`), true, 'repair still recognises the date after unrelated text shifted its position');
    await compact();
    console.log('PASS renderer: typing repairs date, ISO date, time, duration, repeat and all-day tags after Backspace/Delete; unrelated text edits retain raw details');

    // Selected tags also become raw text before a second deletion removes the selection.
    await type(composer, '');
    await type(composer, 'Selection test tomorrow at 2pm for 45 min');
    await run(`(() => {
      const root=document.querySelector('.composer-text'); root.focus();
      const range=document.createRange();
      range.setStartBefore(root.querySelector('[data-event-token="date"]'));
      range.setEndAfter(root.querySelector('[data-event-token="time"]'));
      const selection=window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    })()`);
    await press('Backspace');
    assert.equal(await rawComposer(), 'Selection test tomorrow at 2pm for 45 min');
    assert.equal(await run(`document.querySelectorAll('[data-event-token="date"], [data-event-token="time"]').length`), 0);
    await press('Backspace');
    assert.equal(await rawComposer(), 'Selection test  for 45 min');
    await compact();

    // Word deletion that reaches a tag also unwraps it before discarding any text.
    await type(composer, '');
    await type(composer, 'Shortcut test tomorrow at 2pm ');
    await press('Backspace', ['control']);
    assert.equal(await rawComposer(), 'Shortcut test tomorrow at 2pm ');
    assert.equal(await run(`!!document.querySelector('[data-event-token="time"]')`), false);
    await compact();

    await type(composer, '');
    await type(composer, 'Focused deletion tomorrow at 2pm');
    await run(`document.querySelector('[data-event-token="time"]').focus()`);
    await press('Delete');
    assert.equal(await rawComposer(), 'Focused deletion tomorrow at 2pm');
    assert.equal(await run(`!!document.querySelector('[data-event-token="time"]')`), false);
    await compact();

    // Repeated arrows retain tag focus; adjacent caret arrows use the same date/time adjustment.
    await type(composer, '');
    await type(composer, 'Keyboard event tomorrow at 2pm for 45 min');
    await caretAtTag('time', 'after');
    await press('Up', ['shift']);
    assert.equal(await rawComposer(), 'Keyboard event tomorrow at 2pm for 45 min', 'Shift+Up selects text without changing the schedule');
    await run(`document.querySelector('[data-event-token="date"]').focus()`);
    await press('Up');
    await press('Up');
    await press('Down');
    assert.equal(await run(`document.activeElement.dataset.eventToken`), 'date');
    await run(`document.querySelector('[data-event-token="time"]').focus()`);
    await press('Up');
    await press('Up');
    await press('Down');
    assert.equal(await run(`document.activeElement.dataset.eventToken`), 'time');
    assert.equal(await run(`document.querySelector('[data-event-token="time"]').textContent`), '14:05');
    await caretAtTag('time', 'before');
    await press('Down');
    assert.equal(await run(`document.querySelector('[data-event-token="time"]').textContent`), '14:00');
    await caretAtTag('time', 'after');
    await press('Up');
    assert.equal(await run(`document.querySelector('[data-event-token="time"]').textContent`), '14:05');
    assert.equal(await run(`!!document.querySelector('.composer-token-picker')`), false);
    await compact();
    await press('Enter');
    await durable();
    const keyboardEvent = (await stored()).state.tasks.find(task => task.title === 'Keyboard event');
    assert.equal(keyboardEvent.date, cal.addDays(tomorrow, 1));
    assert.equal(keyboardEvent.start, 845);
    assert.equal(keyboardEvent.minutes, 45);
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    assert.deepEqual((await stored()).state.tasks, beforeEvent.state.tasks);
    // Moving tonight's date keeps the inferred evening range.
    await type(composer, 'Dinner tonight 7–9');
    assert.equal(await run(`document.querySelector('[data-event-token="time"]').textContent`), '19:00');
    await run(`document.querySelector('[data-event-token="date"]').focus()`);
    await press('Up');
    assert.equal(await rawComposer(), `Dinner ${tomorrow} 19:00 to 21:00`);
    await type(composer, '');
    await type(composer, 'Review tomorrow morning at 6');
    assert.equal(await run(`document.querySelector('[data-event-token="date"]').dataset.raw`), 'tomorrow morning');
    assert.equal(await run(`document.querySelector('[data-event-token="time"]').textContent`), '06:00');
    await type(composer, '');
    // Arrow edits retain a range's duration and an implicit weekly recurrence.
    await type(composer, 'Team review every Friday from 2pm to 3pm');
    await run(`document.querySelector('[data-event-token="date"]').focus()`);
    await press('Up');
    await run(`document.querySelector('[data-event-token="time"]').focus()`);
    await press('Up');
    await sendChat();
    await durable();
    const weeklyState = (await stored()).state;
    const weeklyRange = weeklyState.tasks.find(task => task.title === 'Team review');
    assert.equal(new Date(`${weeklyRange.date}T12:00:00Z`).getUTCDay(), 6);
    assert.equal(weeklyRange.start, 845);
    assert.equal(weeklyRange.minutes, 60);
    assert.equal(weeklyState.eventSeries.find(series => series.id === weeklyRange.eventSeriesId).repeat, 'weekly');
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    assert.deepEqual((await stored()).state.tasks, beforeEvent.state.tasks);
    console.log('PASS renderer: separate date/time tags; Backspace/Delete unwrap before normal editing; selected tags retain text; repeated and adjacent arrow adjustments save correctly');

    // Native incremental typing must survive chip replacement without losing suffixes/caret.
    await type(composer, '');
    for (const fragment of ['Native typing Fri', 'day', ' at 2:', '55', 'pm', ' for 45', ' min']) {
      await window.webContents.insertText(fragment);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    await waitFor(`document.querySelector('[data-event-token="time"]')?.textContent.includes('14:55')`);
    assert.equal(await run(`document.querySelector('[data-event-token="duration"]').dataset.raw`), 'for 45 min');
    const nativeRaw = await run(`Array.from(document.querySelector('.composer-text').childNodes).map(n => n.dataset?.raw ?? n.textContent).join('')`);
    assert.equal(nativeRaw, 'Native typing Friday at 2:55pm for 45 min');
    await sendChat();
    await durable();
    const native = (await stored()).state.tasks.find(task => task.title === 'Native typing');
    assert.ok(native);
    assert.equal(native.start, 895);
    assert.equal(native.minutes, 45);
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();

    // Removing the date leaves an incomplete draft in the same composer.
    await type(composer, 'Incomplete tomorrow at 2pm for 45 min');
    await run(`(() => { const chip=document.querySelector('[data-event-token="date"]'); chip.remove(); document.querySelector('.composer-text').dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sendChat();
    await waitFor(`document.querySelector('.composer-feedback[role="alert"]')?.textContent.includes('Add a date')`);
    await compact();
    assert.deepEqual((await stored()).state.tasks, beforeEvent.state.tasks);

    // Conflicts retain the draft; editing its chip can save an event ending at midnight.
    await type(composer, 'Conflicting review tomorrow at 9am');
    await sendChat();
    await waitFor(`document.querySelector('.composer-feedback[role="alert"]')?.textContent.includes('overlaps')`);
    assert.deepEqual((await stored()).state.tasks, beforeEvent.state.tasks);
    await click('[data-event-token="time"]');
    await type('.composer-token-picker input[type="time"]', '23:30');
    await button('Done', "document.querySelector('.composer-token-picker')");
    await sendChat();
    await durable();
    const midnight = (await stored()).state.tasks.find(task => task.title === 'Conflicting review');
    assert.equal(midnight.start, 1410);
    assert.equal(midnight.minutes, 30);
    await compact();
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();

    // Typing an unfinished end keeps the start tagged and adds the end tag once valid.
    await type(composer, 'Draft range tomorrow from 2pm');
    for (const fragment of [' to ', '1', '5:', '3']) {
      await window.webContents.insertText(fragment);
      await new Promise(resolve => setTimeout(resolve, 35));
      assert.deepEqual(await run(`Array.from(document.querySelectorAll('[data-event-token="time"]'), tag => tag.textContent)`), ['14:00']);
    }
    await window.webContents.insertText('0');
    await waitFor(`document.querySelector('[data-chip-control="endTime"]')?.textContent === '15:30'`);

    // Both endpoints stay visible when moving a time range, and the end can be edited independently.
    await type(composer, 'Range review tomorrow from 2pm to 3pm');
    await click('[data-event-token="time"]');
    await type('.composer-token-picker input[type="time"]', '16:00');
    await button('Done', "document.querySelector('.composer-token-picker')");
    assert.deepEqual(await run(`Array.from(document.querySelectorAll('[data-event-token="time"]'), tag => tag.textContent)`), ['16:00', '17:00']);
    assert.equal(await run(`document.querySelector('[data-chip-control="time"]').nextSibling.textContent`), ' - ');
    await click('[data-chip-control="endTime"]');
    await type('.composer-token-picker input[type="time"]', '17:30');
    await button('Done', "document.querySelector('.composer-token-picker')");
    await sendChat();
    await durable();
    const range = (await stored()).state.tasks.find(task => task.title === 'Range review');
    assert.equal(range.start, 960);
    assert.equal(range.minutes, 90);
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();

    // A small chip picker converts a timed draft to an all-day repeating event.
    await type(composer, 'Launch day tomorrow at 2pm for 45 min every week');
    await click('[data-event-token="date"]');
    await click('.composer-token-picker input[type="checkbox"]');
    await button('Done', "document.querySelector('.composer-token-picker')");
    await sendChat();
    await durable();
    const allDayState = (await stored()).state;
    const allDay = allDayState.tasks.find(task => task.title === 'Launch day');
    assert.equal(allDay.allDay, true);
    assert.equal(allDay.start, 0);
    assert.equal(allDay.minutes, 1440);
    assert.equal(allDayState.eventSeries.find(series => series.id === allDay.eventSeriesId).repeat, 'weekly');
    await compact();
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();

    // A shared time range creates both dates and keeps each date independently editable.
    const shiftDates = [10, 11, 12].map(days => cal.addDays(tomorrow, days));
    await type(composer, `Batch shift ${shiftDates[0]} and ${shiftDates[1]} from 11:00 to 16:00`);
    await waitFor(`document.querySelector('[aria-label="Add 2 events"]') !== null`);
    await run(`document.querySelectorAll('[data-event-token="date"]')[1].click()`);
    await type('.composer-token-picker input[type="date"]', shiftDates[2]);
    await button('Done', "document.querySelector('.composer-token-picker')");
    await waitFor(`document.querySelectorAll('[data-event-token="date"]')[1]?.dataset.raw === ${JSON.stringify(shiftDates[2])}`);
    await sendChat();
    await durable();
    const shifts = (await stored()).state.tasks.filter(task => task.title === 'Batch shift');
    assert.deepEqual(shifts.map(task => [task.date, task.start, task.minutes]), [
      [shiftDates[0], 660, 300],
      [shiftDates[2], 660, 300],
    ]);
    await compact();
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    assert.equal((await stored()).state.tasks.some(task => task.title === 'Batch shift'), false);

    // On narrow weeks the new card is brought into the visible horizontal and vertical area.
    window.setSize(390, 844);
    await type(composer, 'Morning review Sunday at 5am for 45 min');
    await capture('inline-event-narrow-typing.png');
    await sendChat();
    await durable();
    const narrow = (await stored()).state.tasks.find(task => task.title === 'Morning review');
    await waitFor(`(() => {const card=document.querySelector('.timeline-event[data-task-id="${narrow.id}"] .calendar-event'); if(!card) return false; const r=card.getBoundingClientRect(); const area=document.querySelector('.week-scroll').getBoundingClientRect(); const header=document.querySelector('.timeline-heading').getBoundingClientRect(); return r.left>=area.left && r.right<=area.right+1 && r.top>=header.bottom && r.bottom<area.bottom;})()`, 'created event visible on narrow week');
    await compact();
    await capture('inline-event-narrow-created.png');
    assert.equal(await run(`document.querySelector('.composer-text').scrollWidth <= document.querySelector('.composer-text').clientWidth`), true);
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    window.setSize(1440, 980);
    assert.equal(await run('window.eventRequests'), 0);
    assert.deepEqual((await stored()).state.tasks, beforeEvent.state.tasks);
    console.log('PASS renderer: inline date/time chips → Enter → calendar box/SQLite/Undo without AI or expanded chat; native typing, chip edits, missing details, conflicts, midnight, all-day recurrence and narrow reveal');

    // Seed only this isolated profile, then exercise the shared goal/calendar row.
    const reloadGoalPage = () => new Promise(resolve => {
      window.webContents.once('did-finish-load',resolve);
      window.webContents.reload();
    });
    await durable();
    const goalStore = openCalendarStore(dataRoot);
    const goalSnapshot = goalStore.load('main');
    const goalToday = cal.localDate(goalSnapshot.state.settings.timezone);
    const goalFixture = {...goalSnapshot.state,
      goals:[
        ...goalSnapshot.state.goals,
        {id:'renderer-goal',name:'Renderer goal',color:'slate',status:'active',recurrence:null},
        {id:'renderer-later',name:'Renderer later goal',color:'amber',status:'later',recurrence:null},
      ],
      tasks:[...goalSnapshot.state.tasks,{id:'renderer-goal-task',goalId:'renderer-goal',title:'Goal row task',date:goalToday,start:1080,minutes:30,slotId:'renderer-goal-task',status:'pending',dependsOn:[]}],
    };
    for(let index=0;index<16;index++) goalFixture.tasks.push({id:`goal-history-${index}`,goalId:'renderer-goal',title:`Earlier step ${index+1}`,date:cal.addDays(goalToday,-index-1),start:1080,minutes:30,slotId:`goal-history-${index}`,status:'done',dependsOn:[]});
    for(let index=0;index<16;index++) goalFixture.tasks.push({id:`goal-missed-${index}`,goalId:'renderer-goal',title:`Missed step ${index+1}`,date:cal.addDays(goalToday,-index-30),start:1080,minutes:30,slotId:`goal-missed-${index}`,status:'consolidated',dependsOn:[]});
    goalStore.save('main',goalFixture,goalSnapshot.storageVersion);
    goalStore.close();
    await reloadGoalPage();
    await waitFor(`document.querySelector('button[aria-label="Edit goal Renderer goal"]')?.textContent.trim() === 'Edit'`);
    await button('Today');
    await waitFor(`!!document.querySelector('.timeline-event[data-task-id="renderer-goal-task"]')`);
    const goalCheckbox = '.timeline-event[data-task-id="renderer-goal-task"] [role="checkbox"]';
    await assertCircle(`${goalCheckbox} .task-completion-mark`);
    await click(goalCheckbox);
    await durable();
    assert.equal(await run(`document.querySelector(${JSON.stringify(goalCheckbox)}).getAttribute('aria-checked')`), 'true');
    assert.equal(await run(`!!document.querySelector('.task-card')`), false);
    assert.equal((await stored()).state.tasks.find(task => task.id === 'renderer-goal-task').status, 'done');
    await click(goalCheckbox);
    await durable();
    assert.equal(await run(`document.querySelector(${JSON.stringify(goalCheckbox)}).getAttribute('aria-checked')`), 'false');
    await click('.timeline-event[data-task-id="renderer-goal-task"] .calendar-event');
    await waitFor(`document.querySelector('.task-card .event-card-properties')?.textContent.includes('Renderer goal')`);
    const goalCardFills = await run(`[
      '.timeline-event[data-task-id="renderer-goal-task"] .calendar-event',
      '.task-card[aria-label="Task details"]',
    ].map(selector => getComputedStyle(document.querySelector(selector)).backgroundColor)`);
    assert.deepEqual(goalCardFills, [
      await themedTaskFill('.timeline-event[data-task-id="renderer-goal-task"] .calendar-event', 50),
      'rgb(255, 255, 255)',
    ]);
    await button('Mark as complete', "document.querySelector('.task-card')");
    await durable();
    assert.equal((await stored()).state.tasks.find(task => task.id === 'renderer-goal-task').status, 'done');
    await button('Mark as incomplete', "document.querySelector('.task-card')");
    await durable();
    assert.equal((await stored()).state.tasks.find(task => task.id === 'renderer-goal-task').status, 'pending');
    for (const field of ['date', 'start', 'end', 'title']) {
      await click(`.task-card [data-event-field="${field}"]`);
      assert.equal(await run(`document.activeElement.name`), field);
      assert.equal(await run(`!!document.querySelector('.task-card .all-day-toggle, .task-card .repeat-field')`), false);
      await button('Cancel', "document.querySelector('.task-card')");
    }
    await click('.task-card-close');
    assert.equal(await run(`document.querySelectorAll('.goals-rail .goal-group:not(.later) .calendar-group-item[data-group-kind="goal"] .calendar-group-row').length`),1);
    await click('input[aria-label="Show Renderer goal events"]');
    await waitFor(`!document.querySelector('.timeline-event[data-task-id="renderer-goal-task"]')`);
    await durable();
    assert.equal((await stored()).state.goals.find(goal=>goal.id==='renderer-goal').visible,false);
    await reloadGoalPage();
    await waitFor(`!!document.querySelector('input[aria-label="Show Renderer goal events"]')`);
    assert.equal(await run(`document.querySelector('input[aria-label="Show Renderer goal events"]').checked`),false);
    await click('input[aria-label="Show Renderer goal events"]');
    await waitFor(`!!document.querySelector('.timeline-event[data-task-id="renderer-goal-task"]')`);
    await durable();
    const beforeGoalEdit = (await stored()).state;
    await click('button[aria-label="Edit goal Renderer goal"]');
    await button('Edit goal', "document.querySelector('.calendar-group-menu')");
    await type('input[aria-label="Goal name"]','Renamed goal');
    await click('button[aria-label="Change goal colour"]');
    await click('.calendar-colour-palette input[aria-label="Muted teal"]');
    await click('button[aria-label="Save goal"]');
    await durable();
    const afterGoalEdit = (await stored()).state;
    assert.equal(afterGoalEdit.goals.find(goal=>goal.id==='renderer-goal').name,'Renamed goal');
    assert.equal(afterGoalEdit.goals.find(goal=>goal.id==='renderer-goal').color,'teal');
    assert.deepEqual(afterGoalEdit.tasks,beforeGoalEdit.tasks);
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    assert.deepEqual((await stored()).state.goals,beforeGoalEdit.goals);
    await button('Renderer goal', "document.querySelector('.goals-rail')");
    await waitFor(`document.querySelector('dialog[open]')?.textContent.includes('Renderer goal')`);
    assert.equal(await run(`document.querySelector('dialog[open] .goal-task-list').children.length`),15);
    await button('Show more steps (2 remaining)', "document.querySelector('dialog[open]')");
    assert.equal(await run(`document.querySelector('dialog[open] .goal-task-list').children.length`),17);
    await click('dialog[open] .missed-history summary');
    assert.equal(await run(`document.querySelector('dialog[open] .missed-history ul').children.length`),15);
    await button('Show more history (1 remaining)', "document.querySelector('dialog[open]')");
    assert.equal(await run(`document.querySelector('dialog[open] .missed-history ul').children.length`),16);
    await click('dialog[open] button[aria-label="Close dialog"]');
    await click('button[aria-label="Edit goal Renderer goal"]');
    await button('Edit goal', "document.querySelector('.calendar-group-menu')");
    await type('input[aria-label="Goal name"]','Unsaved goal name');
    await click('button[aria-label="Cancel goal editing"]');
    await button('Keep editing');
    assert.equal(await run(`document.querySelector('input[aria-label="Goal name"]').value`),'Unsaved goal name');
    assert.equal(await run(`document.querySelector('button[aria-label="Edit calendar Personal tasks"]')?.textContent.trim()`), 'Edit');
    await click('button[aria-label="Edit calendar Personal tasks"]');
    await button('Edit calendar', "document.querySelector('.calendar-group-menu')");
    await button('Discard changes');
    await waitFor(`!!document.querySelector('input[aria-label="Calendar name"]') && !document.querySelector('input[aria-label="Goal name"]')`);
    await type('input[aria-label="Calendar name"]','Shared calendar');
    await click('button[aria-label="Save calendar"]');
    await durable();
    assert.equal((await stored()).state.personalCalendar.name,'Shared calendar');
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    await button('Create new calendar', "document.querySelector('.goals-rail .personal-calendar')");
    await type('input[aria-label="Calendar name"]','Work calendar');
    await click('button[aria-label="Save calendar"]');
    await waitFor(`!!document.querySelector('input[aria-label="Show Work calendar events"]')`);
    await durable();
    const newCalendar = (await stored()).state.additionalCalendars.find(group => group.name === 'Work calendar');
    assert.ok(newCalendar);
    await button('Create event');
    await waitFor(`!!document.querySelector('.event-creator .event-card-properties select')`);
    await run(`(() => {
      const select = document.querySelector('.event-creator .event-card-properties select');
      select.value = ${JSON.stringify(newCalendar.id)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await type('.event-creator input[name="title"]', 'Work calendar appointment');
    await type('.event-creator input[name="date"]', cal.addDays(goalToday, 3));
    await type('.event-creator input[name="start"]', '09:00');
    await type('.event-creator input[name="end"]', '09:30');
    await button('Save event', "document.querySelector('.event-creator')");
    await durable();
    assert.equal((await stored()).state.tasks.find(task => task.title === 'Work calendar appointment').calendarId, newCalendar.id);
    const later = "document.querySelector('.goals-rail .goal-group.later')";
    const laterOptions = '.goals-rail .later button[aria-label="Edit goal Renderer later goal"]';
    const laterMenu = `${later}.querySelector('.calendar-group-menu')`;
    assert.equal(await run(`${later}.querySelector('.calendar-visibility').disabled`), true);
    assert.equal(await run(`document.querySelector(${JSON.stringify(laterOptions)}).textContent.trim()`), 'Edit');
    await click(laterOptions);
    assert.deepEqual(
      await run(`[...${laterMenu}.querySelectorAll('button')].map(button => button.textContent.trim())`),
      ['View goal details', 'Delete goal'],
    );
    await button('View goal details', laterMenu);
    await waitFor(`document.querySelector('dialog[open]')?.textContent.includes('Saved for later')`);
    await click('dialog[open] button[aria-label="Close dialog"]');
    await click(laterOptions);
    await button('Delete goal', laterMenu);
    await durable();
    assert.equal((await stored()).state.goals.some(goal => goal.id === 'renderer-later'), false);
    await button('Undo', "document.querySelector('.undo-toast')");
    await durable();
    assert.equal((await stored()).state.goals.find(goal => goal.id === 'renderer-later').status, 'later');
    console.log('PASS renderer: Calendar and Active goals share rows; goal visibility persists, inline name/colour edits preserve tasks and Undo, details open, dirty editors are protected');

    const choiceStore = openCalendarStore(dataRoot);
    const choiceSnapshot = choiceStore.load('main');
    const choiceFixture = cal.seed(goalToday);
    choiceFixture.sample = false;
    choiceFixture.settings.timezone = choiceSnapshot.state.settings.timezone;
    choiceStore.save('main', choiceFixture, choiceSnapshot.storageVersion);
    choiceStore.close();
    await reloadGoalPage();
    await button('Today');
    const goalTaskCard = '.timeline-event[data-task-id="walk"] .calendar-event[data-entry-type="task"]';
    await waitFor(`!!document.querySelector('${goalTaskCard}')`);
    assert.ok(await run(`getComputedStyle(document.querySelector('${goalTaskCard}')).getPropertyValue('--calendar-card-fill').trim()`));
    await click('.timeline-event[data-task-id="walk"] .calendar-event');

    const choices = "document.querySelector('.task-card-choices')";
    await waitFor(`${choices}?.querySelectorAll('label').length === 2`);
    const [firstTile, secondTile] = await run(`Array.from(${choices}.querySelectorAll('label'), tile => tile.getBoundingClientRect().toJSON())`);
    assert.equal(firstTile.top, secondTile.top);
    assert.ok(firstTile.right < secondTile.left);
    assert.equal(await run(`${choices}.querySelector('input:checked')`), null);
    await click('.task-card-choices label:has(input[value="stretch"])');
    await waitFor(`document.activeElement === ${choices}?.querySelector('input[value="stretch"]:checked')`);
    assert.equal(await run(`getComputedStyle(${choices}.querySelector('label:has(input:checked) .task-choice-mark')).visibility`), 'visible');
    await press('Up');
    await waitFor(`document.activeElement === ${choices}?.querySelector('input[value="walk"]:checked')`);
    await durable();
    assert.equal((await stored()).state.choices[`${goalToday}/move-slot`], 'walk');

    await click('.task-card-close');
    await type(composer, 'Team meeting today at 09:00 for 45 min');
    await sendChat();
    await durable();
    await addTodo('Send invoice');
    const todoCheckbox = '.todo-card [role="checkbox"][aria-label="Mark Send invoice as complete"]';
    const completedTodoCheckbox = '.todo-completed [role="checkbox"][aria-label="Mark Send invoice as incomplete"]';
    await assertCircle(`${todoCheckbox} .task-completion-mark`);
    await click(todoCheckbox);
    await waitFor(`!!document.querySelector(${JSON.stringify(completedTodoCheckbox)})`);
    await run(`document.querySelector('.todo-completed').open = true`);
    const completedTodoStyle = await run(`(() => {
      const card = document.querySelector(${JSON.stringify(completedTodoCheckbox)}).closest('.todo-card');
      const style = getComputedStyle(card);
      return [style.backgroundColor, style.borderLeftColor, style.borderLeftWidth];
    })()`);
    await click(completedTodoCheckbox);
    await waitFor(`!!document.querySelector(${JSON.stringify(todoCheckbox)})`);
    await click('button[aria-label="Schedule Send invoice"]');
    await type('.event-creator input[name="date"]', goalToday);
    await type('.event-creator input[name="start"]', '10:00');
    await type('.event-creator input[name="end"]', '10:05');
    await button('Schedule task', "document.querySelector('.event-creator')");
    await durable();
    const comparisonTasks = (await stored()).state.tasks;
    const invoice = comparisonTasks.find(task => task.title === 'Send invoice');
    const meeting = comparisonTasks.find(task => task.title === 'Team meeting');
    assert.equal(invoice.scheduledTodo, true);
    const invoiceCard = `.timeline-event[data-task-id="${invoice.id}"]`;
    await waitFor(`!!document.querySelector('${invoiceCard} .calendar-event[data-entry-type="task"]')`);
    const meetingCard = `.timeline-event[data-task-id="${meeting.id}"] .calendar-event`;
    const meetingTitleInset = await run(`(() => {
      const card = document.querySelector('${meetingCard}');
      return card.querySelector('strong').getBoundingClientRect().top - card.getBoundingClientRect().top;
    })()`);
    assert.ok(meetingTitleInset >= 0 && meetingTitleInset < 8);
    const colors = await run(`['${invoiceCard} .calendar-event', '${meetingCard}'].map(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return {
        fill: style.backgroundColor,
        accent: style.borderLeftColor,
        outline: [style.borderTopColor, style.borderRightColor, style.borderBottomColor],
        outlineWidth: style.borderTopWidth,
        leadingWidth: style.borderLeftWidth,
      };
    })`);
    assert.notEqual(colors[0].accent, colors[1].accent);
    assert.deepEqual(colors[0].outline, Array(3).fill(colors[0].accent));
    assert.equal(colors[0].fill, await themedTaskFill(`${invoiceCard} .calendar-event`, 20));
    assert.equal(colors[0].outlineWidth, '1px');
    assert.equal(colors[0].leadingWidth, '6px');
    assert.notEqual(colors[0].fill, colors[1].fill);
    assert.notDeepEqual(colors[0].outline, colors[1].outline);
    const invoiceCheckbox = `${invoiceCard} [role="checkbox"]`;
    await assertCircle(`${invoiceCheckbox} .task-completion-mark`);
    const checkboxSizes = await run(`(() => {
      const button = document.querySelector('${invoiceCheckbox}');
      const mark = button.querySelector('.task-completion-mark');
      return [mark.getBoundingClientRect().height, button.getBoundingClientRect().height];
    })()`);
    assert.deepEqual(checkboxSizes, [16, 28]);
    await click(invoiceCheckbox);
    await durable();
    assert.equal(await run(`document.querySelector('${invoiceCheckbox}').getAttribute('aria-checked')`), 'true');
    assert.equal((await stored()).state.tasks.find(task => task.id === invoice.id).status, 'done');
    const completedTheme = await run(`(() => {
      const card = document.querySelector('${invoiceCard} .calendar-event.done');
      const style = getComputedStyle(card);
      const check = getComputedStyle(document.querySelector('${invoiceCheckbox} .task-completion-mark'));
      return {
        palette: style.getPropertyValue('--goal-surface').trim(),
        fill: style.backgroundColor,
        accent: style.borderLeftColor,
        leadingWidth: style.borderLeftWidth,
        check: check.backgroundColor,
        checkRing: check.backgroundImage,
        title: getComputedStyle(card.querySelector('.event-title')).color,
        titleDecoration: getComputedStyle(card.querySelector('.event-title')).textDecorationLine,
        rowDecoration: getComputedStyle(card.querySelector('strong')).textDecorationLine,
      };
    })()`);
    assert.equal(completedTheme.palette, '#e3e3e3');
    assert.deepEqual(
      [completedTheme.fill, completedTheme.accent, completedTheme.leadingWidth],
      completedTodoStyle,
    );
    assert.notEqual(completedTheme.accent, colors[0].accent);
    assert.equal(completedTheme.check, completedTheme.title);
    assert.match(completedTheme.checkRing, /radial-gradient.*rgb\(255, 255, 255\)/);
    assert.equal(completedTheme.titleDecoration, 'line-through');
    assert.equal(completedTheme.rowDecoration, 'none');
    assert.equal(await run(`!!document.querySelector('.task-card')`), false);
    await click(meetingCard);
    await waitFor(`!!document.querySelector('.task-card[aria-label="Event details"]')`);
    assert.equal(await run(`!!document.querySelector('.task-card .task-card-footer')`), false);
    const detailsSurface = `(() => {
      const style = getComputedStyle(document.querySelector('.task-card'));
      return [style.backgroundColor, style.borderTopColor, style.borderLeftWidth];
    })()`;
    const eventDetailsSurface = await run(detailsSurface);
    await click(eventOptions);
    await button('Change to task', eventMenu);
    await durable();
    await waitFor(`document.querySelector('${meetingCard}').dataset.entryType === 'task'`);
    await waitFor(`!!document.querySelector('.task-card[aria-label="Task details"]')`);
    assert.equal(await run(`!!document.querySelector('.task-card .task-card-footer')`), true);
    const selectedTaskSlot = await run(`(() => {
      const style = getComputedStyle(document.querySelector('${meetingCard}.selected'));
      return [style.backgroundColor, style.borderLeftWidth, style.outlineStyle];
    })()`);
    assert.deepEqual(selectedTaskSlot, [await themedTaskFill(meetingCard, 50), '6px', 'none']);
    assert.deepEqual(await run(detailsSurface), eventDetailsSurface);
    assert.deepEqual(
      (await stored()).state.tasks.find(task => task.id === meeting.id),
      { ...meeting, scheduledTodo: true },
    );

    await click('.task-card-close');
    await durable();
    const recoveryStore = openCalendarStore(dataRoot);
    const recoverySnapshot = recoveryStore.load('main');
    const yesterday = cal.addDays(goalToday, -1);
    const recoveryFixture = cal.blank(yesterday);
    recoveryFixture.settings = {
      ...recoverySnapshot.state.settings,
      useAvailableTime: true,
      start: 840,
      end: 1020,
    };
    recoveryFixture.goals = [
      {id:'onboarding', name:'Onboarding', color:'slate', status:'active', recurrence:null},
      {id:'components', name:'Components', color:'teal', status:'active', recurrence:null},
    ];
    recoveryFixture.tasks = [
      {id:'sketch', goalId:'onboarding', date:yesterday, start:720, title:'Sketch onboarding flow', minutes:60, slotId:'sketch', status:'pending', dependsOn:[]},
      {id:'review', goalId:'components', date:yesterday, start:780, title:'Review component states', minutes:60, slotId:'review', status:'pending', dependsOn:[]},
      {id:'handoff', goalId:'components', date:yesterday, start:840, title:'Write handoff notes', minutes:60, slotId:'handoff', status:'pending', dependsOn:['review']},
      {id:'busy-today', goalId:null, date:goalToday, start:0, title:'Busy today', minutes:1440, slotId:'busy-today', status:'pending', dependsOn:[]},
    ];
    recoveryStore.save('main', recoveryFixture, recoverySnapshot.storageVersion);
    recoveryStore.close();
    await reloadGoalPage();
    await waitFor(`[...document.querySelectorAll('.recovery-actions button')].some(button => button.textContent.trim() === 'Undo the changes')`);
    await button('Review changes');
    const recoveryDialog = "document.querySelector('dialog.recovery-dialog[open]')";
    await waitFor(`${recoveryDialog}?.querySelector('h2').textContent === 'Review change'`);
    await durable();
    const updatedTasks = (await stored()).state.tasks;
    const comparison = await run(`(() => {
      const dialog = ${recoveryDialog};
      const times = [...dialog.querySelectorAll('.recovery-time-gutter span')];
      const hourHeight = times[1].offsetTop - times[0].offsetTop;
      const firstHour = Number(times[0].textContent.slice(0, 2));
      return [...dialog.querySelectorAll('.recovery-panel')].map(panel => {
        const label = panel.querySelector('.recovery-panel-label');
        return {
          label: label.textContent,
          labelBackground: getComputedStyle(label).backgroundColor,
          days: [...panel.querySelectorAll('.recovery-day')].map(column => ({
            date: column.querySelector('time').dateTime,
            slots: [...column.querySelectorAll('.recovery-task-slot')].map(slot => {
              const card = slot.querySelector('.calendar-event');
              return {
                title: card.querySelector('.event-title').textContent,
                range: card.querySelector('.event-minutes').textContent,
                color: card.dataset.goalColor,
                start: firstHour * 60 + (slot.offsetTop - 1) * 60 / hourHeight,
              };
            }),
          })),
        };
      });
    })()`);
    const [before, after] = comparison;
    assert.deepEqual(comparison.map(panel => [panel.label, panel.labelBackground]), [
      ['Before', 'rgba(0, 0, 0, 0)'],
      ['After', 'rgba(0, 0, 0, 0)'],
    ]);
    assert.deepEqual(before.days.map(day => [day.date, day.slots.length]), [[yesterday, 3]]);
    assert.deepEqual(after.days.map(day => [day.date, day.slots.length]), [
      [cal.addDays(goalToday, 1), 2],
      [cal.addDays(goalToday, 2), 1],
    ]);
    await waitFor(`${recoveryDialog}.querySelectorAll('.recovery-arrows > path').length === 3`);
    assert.equal(await run(`(() => {
      const calendar = ${recoveryDialog}.querySelector('.recovery-calendar');
      const bounds = calendar.getBoundingClientRect();
      const paths = [...calendar.querySelectorAll('.recovery-arrows > path')];
      const near = (a, b) => Math.abs(a - b) < 1;
      return [...calendar.querySelectorAll('[data-recovery-side="before"] [data-recovery-task]')].every(slot => {
        const source = slot.getBoundingClientRect();
        const target = calendar.querySelector('[data-recovery-side="after"] [data-recovery-task="' + slot.dataset.recoveryTask + '"]').getBoundingClientRect();
        return paths.some(path => {
          const start = path.getPointAtLength(0);
          const end = path.getPointAtLength(path.getTotalLength());
          return near(start.x + bounds.left, source.right) && near(start.y + bounds.top, source.top + source.height / 2) &&
            near(end.x + bounds.left + 2, target.left) && near(end.y + bounds.top, target.top + target.height / 2);
        });
      });
    })()`), true);
    for (const task of recoveryFixture.tasks.filter(item => item.goalId)) {
      const updated = updatedTasks.find(item => item.id === task.id);
      const color = recoveryFixture.goals.find(goal => goal.id === task.goalId).color;
      for (const [panel, item] of [[before, task], [after, updated]]) {
        const column = panel.days.find(entry => entry.date === item.date);
        assert.deepEqual(column.slots.find(slot => slot.title === item.title), {
          title: item.title,
          range: `${cal.clockTime(item.start)}–${cal.clockTime(item.start + item.minutes)}`,
          color,
          start: item.start,
        });
      }
    }
    await capture('recovery-review.png');
    window.setSize(390, 844);
    await waitFor(`innerWidth < 420`);
    assert.equal(await run(`${recoveryDialog}.scrollWidth <= ${recoveryDialog}.clientWidth`), true);
    assert.equal(await run(`(() => {
      const area = ${recoveryDialog}.querySelector('.recovery-calendar-scroll');
      const [before, after] = area.querySelectorAll('.recovery-panel');
      const columns = [...area.querySelectorAll('.day-column')];
      const firstHour = area.querySelector('.recovery-time-gutter').getBoundingClientRect().top;
      return area.scrollWidth > area.clientWidth &&
        after.getBoundingClientRect().left > before.getBoundingClientRect().right &&
        columns.every(column => Math.abs(column.getBoundingClientRect().top - firstHour) < 1);
    })()`), true);
    await click('dialog.recovery-dialog button[aria-label="Close dialog"]');
    await waitFor(`!${recoveryDialog}`);
    await button('Review changes');
    await button('Undo the change', recoveryDialog);
    await waitFor(`!${recoveryDialog} && !document.querySelector('.recovery')`);
    await durable();
    assert.deepEqual((await stored()).state.tasks, recoveryFixture.tasks);
    console.log('PASS renderer: recovery review displays dated before/after time slots and restores the original schedule on Undo');


    window.setSize(1440, 980);
    const goalPlan = {
      goalName: "Renderer portfolio",
      kind: "project",
      clarification: null,
      perWeek: null,
      tasks: [
        { title: "Pick case studies", minutes: 15, dependsOn: [] },
        { title: "Outline a case study", minutes: 20, dependsOn: [0] },
        { title: "Collect screenshots", minutes: 10, dependsOn: [] },
      ],
    };
    await run(`window.goalPlanningFetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const url = String(args[0]);
        if (url.endsWith('/api/plan'))
          return Response.json({plan:${JSON.stringify(goalPlan)}});
        const response = await window.goalPlanningFetch(...args);
        if (!url.endsWith('/api/session')) return response;
        return Response.json({...await response.json(), connected:true,
          models:[{id:'synthetic-model', name:'Synthetic model'}]});
      };
      window.dispatchEvent(new Event('focus'));`);
    await button("Create new goals");
    await waitFor(`!!document.querySelector('dialog[open] textarea')`);
    await run(`(() => {
      const input = document.querySelector('dialog[open] textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Build a portfolio');
      input.dispatchEvent(new Event('input', {bubbles:true}));
    })()`);
    await button("Generate the plan");
    await waitFor(`document.querySelector('dialog .first-goal-step')?.textContent.includes('Pick case studies')`);
    assert.equal(await run(`document.querySelector('.goal-repeat-field input[type="checkbox"]').checked`), false);
    assert.equal(await run(`!!document.querySelector('.plan-editor select option[value="project"]')`), false);
    await click('.goal-repeat-field input[type="checkbox"]');
    await assertCircle('.goal-repeat-field input[type="checkbox"]');
    await waitFor(`document.querySelector('.goal-repeat-field input[type="number"]')?.value === '3'`);
    await type('.goal-repeat-field input[type="number"]', '4');
    await durable();
    assert.equal((await stored()).state.draft.plan.perWeek, 4);
    await click('.goal-repeat-field input[type="checkbox"]');
    await waitFor(`document.querySelector('.first-goal-step')?.textContent.includes('Pick case studies')`);
    assert.equal(await run(`!!document.querySelector('.goal-repeat-field input[type="number"]')`), false);
    assert.equal(await run(`!!document.querySelector('.dependency-field')`), false);
    await run(`(() => {
      const rows = document.querySelectorAll('.editable-task');
      const handle = rows[2].querySelector('.step-drag-handle');
      const dataTransfer = new DataTransfer();
      handle.dispatchEvent(new DragEvent('dragstart', {bubbles:true, dataTransfer}));
      rows[0].dispatchEvent(new DragEvent('dragover', {bubbles:true, cancelable:true, dataTransfer}));
      rows[0].dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer}));
    })()`);
    await waitFor(`document.querySelector('.first-goal-step')?.textContent.includes('Collect screenshots')`);
    assert.equal(await run(`document.querySelector('.editable-task .step-number').textContent.trim()`), "1");
    assert.equal(await run(`document.querySelector('.editable-task input').value`), "Collect screenshots");
    await durable();
    assert.deepEqual((await stored()).state.draft.plan.tasks.map((item) => item.dependsOn), [[], [], [1]]);
    await run(`(() => {
      const handle = document.querySelector('.step-drag-handle');
      handle.focus();
      handle.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true}));
    })()`);
    await waitFor(`document.activeElement.getAttribute('aria-label') === 'Reorder step 2'`);
    await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true}))`);
    await waitFor(`document.activeElement.getAttribute('aria-label') === 'Reorder step 3'`);
    assert.equal((await stored()).state.goals.some((item) => item.name === goalPlan.goalName), false);
    await button("Confirm first step");
    await waitFor(`document.querySelector('.todo-goal-group')?.textContent.includes('Outline a case study')`);
    await durable();
    let savedGoal = (await stored()).state;
    const portfolio = savedGoal.goals.find((item) => item.name === goalPlan.goalName);
    const firstStep = savedGoal.tasks.find((item) => item.goalId === portfolio.id);
    assert.equal(savedGoal.tasks.filter((item) => item.goalId === portfolio.id).length, 1);
    assert.equal(firstStep.title, "Pick case studies");
    const unscheduledSteps = savedGoal.unscheduledGoalTasks.filter((step) => step.goalId === portfolio.id);
    assert.deepEqual(unscheduledSteps.map((item) => item.title), ["Outline a case study", "Collect screenshots"]);
    assert.deepEqual(unscheduledSteps[0].dependsOn, [firstStep.id]);

    await window.reload();
    await waitFor(`!!document.querySelector('.todo-goal-group [aria-label="Schedule Outline a case study"]')`);
    await click('.todo-goal-group [aria-label="Schedule Outline a case study"]');
    await type('dialog[open] input[type="date"]', cal.addDays(firstStep.date, 1));
    await type('dialog[open] input[type="time"]', cal.clockTime(savedGoal.settings.start));
    await button("Schedule", "document.querySelector('dialog[open]')");
    await waitFor(`!document.querySelector('dialog[open]')`);
    await durable();
    savedGoal = (await stored()).state;
    assert.equal(savedGoal.tasks.find((item) => item.id === unscheduledSteps[0].id).goalId, portfolio.id);
    assert.deepEqual(savedGoal.unscheduledGoalTasks.map((item) => item.id), [unscheduledSteps[1].id]);
    await button("Undo", "document.querySelector('.undo-toast')");
    await durable();
    assert.deepEqual((await stored()).state.unscheduledGoalTasks, unscheduledSteps);
    await button(goalPlan.goalName, "document.querySelector('.goals-rail')");
    await button("Edit goal", "document.querySelector('dialog[open]')");
    assert.equal(await run(`!!document.querySelector('.goal-edit-dependencies')`), false);
    await run(`document.querySelector('.goal-edit-step:nth-child(2) .step-drag-handle')
      .dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowUp', bubbles:true}))`);
    await button("Save goal", "document.querySelector('dialog[open]')");
    await durable();
    savedGoal = (await stored()).state;
    assert.deepEqual(savedGoal.goals.find(({id}) => id === portfolio.id).stepOrder,
      [unscheduledSteps[0].id, firstStep.id, unscheduledSteps[1].id]);
    assert.deepEqual(savedGoal.unscheduledGoalTasks.find(({id}) => id === unscheduledSteps[0].id).dependsOn, []);
    assert.deepEqual(savedGoal.tasks.find(({id}) => id === firstStep.id), firstStep);
    await window.reload();
    await button(goalPlan.goalName, "document.querySelector('.goals-rail')");
    await waitFor(`!!document.querySelector('dialog[open] .goal-task-list')`);
    assert.deepEqual(await run(`[...document.querySelectorAll('dialog[open] .goal-task-list li > span')].map(
      (item) => item.firstChild.textContent.trim())`), ["Outline a case study", "Pick case studies", "Collect screenshots"]);
    console.log("PASS renderer: drag and keyboard reorder, first-step approval, booking, Undo and saved goal order");

    assert.deepEqual(problems, []);
    exitCode = 0;
  } catch (error) {
    console.error(error);
    exitCode = 1;
  } finally {
    window?.destroy();
    try {
      await runtime?.close();
    } catch (error) {
      console.error(error);
      exitCode = 1;
    }
    app.exit(exitCode);
  }
});
