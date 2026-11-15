import type { CalendarState, GoalColor } from "../../types";
import {
  availableGroupColours,
  PERSONAL_CALENDAR_ID,
  personalCalendars,
} from "../../calendar";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { DestructiveAction } from "../ui/DestructiveAction";
import { CreateGroupButton } from "../ui/CreateGroupButton";
import { CalendarGroupItem, InlineGroupEditor } from "./CalendarGroupItem";

export interface CalendarSectionProps {
  state: CalendarState;
  onToggle: (id: string) => void;
  onSave: (id: string, name: string, color: GoalColor) => void;
  onCreateCalendar: (name: string, color: GoalColor) => void;
  onDelete: (id: string) => void;
  onBackup: () => void;
}

export function CalendarSection({
  state,
  onToggle,
  onSave,
  onCreateCalendar,
  onDelete,
  onBackup,
  editingId,
  creating,
  onEdit,
  onStartCreate,
  onFinishEdit,
}: CalendarSectionProps & {
  editingId: string | null;
  creating: boolean;
  onEdit: (id: string) => void;
  onStartCreate: () => void;
  onFinishEdit: () => void;
}) {
  const t = useInterfaceText();
  const groups = personalCalendars(state);
  const colours = availableGroupColours(state);
  return (
    <section
      className="goal-group personal-calendar"
      aria-label={t("Calendar")}
    >
      <h2>{t("Calendar")}</h2>
      {groups.map((group) => (
        <CalendarGroupItem
          key={group.id}
          name={group.name}
          color={group.color}
          visible={group.visible}
          editing={editingId === group.id}
          onEdit={() => onEdit(group.id)}
          onFinishEdit={onFinishEdit}
          onToggle={() => onToggle(group.id)}
          onSave={(name, colour) => onSave(group.id, name, colour)}
          actions={() => {
            const tasks = state.tasks.filter(
              (task) =>
                task.goalId === null &&
                (task.calendarId ?? PERSONAL_CALENDAR_ID) === group.id,
            );
            const completed = tasks.filter(
              (task) => task.status === "done",
            ).length;
            const repeats = state.eventSeries?.some(
              (series) =>
                (series.calendarId ?? PERSONAL_CALENDAR_ID) === group.id,
            );
            return (
              <DestructiveAction
                label="Delete calendar"
                resourceName={group.name}
                impact={
                  tasks.length >= 30 || completed >= 10
                    ? "high"
                    : tasks.length || repeats
                      ? "moderate"
                      : "low"
                }
                description={t(
                  "Delete {name} and all its events, completed history and repeating series?",
                  { name: group.name },
                )}
                onBackup={onBackup}
                onConfirm={() => onDelete(group.id)}
              />
            );
          }}
        />
      ))}
      {creating && colours.length ? (
        <InlineGroupEditor
          group={{ name: "", color: colours[0] }}
          kind="calendar"
          allowedColours={colours}
          onSave={(name, colour) => {
            onCreateCalendar(name, colour);
            onFinishEdit();
          }}
          onCancel={onFinishEdit}
        />
      ) : (
        <>
          <CreateGroupButton
            label={t("Create new calendar")}
            onClick={onStartCreate}
          />
          {creating && (
            <p className="small muted" role="status">
              {t(
                "All colours are in use. Free a colour before creating another goal or calendar.",
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
