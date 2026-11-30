import { InputField } from "../ui/Fields";
import { useInterfaceText } from "../workspace/InterfaceLanguage";

export function GoalRepeatField({
  perWeek,
  onChange,
}: {
  perWeek: number | null;
  onChange: (perWeek: number | null) => void;
}) {
  const t = useInterfaceText();
  return (
    <div className="goal-repeat-field">
      <label className="settings-checkbox">
        <input
          type="checkbox"
          checked={perWeek !== null}
          onChange={(event) => onChange(event.target.checked ? 3 : null)}
        />
        {t("Repeat this goal")}
      </label>
      {perWeek !== null && (
        <InputField
          label={t("Sessions per week")}
          type="number"
          min={1}
          max={7}
          required
          value={perWeek || ""}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      )}
    </div>
  );
}
