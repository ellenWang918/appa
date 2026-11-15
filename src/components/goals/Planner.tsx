import { Field, InputField } from "../ui/Fields";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { useEffect, useState } from "react";
import type { SetStateAction } from "react";
import type {
  CalendarState,
  Plan,
  PlannerDraft,
  PlanTask,
  ScheduleOptions,
} from "../../types";
import { errorMessage } from "../../errors";
import { Check, Plus, Sparkle, Trash } from "@phosphor-icons/react";
import { Dialog } from "../ui/Primitives";
import { api } from "../../api";
import { localPlace } from "../../environment";
import {
  ChatgptSignIn,
  useChatgptConnection,
} from "../settings/ChatgptAccount";

interface PlannerProps {
  state: CalendarState;
  onClose: () => void;
  onDraft: (draft: PlannerDraft) => void;
  onApprove: (plan: Plan, options: ScheduleOptions) => void;
}
export function Planner({ state, onClose, onDraft, onApprove }: PlannerProps) {
  const t = useInterfaceText();

  const [intention, setIntention] = useState(state.draft?.intention || ""),
    [plan, updatePlan] = useState<Plan | null>(state.draft?.plan || null),
    [answer, setAnswer] = useState(""),
    [model, setModel] = useState(""),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [placement, setPlacement] = useState("active");
  const [editingIntention, setEditingIntention] = useState(false);
  const [removedPlan, setRemovedPlan] = useState<Plan | null>(null);
  const showingPlan = !!plan && !plan.clarification && !editingIntention;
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
    onDraft({ intention, plan });
  }, [intention, plan]);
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
      setEditingIntention(false);
      setAnswer("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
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
  function approve() {
    try {
      if (!plan) throw new Error("Create or write a plan first.");
      onApprove(plan, {
        later: placement === "later",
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
        <p className="muted intro">
          {t(
            "A big intention. A few small steps. You decide what goes on your calendar.",
          )}
        </p>
        <Field label={t("What would you like to work toward?")}>
          <textarea
            value={intention}
            maxLength={3600}
            rows={3}
            placeholder={t("I want to launch my design portfolio…")}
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
            <ChatgptSignIn auth={auth} disabled={!!busy} />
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
              placeholder={t("A little more context…")}
              maxLength={300}
            />
          </div>
        )}
        {!showingPlan && (
          <div className="planner-start-actions">
            {plan && !plan.clarification && (
              <button
                className="primary"
                onClick={() => setEditingIntention(false)}
                disabled={!!busy}
              >
                {t("Continue editing plan")}
              </button>
            )}
            <button
              className={plan && !plan.clarification ? "supporting" : "primary"}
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
                : plan?.clarification
                  ? t("Continue planning")
                  : plan
                    ? t("Create a new AI plan")
                    : t("Create an AI plan")}
              <Sparkle size={17} />
            </button>
            {!plan && (
              <button
                className="text-button"
                disabled={!!busy}
                onClick={() =>
                  setPlan({
                    goalName: "",
                    kind: "project",
                    perWeek: null,
                    clarification: null,
                    tasks: [{ title: "", minutes: 15, dependsOn: [] }],
                  })
                }
              >
                {t("Write a plan myself")}
              </button>
            )}
          </div>
        )}
        {showingPlan && plan && (
          <div className="plan-editor">
            <div className="two-fields">
              <InputField
                label={t("Goal name")}
                value={plan.goalName}
                maxLength={120}
                onChange={(event) =>
                  setPlan({ ...plan, goalName: event.target.value })
                }
              />
              <Field label={t("Goal type")}>
                <select
                  value={plan.kind}
                  onChange={(event) =>
                    setPlan({
                      ...plan,
                      kind:
                        event.target.value === "recurring"
                          ? "recurring"
                          : "project",
                      perWeek: event.target.value === "recurring" ? 3 : null,
                      tasks: plan.tasks.map((task) => ({
                        ...task,
                        dependsOn: [],
                      })),
                    })
                  }
                >
                  <option value="project">{t("Project")}</option>
                  <option value="recurring">{t("Recurring activity")}</option>
                </select>
              </Field>
            </div>
            {plan.kind === "recurring" && (
              <InputField
                label={t("Sessions per week")}
                type="number"
                min="1"
                max="7"
                value={plan.perWeek ?? ""}
                onChange={(event) =>
                  setPlan({ ...plan, perWeek: Number(event.target.value) })
                }
              />
            )}
            <p className="small muted">
              {t(
                "Aim for 5–25 minutes per step. Larger steps can use up to 60 minutes.",
              )}
            </p>
            <div className="editable-tasks">
              {plan.tasks.map((task, index) => (
                <div className="editable-task" key={index}>
                  <span className="task-index">{index + 1}</span>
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
                      placeholder={t("A small, specific action")}
                      onChange={(event) =>
                        editTask(index, { title: event.target.value })
                      }
                    />
                    {plan.kind === "project" && index > 0 && (
                      <label className="dependency-field">
                        {t("After")}
                        <select
                          aria-label={t("Step {v0} prerequisite", {
                            v0: index + 1,
                          })}
                          value={task.dependsOn[0] ?? ""}
                          onChange={(event) =>
                            editTask(index, {
                              dependsOn:
                                event.target.value === ""
                                  ? []
                                  : [Number(event.target.value)],
                            })
                          }
                        >
                          <option value="">{t("No prerequisite")}</option>
                          {plan.tasks.slice(0, index).map((item, i) => (
                            <option value={i} key={i}>
                              {i + 1}
                              {t(".")} {item.title || t("Untitled step")}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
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
                        editTask(index, { minutes: Number(event.target.value) })
                      }
                    />
                    <span>{t("min")}</span>
                  </label>
                  <button
                    className="text-button danger-action remove-step"
                    data-action="destructive"
                    onClick={() => removeTask(index)}
                    aria-label={t("Delete step {v0}", { v0: index + 1 })}
                  >
                    <Trash size={18} />
                    {t("Delete step")}
                  </button>
                </div>
              ))}
            </div>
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
              {t("Create step")}
            </button>
            <div className="capacity-box">
              <label className="field small">
                {t("Where should this plan go?")}
                <select
                  value={placement}
                  onChange={(event) => setPlacement(event.target.value)}
                >
                  <option value="active">{t("Add to active goals")}</option>
                  <option value="later">{t("Save in Later")}</option>
                </select>
              </label>
              <p className="fine-print">
                {placement === "later"
                  ? t("Keep the steps saved without scheduling them yet.")
                  : t(
                      "Schedule alongside your other active goals, following your goal settings.",
                    )}
              </p>
            </div>
            <div className="dialog-actions">
              <button
                className="text-button"
                onClick={() => {
                  setEditingIntention(true);
                  setError("");
                }}
              >
                {t("Back to intention")}
              </button>
              <button className="primary" onClick={approve}>
                {placement === "later"
                  ? t("Save in Later")
                  : t("Approve & schedule")}
                <Check size={17} />
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {t(error)}
          </p>
        )}
        <p className="fine-print">
          {t("Your draft is saved")} {localPlace}
          {t(". Nothing is scheduled until you approve.")}
        </p>
      </div>
    </Dialog>
  );
}
