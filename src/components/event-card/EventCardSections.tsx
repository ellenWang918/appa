import { ArrowRight, CalendarBlank, FileText } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { InputField } from "../ui/Fields";
import { useInterfaceText } from "../workspace/InterfaceLanguage";

export type TaskField = "title" | "date" | "start" | "end";

export function EventCardTitle({ children }: { children: ReactNode }) {
  return (
    <div className="event-card-title event-card-row">
      <FileText size={17} aria-hidden="true" />
      {children}
    </div>
  );
}

export function EventCardDate({ children }: { children: ReactNode }) {
  const t = useInterfaceText();
  return (
    <section className="event-card-date" aria-label={t("Date")}>
      <div className="event-card-row">
        <CalendarBlank size={17} aria-hidden="true" />
        <h3>{t("Date")}</h3>
      </div>
      <div className="event-card-date-values">{children}</div>
    </section>
  );
}

export function EventCardTimeFields({
  start,
  end,
  focusedField,
  onStartChange,
  onEndChange,
}: {
  start: string;
  end: string;
  focusedField?: TaskField;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}) {
  const t = useInterfaceText();
  return (
    <div className="task-card-time-fields">
      <InputField
        label={t("Start time")}
        labelClassName=""
        hideLabel
        type="time"
        name="start"
        value={start}
        onChange={(event) => onStartChange(event.target.value)}
        autoFocus={focusedField === "start"}
        required
      />
      <ArrowRight size={15} aria-hidden="true" />
      <InputField
        label={t("End time")}
        labelClassName=""
        hideLabel
        type="time"
        name="end"
        value={end}
        onChange={(event) => onEndChange(event.target.value)}
        autoFocus={focusedField === "end"}
        required
      />
    </div>
  );
}

export function EventCardFormFooter({
  error,
  errorId,
  submitLabel,
  onCancel,
}: {
  error: string;
  errorId: string;
  submitLabel: string;
  onCancel: () => void;
}) {
  const t = useInterfaceText();
  return (
    <div className="task-card-footer">
      {error && (
        <p id={errorId} className="inline-error" role="alert">
          {t(error)}
        </p>
      )}
      <div className="task-card-actions">
        <button
          type="button"
          className="task-card-secondary"
          onClick={onCancel}
        >
          {t("Cancel")}
        </button>
        <button type="submit" className="task-card-primary">
          {submitLabel}
        </button>
      </div>
    </div>
  );
}
