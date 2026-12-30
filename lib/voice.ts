import { isDueDateTimePast, isPastDue, PAST_DUE_VOICE_MESSAGE } from "./due";
import { END_AFTER_START_VOICE_MESSAGE, eventEndIsAfterStart } from "./eventTimes";
import { duplicateTaskMessage, findDuplicateTask } from "./duplicateTask";
import { formatClockRange, formatHoursMinutes } from "./format";
import {
  dayFreeMinutes,
  speakCasualClock,
  suggestedStudyStartMin,
  tonightWindow,
  weekDays,
} from "./overview";
import { overflowForTask } from "./overflow";
import { detectAllTimeConflicts } from "./planning";
import { remainingMinutes } from "./studySessions";
import { scheduleForHome } from "./schedule";
import {
  addDays,
  addMonths,
  combineDateAndTime,
  formatDayLabel,
  formatTime,
  formatWeekdayLong,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toISODate,
  weekday,
} from "./time";
import type { AppState, EventCategory, FixedEvent, Task, TaskType } from "./types";
import { parseDueDate, toWallDateTime, wallFromDate } from "./wallClock";

export type VoiceEventDraft = Omit<FixedEvent, "id">;
export type VoiceTaskDraft = Omit<
  Task,
  "id" | "createdAt" | "remainingMinutes" | "completed" | "aiPlan" | "planAddedToSchedule" | "planGeneratedAt"
>;

export type VoiceIntent =
  | { kind: "add_event"; event: VoiceEventDraft; reply: string }
  | { kind: "add_task"; task: VoiceTaskDraft; reply: string }
  | {
      kind: "duplicate_task";
      existingId: string;
      task: VoiceTaskDraft;
      reply: string;
    }
  | { kind: "set_due"; taskId: string; dueAt: string; reply: string }
  | { kind: "answer"; reply: string; offerPastDue?: boolean }
  | { kind: "clarify"; reply: string };

export type VoiceContext = {
  name: string;
  now: string;
  tonight: string;
  weekFree: string;
  tasks: { title: string; type: string; due: string; left: string; completed: boolean }[];
  events: { title: string; category: string; when: string }[];
};

const DAY_NAME: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const WORD_HOURS: Record<string, number> = {
  a: 60,
  an: 60,
  one: 60,
  two: 120,
  three: 180,
  four: 240,
  half: 30,
};

export function buildVoiceContext(state: AppState, now = new Date()): VoiceContext {
  const tonight = tonightWindow(state, now);
  const week = weekDays(now).map((day) => {
    const minutes = dayFreeMinutes(state, day, now);
    return `${formatWeekdayLong(weekday(day))} ${formatHoursMinutes(minutes)}`;
  });
  return {
    name: state.preferences.studentName || "there",
    now: now.toISOString(),
    tonight: `${tonight.heading}, ${tonight.hoursLabel}. ${tonight.rangeLabels.join(". ")}`.trim(),
    weekFree: week.join("; "),
    tasks: state.tasks.map((task) => ({
      title: task.title,
      type: task.type,
      due: speakDue(task.dueAt, now),
      left: `${remainingMinutes(task, state.studySessions ?? [])} min left`,
      completed: Boolean(task.completed),
    })),
    events: state.events.map((event) => ({
      title: event.title,
      category: event.category,
      when: event.specificDate
        ? `${event.specificDate} ${event.startTime}–${event.endTime}`
        : `${event.daysOfWeek.map((day) => formatWeekdayLong(day)).join("/")} ${event.startTime}–${event.endTime}`,
    })),
  };
}

export function interpretVoice(
  transcript: string,
  state: AppState,
  now = new Date(),
  options: { awaitingPastDue?: boolean } = {},
): VoiceIntent {
  const text = normalize(transcript);
  if (!text) {
    return { kind: "clarify", reply: unclearReply(transcript) };
  }

  if (options.awaitingPastDue) {
    if (isAffirmative(text)) return answerPastDueItems(state, now);
    if (isNegative(text)) return { kind: "answer", reply: "Okay." };
  }

  const dueChange = parseSetDue(text, state, now);
  if (dueChange) return rejectPastDueIntent(dueChange, now);

  const question = isQuestion(text);
  if (question) return answerQuestion(text, state, now);

  const task = parseAddTask(text, now);
  if (task) {
    const intent = rejectPastDueIntent(task, now);
    if (intent.kind === "add_task") {
      const existing = findDuplicateTask(state.tasks, intent.task);
      if (existing) {
        return {
          kind: "duplicate_task",
          existingId: existing.id,
          task: intent.task,
          reply: duplicateTaskMessage(existing, now),
        };
      }
    }
    return intent;
  }

  const event = parseAddEvent(text, now);
  if (event) return rejectInvertedEventIntent(event);

  return {
    kind: "clarify",
    reply: unclearReply(transcript),
  };
}

export function unclearReply(heard: string): string {
  const trimmed = heard.trim();
  const prefix = trimmed ? `I heard "${trimmed}". ` : "";
  return `${prefix}I didn't catch that. Try "What's due this week?" or "When is my history essay due?"`;
}

export function shouldSkipVoiceModel(intent: VoiceIntent, text: string): boolean {
  if (intent.kind !== "clarify") return false;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return true;
  return /I didn't catch that\. Try "What's due this week\?"/.test(intent.reply);
}

export function rejectInvertedEventIntent(intent: VoiceIntent): VoiceIntent {
  if (intent.kind !== "add_event") return intent;
  if (eventEndIsAfterStart(intent.event.startTime, intent.event.endTime)) return intent;
  return { kind: "clarify", reply: END_AFTER_START_VOICE_MESSAGE };
}

export function rejectPastDueIntent(intent: VoiceIntent, now = new Date()): VoiceIntent {
  if (intent.kind === "add_task" && isDueDateTimePast(intent.task.dueAt, now)) {
    return { kind: "clarify", reply: PAST_DUE_VOICE_MESSAGE };
  }
  if (intent.kind === "set_due" && isDueDateTimePast(intent.dueAt, now)) {
    return { kind: "clarify", reply: PAST_DUE_VOICE_MESSAGE };
  }
  return intent;
}

export function voiceContextPrompt(context: VoiceContext, transcript: string): string {
  return `You are Schedi, a student planner. The student said: "${transcript}"

Now: ${context.now}
Student: ${context.name}
Free today: ${context.tonight}
Free this week: ${context.weekFree}

Tasks:
${context.tasks.map((task) => `- ${task.completed ? "DONE " : ""}${task.title} (${task.type}) due ${task.due}, ${task.left}`).join("\n") || "(none)"}

Events:
${context.events.map((event) => `- ${event.title} [${event.category}] ${event.when}`).join("\n") || "(none)"}

Return ONLY JSON with this shape:
{"kind":"add_event"|"add_task"|"set_due"|"answer"|"clarify","reply":"short spoken sentence","event":null or {"title":"","category":"sports|club|school|job|family|commute|other","startTime":"HH:MM","endTime":"HH:MM","daysOfWeek":[0-6 Sunday=0],"specificDate":"YYYY-MM-DD or omit","travelMinutesBefore":0,"travelMinutesAfter":0},"task":null or {"title":"","className":"","type":"homework|project|quiz|test|reading|other","dueAt":"ISO datetime","estimatedMinutes":45,"difficulty":"medium","priority":"medium","canSplit":true},"setDue":null or {"taskTitle":"existing task name","dueAt":"ISO datetime"}}

Rules:
- Use only facts above for answers. Do not invent times or due dates.
- Replies are short, warm, and spoken aloud. One or two sentences. Example: "You've got your lab report due tonight. Want to start it at 6?"
- Do not list past-due work unless asked. After upcoming work, you may add: "Want to hear what's past due?"
- how many assignments/homework left in a period: count incomplete tasks due in that window.
- what's due / show me what's due today/this week/this month: list incomplete tasks due in that window.
- what homework/assignments do I have on named days (Monday, Tuesday, Wednesday): list incomplete tasks due on those days.
- what's due on a Monday / on Friday / on Wednesday: list incomplete tasks whose due date falls on that weekday.
- set_due to change an existing assignment's due date. Match taskTitle to a task above.
- add_event for calendar activities/practices/games/appointments with a time.
- If endTime is the same as or earlier than startTime, kind=clarify and reply exactly: End time must be after start time. What time does it start and end?
- add_task for homework, quizzes, tests, essays, projects with a due date.
- If information is missing, kind=clarify.
- daysOfWeek Sunday=0. Prefer specificDate for today/tomorrow/this Tuesday.
- Times 24-hour HH:MM.`;
}

export function intentFromModel(raw: string, fallback: VoiceIntent, now = new Date()): VoiceIntent {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return fallback;
  try {
    const parsed = JSON.parse(match[0]) as {
      kind?: VoiceIntent["kind"];
      reply?: string;
      event?: Partial<VoiceEventDraft> | null;
      task?: Partial<VoiceTaskDraft> | null;
      setDue?: { taskTitle?: string; dueAt?: string } | null;
    };
    const reply = (parsed.reply || "").trim();
    if (parsed.kind === "add_event" && parsed.event?.title && parsed.event.startTime && parsed.event.endTime) {
      const category = asCategory(parsed.event.category);
      return rejectInvertedEventIntent({
        kind: "add_event",
        reply: reply || `Added ${parsed.event.title}.`,
        event: {
          title: String(parsed.event.title).trim(),
          category,
          startTime: String(parsed.event.startTime),
          endTime: String(parsed.event.endTime),
          daysOfWeek: Array.isArray(parsed.event.daysOfWeek)
            ? parsed.event.daysOfWeek.filter((day) => day >= 0 && day <= 6)
            : [],
          specificDate: parsed.event.specificDate || undefined,
          location: String(parsed.event.location || "").trim(),
          travelMinutesBefore: Number(parsed.event.travelMinutesBefore) || (category === "sports" ? 15 : 0),
          travelMinutesAfter: 0,
        },
      });
    }
    if (parsed.kind === "add_task" && parsed.task?.title && parsed.task.dueAt) {
      const type = asTaskType(parsed.task.type);
      return rejectPastDueIntent(
        {
          kind: "add_task",
          reply: reply || `Added ${parsed.task.title}.`,
          task: {
            title: String(parsed.task.title).trim(),
            className: String(parsed.task.className || ""),
            type,
            dueAt: toWallDateTime(parsed.task.dueAt),
            estimatedMinutes: Math.max(10, Number(parsed.task.estimatedMinutes) || (type === "test" || type === "quiz" ? 120 : 45)),
            difficulty: parsed.task.difficulty === "easy" || parsed.task.difficulty === "hard" ? parsed.task.difficulty : "medium",
            priority: parsed.task.priority === "low" || parsed.task.priority === "high" ? parsed.task.priority : "medium",
            canSplit: parsed.task.canSplit !== false,
          },
        },
        now,
      );
    }
    if (parsed.kind === "set_due" && parsed.setDue?.taskTitle && parsed.setDue.dueAt) {
      return rejectPastDueIntent(
        {
          kind: "set_due",
          reply: reply || `Updated ${parsed.setDue.taskTitle}.`,
          taskId: parsed.setDue.taskTitle,
          dueAt: toWallDateTime(parsed.setDue.dueAt),
        },
        now,
      );
    }
    if (parsed.kind === "answer" && reply) return { kind: "answer", reply };
    if (reply) return { kind: "clarify", reply };
  } catch {
    return fallback;
  }
  return fallback;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’']s\b/g, "s")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9:.\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isQuestion(text: string): boolean {
  return /^(how|when|what|whats|wheres|do i|does|is there|are there|which|who|can you tell|tell me|show|list|give me)\b/.test(
    text,
  ) ||
    /\b(how much free|how many|when is|due date|whats due|whats next|whats on|due on|free time|assignments left|homework left|show me|upcoming)\b/.test(
      text,
    );
}

function answerQuestion(text: string, state: AppState, now: Date): VoiceIntent {
  if (/\b(whats next|what is next|what next)\b/.test(text) || (/\bupcoming\b/.test(text) && /\b(task|homework|assignment|due)\b/.test(text))) {
    return answerWhatsNext(state, now);
  }

  if (isAssignmentCountQuestion(text)) {
    return answerAssignmentCount(text, state, now);
  }

  if (isDueListQuestion(text)) {
    return answerDueList(text, state, now);
  }

  if (/\bfree time\b/.test(text) || /\bhow much free\b/.test(text) || /\bhow free\b/.test(text)) {
    if (/\bweek\b/.test(text)) {
      const parts = weekDays(now).map((day) => {
        const minutes = dayFreeMinutes(state, day, now);
        return `${formatWeekdayLong(weekday(day))} ${formatHoursMinutes(minutes)}`;
      });
      const total = weekDays(now).reduce((sum, day) => sum + dayFreeMinutes(state, day, now), 0);
      return {
        kind: "answer",
        reply: `This week you have about ${formatHoursMinutes(total)} free after school and activities. ${parts.join(", ")}.`,
      };
    }
    const tonight = tonightWindow(state, now);
    return {
      kind: "answer",
      reply: `${tonight.heading}, ${tonight.hoursLabel}. ${tonight.rangeLabels.join(". ")}.`.trim(),
    };
  }

  if (/\bwhen is\b/.test(text) && /\bdue\b/.test(text)) {
    const query = text.replace(/^.*when is\s+/, "").replace(/\s+due.*$/, "").trim();
    const task = genericTaskQuery(query)
      ? soonestTask(state, now)
      : matchTask(state, query);
    if (!task) {
      return { kind: "clarify", reply: `I couldn't find a task matching "${query}". What's the homework called?` };
    }
    return { kind: "answer", reply: friendlyTaskDue(task, state, now) };
  }

  if (/\b(due|deadline)\b/.test(text)) {
    const query = text
      .replace(/^(when is|when's|whats|what's|when does|tell me)\s+/, "")
      .replace(/\s+(due|deadline).*$/, "")
      .trim();
    const task = matchTask(state, query) ?? matchTask(state, text);
    if (task) return { kind: "answer", reply: friendlyTaskDue(task, state, now) };
  }

  if (/\bconflict/.test(text)) {
    const hits = detectAllTimeConflicts(state, now);
    if (hits.length === 0) return { kind: "answer", reply: "No time overlaps on your calendar right now." };
    const first = hits[0];
    return {
      kind: "answer",
      reply: `You have ${hits.length} overlap${hits.length === 1 ? "" : "s"}. ${first.left.title} overlaps ${first.right.title}.`,
    };
  }

  if (/\b(today|tonight|tomorrow|this week)\b/.test(text) && /\b(on|schedule|calendar|doing|have)\b/.test(text)) {
    const day = /\btomorrow\b/.test(text) ? addDays(startOfDay(now), 1) : startOfDay(now);
    if (/\bweek\b/.test(text)) {
      return answerDueList(text, state, now);
    }
    const schedule = scheduleForHome(state, day);
    const rows = schedule.rows
      .filter((row) => row.kind !== "free")
      .map((row) =>
        row.start != null && row.end != null
          ? `${row.title} ${formatClockRange(row.start, row.end)}`
          : row.title,
      );
    const label = toISODate(day) === toISODate(now) ? "Today" : "Tomorrow";
    return {
      kind: "answer",
      reply: rows.length ? `${label}: ${rows.join("; ")}.` : `${label} looks open besides free time.`,
    };
  }

  const task = matchTask(state, text.replace(/^(when is|what's|whats|tell me about)\s+/, ""));
  if (task) return { kind: "answer", reply: friendlyTaskDue(task, state, now) };

  const event = matchEvent(state, text);
  if (event) {
    const when = event.specificDate
      ? `${event.specificDate} ${event.startTime}–${event.endTime}`
      : `${event.daysOfWeek.map((day) => formatWeekdayLong(day)).join(" and ")} ${event.startTime}–${event.endTime}`;
    return { kind: "answer", reply: `${event.title} is ${when}.` };
  }

  return {
    kind: "clarify",
    reply: unclearReply(text),
  };
}

function isDueListQuestion(text: string): boolean {
  if (/\bwhen is\b/.test(text)) return false;
  if (/\b(whats|what is|what)\s+due\b/.test(text)) return true;
  if (/\b(show|list|give me)\b/.test(text) && /\bdue\b/.test(text)) return true;
  if (/\bdue on\b/.test(text) && weekdaysInText(text).length > 0) return true;
  if (/\bdue (today|tomorrow|this week|next week|this month)\b/.test(text)) return true;
  if (/\b(which|what) (assignments|homework|tasks) are due\b/.test(text)) return true;
  if (/\bwhat\b/.test(text) && /\b(homework|assignments?|tasks?)\b/.test(text)) return true;
  if (/\bdo i have\b/.test(text) && /\b(homework|assignments?)\b/.test(text)) return true;
  return /\b(homework|assignments?)\s+(do i have|have i)\b/.test(text);
}

function speakDue(iso: string, now: Date): string {
  const date = parseDueDate(iso);
  return `${formatDayLabel(date, now)} ${formatTime(date)}`;
}

function matchingDueTasks(text: string, state: AppState, now: Date): { tasks: Task[]; period: CountPeriod | null } {
  const period = parseCountPeriod(text, now);
  const kind = assignmentKind(text);
  const tasks = state.tasks
    .filter((task) => {
      if (task.completed || !task.dueAt) return false;
      if (kind.type && task.type !== kind.type) return false;
      if (!period) return true;
      return period.includes(new Date(task.dueAt));
    })
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  return { tasks, period };
}

function splitUpcomingAndPastDue(tasks: Task[], now: Date): { upcoming: Task[]; pastDue: Task[] } {
  const upcoming: Task[] = [];
  const pastDue: Task[] = [];
  for (const task of tasks) {
    if (isPastDue(task.dueAt, now)) pastDue.push(task);
    else upcoming.push(task);
  }
  return { upcoming, pastDue };
}

function listTaskDue(tasks: Task[], now: Date): string {
  return tasks.map((task) => `${task.title}, due ${speakDue(task.dueAt, now)}`).join("; ");
}

function friendlyTaskName(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return "that";
  if (/^(my|your)\b/i.test(trimmed)) return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
  return `your ${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}`;
}

function speakDueFriendly(iso: string, now: Date): string {
  const date = new Date(iso);
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff <= 0) return date.getHours() >= 17 ? "tonight" : "today";
  if (diff === 1) return "tomorrow";
  return formatWeekdayLong(weekday(date));
}

function startOffer(state: AppState, now: Date): string {
  const startMin = suggestedStudyStartMin(state, now);
  if (startMin == null) return "";
  return ` Want to start it at ${speakCasualClock(startMin)}?`;
}

function friendlyTaskDue(task: Task, state: AppState, now: Date): string {
  const overflow = overflowForTask(task, state, now);
  const fit = overflow ? ` ${overflow.message}.` : "";
  return `You've got ${friendlyTaskName(task.title)} due ${speakDueFriendly(task.dueAt, now)}.${fit}${startOffer(state, now)}`;
}

function friendlyUpcomingLine(tasks: Task[], now: Date, state: AppState): string {
  const first = tasks[0];
  const offer = startOffer(state, now);
  if (tasks.length === 1) return friendlyTaskDue(first, state, now);
  const second = tasks[1];
  const head = `You've got ${friendlyTaskName(first.title)} due ${speakDueFriendly(first.dueAt, now)}, and ${friendlyTaskName(second.title)} ${speakDueFriendly(second.dueAt, now)}.`;
  if (tasks.length === 2) return `${head}${offer}`;
  return `${head.replace(/\.$/, "")}, plus ${tasks.length - 2} more.${offer}`;
}

const PAST_DUE_OFFER = "Want to hear what's past due?";

function withPastDueOffer(upcomingLine: string, pastDue: Task[]): VoiceIntent {
  if (pastDue.length === 0) return { kind: "answer", reply: upcomingLine };
  return {
    kind: "answer",
    reply: `${upcomingLine} ${PAST_DUE_OFFER}`,
    offerPastDue: true,
  };
}

function isAffirmative(text: string): boolean {
  return /^(yes|yeah|yep|yup|sure|ok|okay|please|go ahead|do it)\b/.test(text);
}

function isNegative(text: string): boolean {
  return /^(no|nope|nah|not now)\b/.test(text);
}

function answerPastDueItems(state: AppState, now: Date): VoiceIntent {
  const pastDue = allPastDueTasks(state, now);
  if (pastDue.length === 0) {
    return { kind: "answer", reply: "You're all caught up — nothing's past due." };
  }
  return { kind: "answer", reply: `Past due: ${listTaskDue(pastDue, now)}.` };
}

function answerWhatsNext(state: AppState, now: Date): VoiceIntent {
  const next = soonestTask(state, now);
  const pastDue = allPastDueTasks(state, now);
  if (!next && pastDue.length === 0) {
    return { kind: "answer", reply: "You're all caught up." };
  }
  const upcomingLine = next ? friendlyTaskDue(next, state, now) : "Nothing's up next.";
  return withPastDueOffer(upcomingLine, pastDue);
}

function allPastDueTasks(state: AppState, now: Date): Task[] {
  return state.tasks
    .filter((task) => !task.completed && isPastDue(task.dueAt, now))
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
}

function answerDueList(text: string, state: AppState, now: Date): VoiceIntent {
  const { tasks, period } = matchingDueTasks(text, state, now);
  const window = period ? ` ${period.label}` : "";
  const { upcoming } = splitUpcomingAndPastDue(tasks, now);
  const pastDue = allPastDueTasks(state, now);
  if (upcoming.length === 0 && pastDue.length === 0) {
    return { kind: "answer", reply: `Nothing's due${window || " right now"}.` };
  }
  const upcomingLine = upcoming.length
    ? friendlyUpcomingLine(upcoming, now, state)
    : `Nothing's due${window}.`;
  return withPastDueOffer(upcomingLine, pastDue);
}

function parseSetDue(text: string, state: AppState, now: Date): VoiceIntent | null {
  const looksSet =
    /\b(change|set|update|move|make|push|reschedule)\b/.test(text) &&
    /\b(due|deadline)\b/.test(text);
  if (!looksSet) return null;
  const due = parseDue(text, now);
  if (!due) {
    return { kind: "clarify", reply: "What day should it be due? You can say tomorrow, Friday, or a date." };
  }
  const query = text
    .replace(/^(please )?(change|set|update|move|make|push|reschedule)\s+(the\s+)?/, "")
    .replace(/\b(due date|deadline|due)\b.*/, "")
    .replace(/\b(for|of|to)\s*$/, "")
    .trim();
  const task = genericTaskQuery(query) ? soonestTask(state, now) : matchTask(state, query);
  if (!task) {
    return {
      kind: "clarify",
      reply: query
        ? `I couldn't find "${query}". Which assignment should I change?`
        : "Which assignment should I change the due date for?",
    };
  }
  const dueAt = wallFromDate(combineDateAndTime(due.day, due.time));
  return {
    kind: "set_due",
    taskId: task.id,
    dueAt,
    reply: `Updated ${task.title}. It's now due ${speakDue(dueAt, now)}.`,
  };
}

export function taskByIdOrName(state: AppState, value: string): Task | undefined {
  return state.tasks.find((task) => task.id === value) ?? matchTask(state, value);
}

function parseAddTask(text: string, now: Date): VoiceIntent | null {
  const looksTask =
    /\b(homework|essay|quiz|test|exam|project|reading|assignment|lab report|worksheet)\b/.test(text) ||
    (/\b(add|create|new)\b/.test(text) && /\bdue\b/.test(text));
  if (!looksTask) return null;

  const type: TaskType = /\bquiz\b/.test(text)
    ? "quiz"
    : /\b(test|exam)\b/.test(text)
      ? "test"
      : /\bproject\b/.test(text)
        ? "project"
        : /\breading\b/.test(text)
          ? "reading"
          : "homework";
  const due = parseDue(text, now);
  if (!due) {
    return { kind: "clarify", reply: "When is that due? You can say tomorrow, Friday, or a date." };
  }
  const minutes = parseMinutes(text) ?? (type === "test" || type === "quiz" ? 120 : 45);
  const title = cleanTitle(
    text
      .replace(/^(add|create|new|schedule|put)\s+(a|an|my)?\s*/, "")
      .replace(/\b(due|by)\b.*/, "")
      .replace(/\b(for|taking|about)\s+\d.*/, "")
      .replace(/\b(one|two|three|an|a)\s+(hour|hours|hr|hrs|minute|minutes|min).*/, ""),
  );
  if (!title) {
    return { kind: "clarify", reply: "What should I call this homework?" };
  }
  const dueAt = wallFromDate(combineDateAndTime(due.day, due.time));
  return {
    kind: "add_task",
    reply: `Got it — ${title}, due ${speakDueFriendly(dueAt, now)}.`,
    task: {
      title,
      className: "",
      type,
      dueAt,
      estimatedMinutes: minutes,
      difficulty: "medium",
      priority: type === "test" || type === "quiz" ? "high" : "medium",
      canSplit: true,
    },
  };
}

function parseAddEvent(text: string, now: Date): VoiceIntent | null {
  const looksEvent =
    /\b(add|schedule|put|create|i have|there's|there is)\b/.test(text) &&
    (/\b(practice|game|match|club|meeting|appointment|shift|rehearsal|lesson|event|activity)\b/.test(text) ||
      /\b(soccer|basketball|football|tennis|swim|track|robotics|band|dentist|doctor|work)\b/.test(text) ||
      hasClock(text));
  if (!looksEvent && !/^(add|schedule)\b/.test(text)) return null;
  if (/\b(homework|essay|assignment|quiz|test)\b/.test(text) && /\bdue\b/.test(text)) return null;

  const times = parseTimeRange(text);
  const days = parseDays(text, now);
  if (!times) {
    if (/^(add|schedule)\b/.test(text)) {
      return { kind: "clarify", reply: "What time does that start and end?" };
    }
    return null;
  }
  if (!days.daysOfWeek.length && !days.specificDate) {
    return { kind: "clarify", reply: "Which day should I put that on?" };
  }

  const title = cleanTitle(
    text
      .replace(/^(add|schedule|put|create|i have|there's|there is)\s+(a|an|my)?\s*/, "")
      .replace(/\b(every|on|this|next|at|from|to|until|till|-)\b/g, " ")
      .replace(/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)s?\b/g, " ")
      .replace(/\b(\d{1,2})(:\d{2})?\s*(a\.?m\.?|p\.?m\.?)?\b/g, " ")
      .replace(/\b(am|pm|a m|p m)\b/g, " "),
  );
  if (!title) {
    return { kind: "clarify", reply: "What should I call this event?" };
  }

  const category = inferCategory(title + " " + text);
  const travel = category === "sports" ? 15 : 0;
  const when = days.specificDate
    ? days.specificDate
    : days.daysOfWeek.map((day) => formatWeekdayLong(day)).join(" and ");
  return {
    kind: "add_event",
    reply: `Got it — ${title} ${when} from ${times.start} to ${times.end}.`,
    event: {
      title,
      category,
      startTime: times.start,
      endTime: times.end,
      daysOfWeek: days.specificDate ? [] : days.daysOfWeek,
      specificDate: days.specificDate,
      location: "",
      travelMinutesBefore: travel,
      travelMinutesAfter: 0,
    },
  };
}

function parseDue(text: string, now: Date): { day: Date; time: string } | null {
  const timeMatch = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  const time = timeMatch ? toClock(Number(timeMatch[1]), Number(timeMatch[2] || 0), timeMatch[3]) : "23:59";
  if (/\btoday\b/.test(text)) return { day: startOfDay(now), time };
  if (/\byesterday\b/.test(text)) return { day: addDays(startOfDay(now), -1), time };
  if (/\btomorrow\b/.test(text)) return { day: addDays(startOfDay(now), 1), time };
  if (/\bnext week\b/.test(text)) return { day: addDays(startOfWeek(now), 7), time };
  for (const [name, index] of Object.entries(DAY_NAME)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) {
      return { day: nextWeekday(now, index), time };
    }
  }
  const numbered = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (numbered) {
    const year = numbered[3]
      ? Number(numbered[3].length === 2 ? `20${numbered[3]}` : numbered[3])
      : now.getFullYear();
    return { day: startOfDay(new Date(year, Number(numbered[1]) - 1, Number(numbered[2]))), time };
  }
  return null;
}

function parseDays(text: string, now: Date): { daysOfWeek: number[]; specificDate?: string } {
  const repeating =
    /\bevery\b/.test(text) ||
    /\bweekdays\b/.test(text) ||
    /\b(mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)\b/.test(text);
  if (/\btoday\b/.test(text)) return { daysOfWeek: [], specificDate: toISODate(now) };
  if (/\btomorrow\b/.test(text)) return { daysOfWeek: [], specificDate: toISODate(addDays(now, 1)) };
  const found: number[] = [];
  for (const [name, index] of Object.entries(DAY_NAME)) {
    if (new RegExp(`\\b${name}s?\\b`).test(text) && !found.includes(index)) found.push(index);
  }
  if (found.length === 0) return { daysOfWeek: [] };
  if (repeating || found.length > 1) return { daysOfWeek: found.sort((a, b) => a - b) };
  return { daysOfWeek: [], specificDate: toISODate(nextWeekday(now, found[0])) };
}

function hasClock(text: string): boolean {
  return /\b\d{1,2}(:\d{2})?\s*(a\.?m\.?|p\.?m\.?)?\b/.test(text) && /\b(at|from|to|until|till|-)\b/.test(text);
}

function parseTimeRange(text: string): { start: string; end: string } | null {
  const range = text.match(
    /(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/,
  );
  if (range) {
    const endMer = range[6] || range[3];
    const startMer = range[3] || range[6];
    return {
      start: toClock(Number(range[1]), Number(range[2] || 0), startMer),
      end: toClock(Number(range[4]), Number(range[5] || 0), endMer),
    };
  }
  const single = text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  if (single) {
    const start = toClock(Number(single[1]), Number(single[2] || 0), single[3]);
    const [h, m] = start.split(":").map(Number);
    const endMin = h * 60 + m + 60;
    return {
      start,
      end: `${String(Math.floor(endMin / 60) % 24).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`,
    };
  }
  return null;
}

function toClock(hour: number, minute: number, meridian?: string): string {
  let h = hour;
  const mer = (meridian || "").replace(/\./g, "");
  if (mer.startsWith("p") && h < 12) h += 12;
  if (mer.startsWith("a") && h === 12) h = 0;
  if (!mer && h >= 1 && h <= 7) h += 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseMinutes(text: string): number | null {
  const hours = text.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h)\b/);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const mins = text.match(/\b(\d+)\s*(minutes?|mins?|min)\b/);
  if (mins) return Number(mins[1]);
  const word = text.match(/\b(a|an|one|two|three|four|half)\s+(an\s+)?(hour|hours|hr)\b/);
  if (word) return WORD_HOURS[word[1]] ?? null;
  return null;
}

function nextWeekday(now: Date, index: number): Date {
  const start = startOfDay(now);
  const diff = (index - weekday(start) + 7) % 7;
  return addDays(start, diff);
}

function cleanTitle(value: string): string {
  const title = value
    .replace(/\b(practice|game|homework|assignment|event|activity)\b/g, (match) => match)
    .replace(/\s+/g, " ")
    .trim();
  if (!title) return "";
  return title.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function inferCategory(text: string): EventCategory {
  if (/\b(soccer|basketball|football|tennis|swim|track|practice|game|match|sport)\b/.test(text)) return "sports";
  if (/\b(club|robotics|band|choir|drama|newspaper)\b/.test(text)) return "club";
  if (/\b(job|shift|work)\b/.test(text)) return "job";
  if (/\b(family|dinner|dentist|doctor|appointment)\b/.test(text)) return "family";
  if (/\b(drive|commute|bus)\b/.test(text)) return "commute";
  if (/\bschool\b/.test(text)) return "school";
  return "other";
}

function asCategory(value: unknown): EventCategory {
  const allowed: EventCategory[] = ["school", "sports", "club", "job", "family", "commute", "other"];
  return allowed.includes(value as EventCategory) ? (value as EventCategory) : "other";
}

function asTaskType(value: unknown): TaskType {
  const allowed: TaskType[] = ["homework", "project", "quiz", "test", "reading", "other"];
  return allowed.includes(value as TaskType) ? (value as TaskType) : "homework";
}

function isAssignmentCountQuestion(text: string): boolean {
  if (/\b(how many|how much)\b/.test(text) && /\b(assignment|homework|task|quiz|test|exam|project|work)\b/.test(text)) {
    return true;
  }
  return /\b(assignments?|homework|tasks?|quizzes|tests)\s+(do i have\s+)?left\b/.test(text);
}

function countNoun(noun: string, count: number): string {
  if (count === 1) return noun;
  if (noun === "quiz") return "quizzes";
  if (noun === "homework assignment") return "homework assignments";
  return `${noun}s`;
}

function assignmentKind(text: string): { type?: TaskType; noun: string } {
  if (/\b(quizzes|quiz)\b/.test(text)) return { type: "quiz", noun: "quiz" };
  if (/\b(tests|test|exams|exam)\b/.test(text)) return { type: "test", noun: "test" };
  if (/\bprojects?\b/.test(text)) return { type: "project", noun: "project" };
  if (/\breading\b/.test(text)) return { type: "reading", noun: "reading" };
  if (/\bhomework\b/.test(text)) return { noun: "homework assignment" };
  return { noun: "assignment" };
}

type CountPeriod = {
  label: string;
  includes: (due: Date) => boolean;
};

function spanPeriod(start: Date, end: Date, label: string): CountPeriod {
  const from = startOfDay(start);
  const to = startOfDay(end);
  return {
    label,
    includes: (due) => {
      const day = startOfDay(due);
      return day.getTime() >= from.getTime() && day.getTime() < to.getTime();
    },
  };
}

function listDayNames(indexes: number[]): string {
  const names = [...indexes].sort((a, b) => a - b).map((index) => formatWeekdayLong(index));
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function weekdaysInText(text: string): number[] {
  const found: number[] = [];
  for (const [name, index] of Object.entries(DAY_NAME)) {
    if (new RegExp(`\\b${name}s?\\b`).test(text) && !found.includes(index)) found.push(index);
  }
  return found;
}

function weekdayPeriod(indexes: number[]): CountPeriod {
  return {
    label: listDayNames(indexes),
    includes: (due) => indexes.includes(weekday(startOfDay(due))),
  };
}

function asksAnyMatchingWeekday(text: string, indexes: number[]): boolean {
  if (/\bon an?\b/.test(text)) return true;
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  return indexes.some((index) => new RegExp(`\\b${names[index]}s\\b`).test(text));
}

function parseCountPeriod(text: string, now: Date): CountPeriod | null {
  const today = startOfDay(now);
  if (/\b(today|tonight)\b/.test(text)) {
    return spanPeriod(today, addDays(today, 1), "today");
  }
  if (/\btomorrow\b/.test(text)) {
    return spanPeriod(addDays(today, 1), addDays(today, 2), "tomorrow");
  }
  if (/\bnext week\b/.test(text)) {
    const start = addDays(startOfWeek(now), 7);
    return spanPeriod(start, addDays(start, 7), "next week");
  }
  if (/\b(this week|the week)\b/.test(text) || (/\bweek\b/.test(text) && !/\bmonth\b/.test(text))) {
    const start = startOfWeek(now);
    return spanPeriod(start, addDays(start, 7), "this week");
  }
  if (/\bnext month\b/.test(text)) {
    const start = startOfMonth(addMonths(now, 1));
    return spanPeriod(start, addMonths(start, 1), "next month");
  }
  if (/\b(this month|the month|month)\b/.test(text)) {
    const start = startOfMonth(now);
    return spanPeriod(start, addMonths(start, 1), "this month");
  }
  const found = weekdaysInText(text);
  if (found.length === 1) {
    const day = nextWeekday(now, found[0]);
    const label = formatWeekdayLong(found[0]);
    if (/\bby\b/.test(text)) return spanPeriod(today, addDays(day, 1), `by ${label}`);
    if (asksAnyMatchingWeekday(text, found)) return weekdayPeriod(found);
    return spanPeriod(day, addDays(day, 1), label);
  }
  if (found.length > 1) return weekdayPeriod(found);
  return null;
}

function answerAssignmentCount(text: string, state: AppState, now: Date): VoiceIntent {
  const kind = assignmentKind(text);
  const { tasks, period } = matchingDueTasks(text, state, now);
  const { upcoming, pastDue } = splitUpcomingAndPastDue(tasks, now);
  const noun = countNoun(kind.noun, upcoming.length);
  const window = period ? ` ${period.label}` : "";
  if (upcoming.length === 0 && pastDue.length === 0) {
    return { kind: "answer", reply: `You have no ${noun} left${window}.` };
  }
  const names = upcoming.map((task) => `${task.title} ${speakDueFriendly(task.dueAt, now)}`);
  const upcomingLine = upcoming.length
    ? `You've got ${upcoming.length} ${noun} left${window}: ${names.join("; ")}.`
    : `You have no ${noun} left${window}.`;
  return withPastDueOffer(upcomingLine, pastDue);
}

function genericTaskQuery(query: string): boolean {
  return /^(this |my )?(assignment|homework|task)$/.test(query);
}

function soonestTask(state: AppState, now = new Date()): Task | undefined {
  return [...state.tasks]
    .filter((task) => !task.completed && !isPastDue(task.dueAt, now))
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
}

function matchTask(state: AppState, query: string): Task | undefined {
  const q = normalize(query);
  if (q.length < 3) return undefined;
  const open = state.tasks.filter((task) => !task.completed);
  return (
    open.find((task) => normalize(task.title) === q) ??
    open.find((task) => normalize(task.title).includes(q) || q.includes(normalize(task.title))) ??
    open.find((task) =>
      normalize(task.title)
        .split(" ")
        .some((word) => word.length > 3 && q.includes(word)),
    )
  );
}

function matchEvent(state: AppState, query: string): FixedEvent | undefined {
  const q = normalize(query);
  return state.events.find(
    (event) => normalize(event.title).includes(q) || q.includes(normalize(event.title)),
  );
}

