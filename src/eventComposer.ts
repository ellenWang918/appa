import type { EventRepeatChoice, TaskEdit } from "./types.js";

export interface EventInputToken {
  kind: "date" | "time" | "duration" | "repeat" | "allDay";
  start: number;
  end: number;
  text: string;
  date?: string;
  range?: {
    startEnd: number;
    endStart: number;
    start: number;
    end: number | null;
  };
}

export interface EventInputParse {
  tokens: EventInputToken[];
  event: TaskEdit | null;
  candidate: boolean;
  issue: string | null;
  details: Partial<TaskEdit>;
  events?: TaskEdit[];
  groups?: EventInputGroup[];
}

export interface EventInputGroup {
  start: number;
  end: number;
  tokens: EventInputToken[];
  details: Partial<TaskEdit>;
}

interface Part<T> {
  token: EventInputToken;
  value: T | null;
  issue?: string;
}

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const MONTH_WORD =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEDNESDAY_TYPOS = ["wendesday", "wednsday", "wensday"];
const WEEKDAY_WORD = `(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|${WEDNESDAY_TYPOS.join("|")}|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)`;
const CLOCK_WORD =
  "(?:\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?|noon|midnight)";

function isoDate(year: number, month: number, day: number): string | null {
  if (
    year < 1000 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  const value = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function shiftDate(today: string, days: number): string {
  const value = new Date(`${today}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function overlaps(a: EventInputToken, b: EventInputToken) {
  return a.start < b.end && a.end > b.start;
}

function token(
  kind: EventInputToken["kind"],
  match: RegExpMatchArray,
): EventInputToken {
  const start = match.index!;
  return { kind, start, end: start + match[0].length, text: match[0] };
}

function clockValue(
  raw: string,
  inheritedMeridiem?: string,
  end = false,
  defaultMeridiem?: "am" | "pm",
): number | null {
  const value = raw.trim().toLowerCase().replaceAll(".", "");
  if (value === "noon") return 720;
  if (value === "midnight") return 0;
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const meridiem =
    match[3] ??
    (hour >= 1 && hour <= 12
      ? (inheritedMeridiem ?? defaultMeridiem)
      : undefined);
  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    return ((hour % 12) + (meridiem === "pm" ? 12 : 0)) * 60 + minute;
  }
  if (end && hour === 24 && minute === 0) return 1440;
  if (hour > 23) return null;
  // A bare 1–12 is not enough information to choose morning or afternoon.
  if (!match[2] && hour >= 1 && hour <= 12) return null;
  return hour * 60 + minute;
}

function meridiem(raw: string) {
  return /(am|pm)\s*$/i.exec(raw.replaceAll(".", ""))?.[1].toLowerCase();
}

export function dateMeridiem(raw: string): "am" | "pm" | undefined {
  if (/\bmorning$/i.test(raw)) return "am";
  if (/\b(?:afternoon|evening|tonight)$/i.test(raw)) return "pm";
  return undefined;
}

function eventTitle(text: string, tokens: readonly EventInputToken[]) {
  let title = text;
  for (const item of [...tokens].sort((a, b) => b.start - a.start))
    title = title.slice(0, item.start) + " " + title.slice(item.end);
  title = title
    .replace(
      /^\s*(?:(?:can|could|would)\s+you\s+|i\s+(?:need|want)\s+to\s+|i(?:'d| would)\s+like\s+to\s+|please\s+)*/i,
      "",
    )
    .replace(/^(?:add|create|schedule|book|arrange|set up|put)\s+/i, "")
    .replace(
      /^(?:(?:an?|the)\s+)?(?:event|appointment)\b\s*(?:(?:called|named|for)\s+|[:–-]\s*)?/i,
      "",
    )
    .replace(/\b(?:on|at|from|until|for)\s*(?=[,;:.!?]|$)/gi, "")
    .replace(/\s+([,;:.!?])/g, "$1")
    .replace(/([,;])(?:\s*[,;])+/g, "$1")
    .replace(/^[\s,;:–—-]+|[\s,;:–—.!?\-]+$/g, "")
    .replace(/\s+/g, " ");
  return title || "New event";
}

function parseEventGroup(text: string, today: string): EventInputParse {
  const empty = (): EventInputParse => ({
    tokens: [],
    event: null,
    candidate: false,
    issue: null,
    details: {},
  });
  if (!text.trim()) return empty();
  const body = text
    .trim()
    .replace(/^(?:(?:can|could|would)\s+you\s+|please\s+)*/i, "");
  const create = /^(?:add|create|schedule|book|arrange|set up|put)\b/i.test(
    body,
  );
  if (
    /^(?:show|list|find|search|when|what|where|why|how|is|are|do|does|did|have|has|count|move|reschedule|delete|remove|cancel|complete|mark|rename|reopen|shift|change|update)\b/i.test(
      body,
    ) ||
    /^(?:help\b|plan\b)/i.test(body) ||
    /\b(?:to[ -]?do(?:s| list)?|from (?:my|the) list)\b/i.test(body) ||
    /\b(?:existing|this|that)\s+(?:task|item|event|appointment)\b/i.test(
      body,
    ) ||
    /^(?:schedule|book|add|put|make)\s+(?:it|this|that|them)\b/i.test(body) ||
    /^(?:add|create)\s+(?:a |an |the )?goal\b/i.test(body) ||
    (!create &&
      (/[?？]/.test(text) ||
        /^i(?:\s+(?:told|promised|keep putting off|got stuck|(?:still )?didn['’]t)|['’]ve been putting off|['’]m (?:stuck|overwhelmed))\b/i.test(
          body,
        )))
  )
    return empty();

  const issues: string[] = [];
  const allParts: Part<unknown>[] = [];
  const dates: Part<string>[] = [];
  const repeats: Part<EventRepeatChoice>[] = [];
  const times: Part<{ start: number; minutes?: number }>[] = [];
  const durations: Part<number>[] = [];
  const allDays: Part<boolean>[] = [];
  const details: Partial<TaskEdit> = {};
  const free = (part: EventInputToken) =>
    !allParts.some((existing) => overlaps(existing.token, part));
  function collect<T>(
    kind: EventInputToken["kind"],
    pattern: RegExp,
    target: Part<T>[],
    parse: (match: RegExpMatchArray) => Omit<Part<T>, "token">,
  ) {
    for (const match of text.matchAll(pattern)) {
      const span = token(kind, match);
      if (!free(span)) continue;
      const part = { token: span, ...parse(match) };
      target.push(part);
      allParts.push(part);
      if (part.issue) issues.push(part.issue);
    }
  }

  const currentYear = Number(today.slice(0, 4));
  const validToday =
    /^\d{4}-\d{2}-\d{2}$/.test(today) &&
    isoDate(currentYear, Number(today.slice(5, 7)), Number(today.slice(8))) ===
      today;
  if (!validToday)
    return {
      ...empty(),
      candidate: true,
      issue: "Choose a valid calendar date.",
    };
  function calendarDate(
    year: number,
    month: number,
    day: number,
    suppliedYear: boolean,
  ) {
    let value = isoDate(year, month, day);
    if (!suppliedYear && value && value < today)
      value = isoDate(year + 1, month, day);
    return { value, ...(value ? {} : { issue: "Choose a valid date." }) };
  }
  collect("date", /\b(?:on\s+)?(\d{4})-(\d{1,2})-(\d{1,2})\b/gi, dates, (m) =>
    calendarDate(Number(m[1]), Number(m[2]), Number(m[3]), true),
  );
  collect(
    "date",
    new RegExp(
      `\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_WORD})\\.?(?:\\s*,?\\s+(\\d{4}))?\\b`,
      "gi",
    ),
    dates,
    (m) =>
      calendarDate(
        Number(m[3] ?? currentYear),
        MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)) + 1,
        Number(m[1]),
        !!m[3],
      ),
  );
  collect(
    "date",
    new RegExp(
      `\\b(?:on\\s+)?(${MONTH_WORD})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s+(\\d{4}))?\\b`,
      "gi",
    ),
    dates,
    (m) =>
      calendarDate(
        Number(m[3] ?? currentYear),
        MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1,
        Number(m[2]),
        !!m[3],
      ),
  );
  collect(
    "date",
    /\b(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/gi,
    dates,
    (m) => {
      const day = Number(m[1]),
        month = Number(m[2]);
      if (day <= 12 && month <= 12 && day !== month)
        return {
          value: null,
          issue: "Use a month name or YYYY-MM-DD so the date is clear.",
        };
      const year = m[3]
        ? Number(m[3]) + (m[3].length === 2 ? 2000 : 0)
        : currentYear;
      return calendarDate(year, month, day, !!m[3]);
    },
  );
  collect(
    "date",
    /\b(?:on\s+)?(?:(day after tomorrow|today|tomorrow)(?:\s+(?:morning|afternoon|evening))?|tonight|this\s+(?:morning|afternoon|evening))\b/gi,
    dates,
    (m) => ({
      value: shiftDate(
        today,
        m[1]?.toLowerCase() === "day after tomorrow"
          ? 2
          : m[1]?.toLowerCase() === "tomorrow"
            ? 1
            : 0,
      ),
    }),
  );
  collect(
    "date",
    new RegExp(
      `\\b(?:on\\s+)?(?:(this|next|every)\\s+)?(${WEEKDAY_WORD})(?:\\s+(?:morning|afternoon|evening))?\\b`,
      "gi",
    ),
    dates,
    (m) => {
      const name = m[2].toLowerCase();
      const weekday = WEEKDAYS.indexOf(
        WEDNESDAY_TYPOS.includes(name) ? "wed" : name.slice(0, 3),
      );
      let days = (weekday - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7;
      if (!days && m[1]?.toLowerCase() !== "this") days = 7;
      if (m[1]?.toLowerCase() === "every") details.repeat = "weekly";
      return { value: shiftDate(today, days) };
    },
  );

  collect("allDay", /\ball[ -]day\b/gi, allDays, () => ({ value: true }));
  for (const [pattern, value] of [
    [/\b(?:every\s+(?:day|morning|afternoon|evening)|daily)\b/gi, "daily"],
    [/\b(?:every week|weekly)\b/gi, "weekly"],
    [
      /\b(?:every (?:fortnight|two weeks|2 weeks|other week)|fortnightly)\b/gi,
      "fortnightly",
    ],
    [/\b(?:every month|monthly)\b/gi, "monthly"],
    [/\b(?:every year|yearly|annually)\b/gi, "yearly"],
    [/\b(?:does not repeat|no repeat|once only)\b/gi, "none"],
  ] as const)
    collect("repeat", pattern, repeats, () => ({ value }));

  collect(
    "duration",
    /\b(?:for\s+|lasting\s+)?(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![a-z])(?:\s*(?:and\s+)?(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z]))?|\b(?:for\s+|lasting\s+)?(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?![a-z])/gi,
    durations,
    (m) => {
      if (/\bin\s*$/i.test(text.slice(0, m.index)))
        return {
          value: null,
          issue: "Use a date and clock time, such as tomorrow at 09:00.",
        };
      if (/-\s*$/.test(text.slice(0, m.index)))
        return {
          value: null,
          issue: "Choose one positive duration, such as for 45 min.",
        };
      const value = m[1] ? Number(m[1]) * 60 + Number(m[2] ?? 0) : Number(m[3]);
      return Number.isInteger(value) && value >= 5 && value <= 1440
        ? { value }
        : {
            value: null,
            issue: "Choose a duration of at least 5 minutes, within one day.",
          };
    },
  );

  // Ranges are collected first so a single time token owns both endpoints.
  const dayPartTokens = [...dates, ...repeats].map(({ token }) => token);
  const dayParts = new Set(
    dayPartTokens.map(({ text }) => dateMeridiem(text)).filter(Boolean),
  );
  const defaultMeridiem =
    dayParts.size === 1 ? dayParts.values().next().value : undefined;
  const rangeEndWord = String.raw`${CLOCK_WORD}|\d{1,2}:\d?|\d{1,2}(?::\d{2})?\s*[ap]|(?=$)`;
  const rangePattern = new RegExp(
    `(?<!:)\\b((?:at|from)\\s+)?(${CLOCK_WORD})\\s*(?:[-–—]|\\b(?:to|until)\\b)\\s*(${rangeEndWord})(?![\\w:])`,
    "gi",
  );
  for (const match of text.matchAll(rangePattern)) {
    const span = token("time", match);
    const afterDayPart =
      defaultMeridiem &&
      dayPartTokens.some(
        ({ end, text: raw }) =>
          dateMeridiem(raw) &&
          end <= span.start &&
          !text.slice(end, span.start).trim(),
      );
    if (
      !free(span) ||
      (!match[1] && !/[:a-z]/i.test(match[2] + match[3]) && !afterDayPart)
    )
      continue;
    const from = clockValue(
      match[2],
      meridiem(match[3]),
      false,
      defaultMeridiem,
    );
    const to = clockValue(match[3], meridiem(match[2]), true, defaultMeridiem);
    let end = to === 0 && from !== null && from > 0 ? 1440 : to;
    // An unmarked short-form end can describe an afternoon finish after a morning start.
    if (
      from !== null &&
      from <= 720 &&
      to !== null &&
      to < from &&
      !defaultMeridiem &&
      /^(?:[1-9]|1[01]):\d{2}$/.test(match[3].trim())
    ) {
      end = to + 720;
    }
    const minutes = from !== null && end !== null ? end - from : null;
    const validRange = minutes !== null && minutes >= 5;
    if (from !== null) {
      const endStart = span.end - match[3].length;
      const startEnd =
        span.start + (match[1]?.length ?? 0) + match[2].trimEnd().length;
      span.range = {
        startEnd,
        endStart,
        start: from,
        end: validRange ? end : null,
      };
    }
    const part: Part<{ start: number; minutes?: number }> = {
      token: span,
      value:
        from !== null
          ? { start: from, ...(validRange ? { minutes } : {}) }
          : null,
      ...(from === null || to === null
        ? { issue: "Use an exact time, such as 09:00 or 2 pm." }
        : minutes === null || minutes < 5
          ? {
              issue:
                "Choose an end time at least 5 minutes after the start, within the same day.",
            }
          : {}),
    };
    times.push(part);
    allParts.push(part);
    if (part.issue) issues.push(part.issue);
  }
  collect(
    "time",
    /(?<!:)\b(?:(?:at|from)\s+)?(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\d{1,2}:\d{2}(?![\w:])|noon\b|midnight\b)/gi,
    times,
    (m) => {
      const raw = m[0].replace(/^(?:at|from)\s+/i, "");
      const start = clockValue(raw, undefined, false, defaultMeridiem);
      return start === null
        ? { value: null, issue: "Use a valid time, such as 09:00 or 2 pm." }
        : { value: { start } };
    },
  );
  const bareClockPrefix = defaultMeridiem
    ? String.raw`(?:\b(?:at|from)\s+|(?<=\b(?:tonight|morning|afternoon|evening)\s+))`
    : String.raw`\b(?:at|from)\s+`;
  collect(
    "time",
    new RegExp(`${bareClockPrefix}(\\d{1,2})(?![\\w:])`, "gi"),
    times,
    (m) => {
      const start = clockValue(m[1], undefined, false, defaultMeridiem);
      return start === null
        ? {
            value: null,
            issue: "Add am or pm, or use a 24-hour time such as 14:00.",
          }
        : { value: { start } };
    },
  );

  const candidate =
    allParts.length > 0 ||
    (create && /\b(event|appointment)\b/i.test(body)) ||
    /\b\d{4}-\d{1,2}-|\b(?:at|from)\s+\d{1,2}:|\b(?:for|lasting)\s+\d+\s*$/i.test(
      text,
    );
  if (!candidate) return empty();
  if (/\b(?:for|lasting)\s+\d+(?:\.\d+)?\s*$/i.test(text))
    issues.push("Finish the duration, such as for 45 min.");
  if (
    /\b(?:for|lasting)\s+-\s*\d|\b(?:for|lasting)\s+\d+\s*[-–—]\s*\d+\s*(?:minutes?|mins?|m|hours?|hrs?|h)\b/i.test(
      text,
    )
  )
    issues.push("Choose one positive duration, such as for 45 min.");
  if (
    /\b(?:every\s+(?:weekdays?|weekends?|business days?|\d+\s+days?)|biweekly)\b/i.test(
      text,
    )
  )
    issues.push("Choose daily, weekly, fortnightly, monthly or yearly repeat.");
  if (
    times.some((part) =>
      /^\s*(?:(?:UTC|GMT)(?:[+-]\d{1,2}(?::?\d{2})?)?|AEST|AEDT|ACST|ACDT|AWST|PST|PDT|EST|EDT|CST|CDT|MST|MDT|BST|CET|CEST)\b/i.test(
        text.slice(part.token.end),
      ),
    )
  )
    issues.push(
      "Enter the time in your calendar's timezone, without a timezone abbreviation.",
    );
  dates.sort((a, b) => a.token.start - b.token.start);
  const uniqueDates = [
    ...new Set(dates.flatMap((part) => (part.value ? [part.value] : []))),
  ];
  const dateTokens = dates.map(({ token }) => token);
  const dateList =
    dateTokens.length > 1 &&
    dateTokens
      .slice(1)
      .every((item, index) =>
        /^\s*(?:,\s*(?:and\s+)?|and\s+|&\s*)$/i.test(
          text.slice(dateTokens[index].end, item.start),
        ),
      );
  if (uniqueDates.length > 1 && (!dateList || dayParts.size > 1))
    issues.push(
      "Join dates that share a time with ‘and’, or separate events with a semicolon.",
    );
  if (times.length > 1 || (repeats.length && dayParts.size > 1))
    issues.push("Choose one start time, or a single start–end range.");
  if (durations.length > 1) issues.push("Choose one duration for this event.");
  const repeatValues = new Set<EventRepeatChoice>([
    ...(details.repeat ? [details.repeat] : []),
    ...repeats.flatMap((part) => (part.value ? [part.value] : [])),
  ]);
  if (repeatValues.size > 1)
    issues.push("Choose one repeat interval for this event.");
  details.repeat = repeatValues.values().next().value ?? "none";
  const scheduledDates =
    details.repeat === "daily" && !dates.length ? [today] : uniqueDates;
  if (scheduledDates.length === 1) details.date = scheduledDates[0];
  if (times.length === 1 && times[0].value)
    details.start = times[0].value.start;
  const rangeMinutes = times.length === 1 ? times[0].value?.minutes : undefined;
  const durationMinutes = durations.length === 1 ? durations[0].value : null;
  if (
    rangeMinutes !== undefined &&
    durationMinutes !== null &&
    rangeMinutes !== durationMinutes
  )
    issues.push(
      "The time range and duration disagree. Keep one or make them match.",
    );
  details.allDay = allDays.length > 0;
  if (details.allDay && (times.length || durations.length))
    issues.push("Choose all day or a start time and duration for this event.");
  details.minutes = details.allDay
    ? 1440
    : (durationMinutes ?? rangeMinutes ?? 30);
  if (details.allDay) details.start = 0;
  if (details.start !== undefined && details.start + details.minutes > 1440)
    issues.push(
      "The event would run past midnight. Choose an earlier time or shorter duration.",
    );
  const tokens = allParts
    .filter((part) => part.value !== null)
    .map((part) => part.token)
    .sort((a, b) => a.start - b.start);
  for (const { token, value } of dates) if (value) token.date = value;
  details.title = eventTitle(
    text,
    dateList
      ? [
          ...tokens.filter(({ kind }) => kind !== "date"),
          { ...dateTokens[0], end: dateTokens[dateTokens.length - 1].end },
        ]
      : tokens,
  );
  if (details.title.length > 180)
    issues.push("Use an event name of no more than 180 characters.");
  const issue =
    issues[0] ??
    (!scheduledDates.length
      ? "Add a date, such as tomorrow or Friday."
      : details.start === undefined
        ? "Add a time, such as 2 pm, or say all day."
        : null);
  const events = issue
    ? []
    : scheduledDates.map((date) => ({
        title: details.title!,
        date,
        start: details.start!,
        minutes: details.minutes!,
        allDay: details.allDay,
        repeat: details.repeat,
      }));
  return {
    tokens,
    candidate: true,
    issue,
    details,
    event: events.length === 1 ? events[0] : null,
    ...(events.length > 1 ? { events } : {}),
  };
}

/** Recognise local event entries without changing the supplied text or calendar. */
export function parseEventInput(text: string, today: string): EventInputParse {
  const whole = parseEventGroup(text, today);
  if (!whole.candidate) return whole;
  const sections = [...text.matchAll(/[^;\r\n]+/g)].filter(([section]) =>
    section.trim(),
  );
  if (
    sections.length <= 1 &&
    (whole.event || whole.events?.length || !/\s+and\s+/i.test(text))
  )
    return whole;
  const entries: { start: number; end: number; parsed: EventInputParse }[] = [];
  function add(start: number, end: number) {
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    const segment = text.slice(start, end);
    const parsed = parseEventGroup(segment, today);
    if (parsed.candidate && parsed.issue) {
      for (const separator of segment.matchAll(/\s+and\s+/gi)) {
        const left = parseEventGroup(segment.slice(0, separator.index), today);
        const rightOffset = separator.index + separator[0].length;
        const right = parseEventGroup(segment.slice(rightOffset), today);
        if (
          (left.event || left.events?.length) &&
          right.tokens.some(
            ({ kind }) =>
              kind === "date" ||
              (kind === "repeat" && right.details.repeat === "daily"),
          )
        ) {
          add(start, start + separator.index);
          add(start + rightOffset, end);
          return;
        }
      }
    }
    entries.push({ start, end, parsed });
  }
  for (const section of sections)
    add(section.index, section.index + section[0].length);
  if (entries.length < 2) return whole;
  const groups = entries.map(({ start, end, parsed }) => ({
    start,
    end,
    details: parsed.details,
    tokens: parsed.tokens.map((token) => ({
      ...token,
      start: token.start + start,
      end: token.end + start,
      ...(token.range
        ? {
            range: {
              ...token.range,
              startEnd: token.range.startEnd + start,
              endStart: token.range.endStart + start,
            },
          }
        : {}),
    })),
  }));
  const invalid = entries.find(
    ({ parsed }) => !parsed.event && !parsed.events?.length,
  );
  return {
    candidate: true,
    details: entries[0].parsed.details,
    tokens: groups.flatMap(({ tokens }) => tokens),
    groups,
    event: null,
    issue: invalid
      ? (invalid.parsed.issue ?? "Add a date and time for each event.")
      : null,
    ...(!invalid
      ? {
          events: entries.flatMap(
            ({ parsed }) =>
              parsed.events ?? (parsed.event ? [parsed.event] : []),
          ),
        }
      : {}),
  };
}
