import type { EventRepeatChoice } from "../../types";
import {
  EVENT_REPEATS,
  eventRepeatLabel,
  isEventRepeat,
} from "../../eventRepeat";
import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { Field } from "../ui/Fields";

export function EventRepeatSelect({
  value,
  onChange,
  name,
  autoFocus,
}: {
  value: EventRepeatChoice;
  onChange: (value: EventRepeatChoice) => void;
  name?: string;
  autoFocus?: boolean;
}) {
  const t = useInterfaceText();
  return (
    <Field label={t("Repeat")} labelClassName="field repeat-field">
      <select
        name={name}
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => {
          const next = event.target.value;
          if (next === "none" || isEventRepeat(next)) onChange(next);
        }}
      >
        {["none" as const, ...EVENT_REPEATS].map((repeat) => (
          <option value={repeat} key={repeat}>
            {t(eventRepeatLabel(repeat))}
          </option>
        ))}
      </select>
    </Field>
  );
}
