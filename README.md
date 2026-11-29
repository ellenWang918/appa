<p align="center">
  <img src="src/assets/appa-character.svg" width="28" height="22" align="middle" alt="">
  <strong>appa</strong><img src="docs/appa-wordmark-dot.svg" width="8" height="5" alt="">
</p>

<h1 align="center">Make time for the next small thing.</h1>

<p align="center">
  A Windows calendar for days when getting started is the hardest part.
  Keep events, to-dos and goal steps together, and give your next action a place in your day.
</p>

<p align="center">
  <a href="https://github.com/ellenWang918/appa/releases"><strong>Get the Windows preview</strong></a>
  ·
  <a href="#build-from-source">Build from source</a>
</p>

![appa Day view with scheduled goal steps, a daily task list and an open To do list](docs/screenshots/day-and-todos.jpg)

*Day view with a scheduled event, goal steps and a sample to-do list.*

## See what’s on your plate

Switch between Day, Week, Month and Year. Keep work, personal plans and routines in colour-coded calendars, and show the ones you need. Drag an event to move it, or pull its edge to give yourself more time.

<details>
<summary>See the Week view</summary>

![appa Week view with colour-coded goal steps and an open event card](docs/screenshots/week.jpg)

*Week view with the details of a sample event open.*

</details>

## Capture it while it’s on your mind

Add a to-do without picking a date. When you’re ready, drag it onto the calendar to make time for it. Check it off when you’re done, or reopen it if there’s more to do.

For something with a time, type **“Part-time work tomorrow and Tuesday from 11:00 to 16:00”** in the bottom composer. Dates and times become editable tags as you type. Press Enter to add both shifts together. The composer also supports repeating events and works offline for this kind of quick entry.

## Give a goal a first step

Break something like **“Launch my portfolio”** into actions you can start today. Write your own steps or ask the optional AI assistant to help, then review the plan before saving it.

Add it to **Active goals** to schedule steps around existing commitments and available hours. Save it in **Later** when you want to come back to it. If you miss a few days, appa can find new times for unfinished goal work and show what moved. You can undo the change.

## Get started on Windows

Download the [Windows x64 preview installer](https://github.com/ellenWang918/appa/releases) and open the setup file. Open the app from the Start menu or desktop shortcut. A fresh installation starts with an empty calendar in your computer’s timezone.

The published preview may be older than the source on `main`. The first installer was published under the name **AI Goal Calendar**. It is unsigned, so Windows may show an unrecognised-publisher warning.

## Questions and answers

### Do I need a ChatGPT account?

The calendar, to-do list, quick event entry and manual goal planning work offline. For AI help, connect your own eligible ChatGPT account under **Settings → User**. You can ask for help with a goal, ask what’s on your calendar, or preview changes to your schedule before applying them. [See how the assistant works.](docs/chat-assistant.md)

### Where is my calendar saved?

Your calendar, goals and to-dos are stored in a SQLite database on your computer. Open **Settings → Backup** to export or import a JSON backup. Optional AI requests send your message and relevant context to OpenAI. [Desktop storage and recovery](docs/desktop.md) · [Security and privacy](SECURITY.md)

## Icon motion

See appa’s single-eyed cloud move through its Default, Thinking, Confused and Curious expressions. [Open the live icon preview](https://ellenwang918.github.io/appa-bot/).

## Build from source

Use Windows x64 and Node.js 22.13 or newer.

```sh
npm ci
npm test
npm run desktop
```

`npm run desktop` builds and launches the app. To create a Windows installer in `release/`, run `npm run desktop:dist`. For a separate browser development preview, run `npm run dev`.

[Product behaviour](docs/product.md) · [Desktop implementation](docs/desktop.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/ellenWang918/appa/issues)

## License

[MIT](LICENSE) © 2026 ZiWang. See the [third-party notices](THIRD_PARTY_NOTICES.md).
