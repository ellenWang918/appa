import { useState } from "react";
import { CreateGroupButton } from "../ui/CreateGroupButton";
import type { Goal, GoalColor } from "../../types";
import { CalendarSection } from "../calendar/CalendarSection";
import type { CalendarSectionProps } from "../calendar/CalendarSection";
import { CalendarGroupItem } from "../calendar/CalendarGroupItem";
import { DestructiveAction } from "../ui/DestructiveAction";
import { goalDeletionImpact } from "../../actionPatterns";
import { useActionGuard } from "../workspace/ActionGuard";
import { useInterfaceText } from "../workspace/InterfaceLanguage";

export function GoalNavigation({
  layout,
  onCreateGoal,
  onGoal,
  onToggleGoal,
  onSaveGoal,
  onDeleteGoal,
  ...calendar
}: CalendarSectionProps & {
  layout: "rail" | "dialog";
  onCreateGoal: () => void;
  onGoal: (id: string) => void;
  onToggleGoal: (id: string) => void;
  onSaveGoal: (id: string, name: string, color: GoalColor) => void;
  onDeleteGoal: (id: string) => void;
}) {
  const t = useInterfaceText();
  const guard = useActionGuard();
  const [editing, setEditing] = useState<
    { kind: "calendar" | "goal"; id: string } | { kind: "new" } | null
  >(null);
  const beginEdit = (kind: "calendar" | "goal", id: string) =>
    guard.request(() => setEditing({ kind, id }));
  const finishEdit = () => setEditing(null);
  const openGoal = (id: string) =>
    guard.request(() => {
      finishEdit();
      onGoal(id);
    });
  const { state } = calendar;
  const active = state.goals.filter((goal) => goal.status === "active");
  const later = state.goals.filter((goal) => goal.status === "later");
  function renderGoal(goal: Goal) {
    const active = goal.status === "active";
    return (
      <CalendarGroupItem
        key={goal.id}
        kind="goal"
        name={goal.name}
        color={goal.color}
        visible={goal.visible !== false}
        editing={editing?.kind === "goal" && editing.id === goal.id}
        onEdit={active ? () => beginEdit("goal", goal.id) : undefined}
        onFinishEdit={finishEdit}
        onToggle={active ? () => onToggleGoal(goal.id) : undefined}
        onOpen={() => openGoal(goal.id)}
        onSave={(name, color) => onSaveGoal(goal.id, name, color)}
        actions={(close) => {
          const deletion = goalDeletionImpact(state, goal.id);
          return (
            <>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  close();
                  openGoal(goal.id);
                }}
              >
                {t("View goal details")}
              </button>
              <DestructiveAction
                label="Delete goal"
                resourceName={goal.name}
                impact={deletion.impact}
                description={t(
                  "Delete {name}, its {count} steps (including {completed} completed), repeating sessions and saved choices? Export a backup in Settings first if you want to keep this history.",
                  {
                    name: goal.name,
                    count: deletion.count,
                    completed: deletion.completed,
                  },
                )}
                onBackup={calendar.onBackup}
                onConfirm={() => onDeleteGoal(goal.id)}
              />
            </>
          );
        }}
      />
    );
  }
  const createGoalButton = (
    <CreateGroupButton
      label={t("Create new goals")}
      onClick={() =>
        guard.request(() => {
          finishEdit();
          onCreateGoal();
        })
      }
    />
  );
  return (
    <>
      <CalendarSection
        {...calendar}
        editingId={editing?.kind === "calendar" ? editing.id : null}
        creating={editing?.kind === "new"}
        onEdit={(id) => beginEdit("calendar", id)}
        onStartCreate={() => guard.request(() => setEditing({ kind: "new" }))}
        onFinishEdit={finishEdit}
      />
      {layout === "rail" ? (
        <>
          <div className="goal-group">
            <h2>{t("Active goals")}</h2>
            {active.map(renderGoal)}
            {createGoalButton}
          </div>
          {!!later.length && (
            <div className="goal-group later">
              <h2>{t("Later")}</h2>
              {later.map(renderGoal)}
            </div>
          )}
        </>
      ) : (
        <>
          <h3>{t("Active goals")}</h3>
          {active.map(renderGoal)}
          {createGoalButton}
          <h3 className="later-heading">{t("Later")}</h3>
          {later.length ? (
            later.map(renderGoal)
          ) : (
            <p className="small muted">{t("Ideas can wait here.")}</p>
          )}
        </>
      )}
    </>
  );
}
