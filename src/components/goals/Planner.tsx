import { Field, InputField } from "../ui/Fields";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { useEffect, useState } from "react";
import type { SetStateAction } from "react";
import type {
  CalendarState,
  GoalTaskTime,
  Plan,
  PlannerDraft,
  PlanTask,
  ScheduleOptions,
} from "../../types";
import { errorMessage } from "../../errors";
import { Check, Plus, Sparkle, Trash } from "@phosphor-icons/react";
import { Dialog, IconButton } from "../ui/Primitives";
import { api } from "../../api";
import {
  availableHours,
  clockTime,
  dateLabel,
  suggestGoalTaskTime,
  timeLabel,
} from "../../calendar";
import { minuteFor } from "../../timeRange";
import { moveStep, ReorderableSteps } from "./ReorderableSteps";
import { GoalRepeatField } from "./GoalRepeatField";
import {
  ChatgptSignIn,
  useChatgptConnection,
} from "../settings/ChatgptAccount";

interface PlannerProps {
  state: CalendarState;
  startWithComposer: boolean;
  today: string;
  minute: number;
  onClose: () => void;
  onDraft: (draft: PlannerDraft) => void;
  onApprove: (plan: Plan, options: ScheduleOptions) => void;
}

function planWithOrderedPrerequisites(plan: Plan) {
  return {
    ...plan,
    tasks: plan.tasks.map((task, index) => ({
      ...task,
      dependsOn:
        plan.kind === "recurring"
          ? []
          : task.dependsOn.filter((dependency) => dependency < index),
    })),
  };
}

export function Planner({
  state,
  startWithComposer,
  today,
  minute,
  onClose,
  onDraft,
  onApprove,
}: PlannerProps) {
  const t = useInterfaceText();

  const [intention, setIntention] = useState(state.draft?.intention || ""),
    [plan, updatePlan] = useState<Plan | null>(state.draft?.plan || null),
    [answer, setAnswer] = useState(""),
    [model, setModel] = useState(""),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [placement, setPlacement] = useState("active");
  const [source, setSource] = useState(state.draft?.source);
  const [customTime, setCustomTime] = useState<{
    date: string;
    time: string;
  } | null>(null);
  const [editingIntention, setEditingIntention] = useState(startWithComposer);
  const [removedPlan, setRemovedPlan] = useState<Plan | null>(null);
  const showingPlan = !!plan && !plan.clarification && !editingIntention;
  const manual = source === "manual";
  const individual = source === "ai" && plan?.kind === "project";
  const first = plan?.tasks[0];
  const suggested =
    showingPlan && individual && first && placement === "active"
      ? suggestGoalTaskTime(state, first.minutes, today, minute)
      : undefined;
  function setPlan(value: SetStateAction<Plan | null>) {
    setRemovedPlan(null);
    updatePlan(value);
  }
  const auth = useChatgptConnection(true);
  const connection = auth.connection;
  const selectedModel =
    connection?.models.find((item) => item.id === model)?.id ||
    connection?.models[0]?.id ||
    "";
  useEffect(() => {
    onDraft({
      intention,
      plan: plan && planWithOrderedPrerequisites(plan),
      ...(source ? { source } : {}),
    });
  }, [intention, plan, source]);
  async function generate() {
    setBusy("plan");
    setError("");
    try {
      const text = plan?.clarification
        ? `${intention}\n\nQuestion: ${plan.clarification}\nAnswer: ${answer}`
        : intention;
      const result = await api("plan", {
        intention: text,
        model: selectedModel || undefined,
      });
      if (plan?.clarification) setIntention(text);
      setPlan(result.plan);
      setSource("ai");
      setCustomTime(null);
      setEditingIntention(false);
      setAnswer("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }
  function planManually() {
    const needsNewPlan = !plan || !!plan.clarification;
    if (!source || needsNewPlan) setSource("manual");
    if (needsNewPlan) {
      setCustomTime(null);
      setPlan({
        goalName: "",
        kind: "project",
        perWeek: null,
        clarification: null,
        tasks: Array.from({ length: 3 }, () => ({
          title: "",
          minutes: 15,
          dependsOn: [],
        })),
      });
    }
    setAnswer("");
    setError("");
    setEditingIntention(false);
  }
  function editTask(index: number, patch: Partial<PlanTask>) {
    setPlan(
      (previous) =>
        previous && {
          ...previous,
          tasks: previous.tasks.map((task, i) =>
            i === index ? { ...task, ...patch } : task,
          ),
        },
    );
  }
  function removeTask(index: number) {
    setRemovedPlan(plan);
    updatePlan(
      (previous) =>
        previous && {
          ...previous,
          tasks: previous.tasks
            .filter((_, i) => i !== index)
            .map((task) => ({
              ...task,
              dependsOn: task.dependsOn
                .filter((d) => d !== index)
                .map((d) => (d > index ? d - 1 : d)),
            })),
        },
    );
  }
  function reorderTasks(from: number, to: number) {
    if (!plan) return;
    const order = moveStep(
      plan.tasks.map((_, index) => index),
      from,
      to,
    );
    const positions = new Map(
      order.map((index, position) => [index, position]),
    );
    setPlan({
      ...plan,
      tasks: order.map((index) => ({
        ...plan.tasks[index],
        dependsOn: plan.tasks[index].dependsOn.map((dependency) =>
          positions.get(dependency)!,
        ),
      })),
    });
    if (order[0] !== 0) setCustomTime(null);
    setError("");
  }
  function approve(projectStart?: GoalTaskTime | null) {
    try {
      if (!plan) throw new Error("Create or write a plan first.");
      onApprove(planWithOrderedPrerequisites(plan), {
        later: placement === "later",
        ...(individual ? { projectStart: projectStart ?? null } : {}),
      });
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }
  return (
    <Dialog
      title={showingPlan ? t("Make this plan yours") : t("Plan a goal")}
      onClose={onClose}
      wide
    >
      <div className="dialog-body planner-body">
        {!showingPlan && (
          <>
            <Field label={t("What would you like to work toward?")}>
              <textarea
                value={intention}
                maxLength={3600}
                rows={3}
                onChange={(event) => setIntention(event.target.value)}
                disabled={!!busy}
              />
            </Field>
            {connection && !connection.connected && (
              <div className="connection-box">
                <div className="connection-title">
                  <Sparkle size={20} aria-hidden="true" />
                  <strong>{t("Use your ChatGPT plan")}</strong>
                </div>
                <ChatgptSignIn
                  auth={auth}
                  disabled={!!busy}
                  showSignInHelp={false}
                />
              </div>
            )}
            {connection?.connected && (
              <label className="field small planner-model">
                {t("Model")}
                <select
                  value={selectedModel}
                  onChange={(event) => setModel(event.target.value)}
                  disabled={!!busy || !connection.models.length}
                >
                  {connection.models.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(auth.error || connection?.notice) && (
              <p className="inline-error" role="alert">
                {t(auth.error || connection?.notice || "")}
              </p>
            )}
            {plan?.clarification && (
              <div className="clarification">
                <InputField
                  label={plan.clarification}
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  maxLength={300}
                />
              </div>
            )}
            <div className="planner-start-actions">
              <button
                className="primary"
                onClick={generate}
                disabled={
                  !!busy ||
                  !intention.trim() ||
                  !connection?.connected ||
                  !selectedModel ||
                  (!!plan?.clarification && !answer.trim())
                }
              >
                {busy === "plan"
                  ? t("Creating your plan…")
                  : t("Generate the plan")}
                <Sparkle size={17} aria-hidden="true" />
              </button>
              <button
                className="text-button"
                disabled={!!busy}
                onClick={planManually}
              >
                {t("Plan my self")}
              </button>
            </div>
          </>
        )}
        {showingPlan && plan && (
          <div
            className={
              manual ? "plan-editor manual-plan-editor" : "plan-editor"
            }
          >
            <InputField
              label={t("Goal name")}
              value={plan.goalName}
              maxLength={120}
              onChange={(event) =>
                setPlan({ ...plan, goalName: event.target.value })
              }
            />
            <div className="plan-steps">
              <ReorderableSteps
                steps={plan.tasks}
                stepKey={(_, index) => index}
                listClassName="editable-tasks"
                rowClassName="editable-task"
                onMove={reorderTasks}
              >
                {(task, index) => (
                  <>
                    <div className="task-fields">
                      <InputField
                        label={
                          <>
                            {t("Step")} {index + 1}
                          </>
                        }
                        hideLabel
                        aria-label={t("Step {v0} title", { v0: index + 1 })}
                        value={task.title}
                        maxLength={180}
                        placeholder={t("Step title")}
                        onChange={(event) =>
                          editTask(index, { title: event.target.value })
                        }
                      />
                    </div>
                    <label className="field duration-field">
                      <span className="sr-only">
                        {t("Step")} {index + 1} {t("minutes")}
                      </span>
                      <input
                        aria-label={t("Step {v0} minutes", { v0: index + 1 })}
                        type="number"
                        min="5"
                        max="60"
                        value={task.minutes}
                        onChange={(event) =>
                          editTask(index, {
                            minutes: Number(event.target.value),
                          })
                        }
                      />
                      <span>{t("min")}</span>
                    </label>
                    <IconButton
                      className={`${manual ? "icon-button" : "text-button"} danger-action remove-step`}
                      showTooltip={manual}
                      data-action="destructive"
                      onClick={() => removeTask(index)}
                      aria-label={t("Delete step {v0}", { v0: index + 1 })}
                    >
                      <Trash size={18} aria-hidden="true" />
                      {!manual && t("Delete step")}
                    </IconButton>
                  </>
                )}
              </ReorderableSteps>
              {removedPlan && (
                <div className="draft-removal-notice" role="status">
                  <span>{t("Step deleted.")}</span>
                  <button
                    className="text-button"
                    onClick={() => setPlan(removedPlan)}
                  >
                    {t("Undo deletion")}
                  </button>
                </div>
              )}
              <button
                className="text-button add-step"
                disabled={plan.tasks.length >= 30}
                onClick={() =>
                  setPlan({
                    ...plan,
                    tasks: [
                      ...plan.tasks,
                      { title: "", minutes: 15, dependsOn: [] },
                    ],
                  })
                }
              >
                <Plus size={16} />
                {manual ? t("Add a step") : t("Create step")}
              </button>
            </div>
            <GoalRepeatField
              perWeek={plan.perWeek}
              onChange={(perWeek) => {
                setPlan({
                  ...plan,
                  kind: perWeek === null ? "project" : "recurring",
                  perWeek,
                });
                setCustomTime(null);
                setError("");
              }}
            />
            <div className={manual ? undefined : "capacity-box"}>
              <label className="field small">
                {t("Where should this plan go?")}
                <select
                  value={placement}
                  onChange={(event) => {
                    setPlacement(event.target.value);
                    setCustomTime(null);
                    setError("");
                  }}
                >
                  <option value="active">{t("Add to active goals")}</option>
                  <option value="later">{t("Save in Later")}</option>
                </select>
              </label>
            </div>
            {individual && placement === "active" && first && (
              <div className="capacity-box first-goal-step">
                <strong>{t("First step")}</strong>
                <p>
                  {first.title} · {first.minutes} {t("min")}
                </p>
                {customTime ? (
                  <div className="two-fields">
                    <InputField
                      label={t("Date")}
                      type="date"
                      min={today}
                      autoFocus
                      value={customTime.date}
                      onChange={(event) =>
                        setCustomTime({
                          ...customTime,
                          date: event.target.value,
                        })
                      }
                    />
                    <InputField
                      label={t("Start time")}
                      type="time"
                      value={customTime.time}
                      onChange={(event) =>
                        setCustomTime({
                          ...customTime,
                          time: event.target.value,
                        })
                      }
                    />
                  </div>
                ) : (
                  <>
                    <p className="muted">
                      {suggested
                        ? t("Suggested time · {date} at {time}", {
                            date: dateLabel(suggested.date, {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                            }),
                            time: timeLabel(suggested.start),
                          })
                        : t("No time available in the next 7 days.")}
                    </p>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setError("");
                        setCustomTime({
                          date: suggested?.date ?? today,
                          time: clockTime(
                            suggested?.start ??
                              availableHours(state.settings).start,
                          ),
                        });
                      }}
                    >
                      {suggested
                        ? t("Choose another time")
                        : t("Choose a time")}
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="dialog-actions">
              <button
                className="text-button"
                onClick={() => {
                  setEditingIntention(true);
                  setCustomTime(null);
                  setError("");
                }}
              >
                {t("Back to intention")}
              </button>
              {individual && placement === "active" ? (
                <>
                  <button
                    className={
                      suggested || customTime ? "secondary" : "primary"
                    }
                    onClick={() => approve(null)}
                  >
                    {t("Save without scheduling")}
                  </button>
                  {(suggested || customTime) && (
                    <button
                      className="primary"
                      onClick={() =>
                        approve(
                          customTime
                            ? {
                                date: customTime.date,
                                start: minuteFor(customTime.time),
                              }
                            : suggested,
                        )
                      }
                    >
                      {t("Confirm first step")}
                      <Check size={17} />
                    </button>
                  )}
                </>
              ) : (
                <button className="primary" onClick={() => approve()}>
                  {placement === "later"
                    ? t("Save in Later")
                    : t("Approve & schedule")}
                  <Check size={17} />
                </button>
              )}
            </div>
          </div>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {t(error)}
          </p>
        )}
      </div>
    </Dialog>
  );
}
