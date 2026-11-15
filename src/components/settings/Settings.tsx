import { useInterfaceText } from "../workspace/InterfaceLanguage";
import { useRef, useState } from "react";
import type { CalendarState, Settings as PlanningSettings } from "../../types";
import { errorMessage } from "../../errors";
import { DownloadSimple, UploadSimple } from "@phosphor-icons/react";
import { Dialog } from "../ui/Primitives";
import { desktop } from "../../environment";
import { CalendarSettings } from "./CalendarSettings";
import { GoalSettings } from "../goals/GoalSettings";
import { UserSettings } from "./ChatgptAccount";

interface SettingsProps {
  state: CalendarState;
  onClose: () => void;
  onChange: (settings: PlanningSettings) => void;
  onExport: () => void;
  onImport: () => void;
}
const settingsSections = [
  { id: "user", label: "User" },
  { id: "calendar", label: "Calendar settings" },
  { id: "goals", label: "Goal settings" },
  { id: "backup", label: "Backup" },
] as const;

export function Settings({
  state,
  onClose,
  onChange,
  onExport,
  onImport,
}: SettingsProps) {
  const t = useInterfaceText();

  const [error, setError] = useState("");
  const [section, setSection] =
    useState<(typeof settingsSections)[number]["id"]>("user");
  const panel = useRef<HTMLDivElement>(null);
  function applySettings(settings: PlanningSettings) {
    try {
      onChange(settings);
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }
  return (
    <Dialog
      title={t("Settings")}
      onClose={onClose}
      wide
      className="settings-dialog"
    >
      <div className="settings-layout">
        <nav className="settings-menu" aria-label={t("Settings sections")}>
          {settingsSections.map((item) => (
            <button
              key={item.id}
              id={`settings-menu-${item.id}`}
              type="button"
              aria-current={section === item.id ? "page" : undefined}
              aria-controls="settings-panel"
              onClick={() => {
                setSection(item.id);
                setError("");
                panel.current?.scrollTo(0, 0);
              }}
            >
              {t(item.label)}
            </button>
          ))}
        </nav>
        <div className="settings-content">
          <div
            ref={panel}
            id="settings-panel"
            className="settings-panel"
            role="region"
            aria-labelledby={`settings-menu-${section}`}
          >
            <div hidden={section !== "user"}>
              <UserSettings />
            </div>
            {section === "calendar" && (
              <CalendarSettings
                settings={state.settings}
                onChange={applySettings}
              />
            )}
            {section === "goals" && (
              <GoalSettings
                settings={state.settings}
                onChange={applySettings}
              />
            )}
            {section === "backup" && (
              <fieldset className="settings-section">
                <legend>{t("Backup")}</legend>
                <p className="small muted">
                  {desktop
                    ? t(
                        "Your goals and progress are saved on this computer. Export a backup before reinstalling or moving to another computer. You can import a backup from the browser prototype here.",
                      )
                    : t(
                        "Your goals and progress live in this browser on this device. Export a backup before clearing browser data.",
                      )}
                </p>
                <div className="connect-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={onExport}
                  >
                    <DownloadSimple size={17} />
                    {t("Export backup")}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={onImport}
                  >
                    <UploadSimple size={17} />
                    {t("Import backup")}
                  </button>
                </div>
              </fieldset>
            )}
            {error && (
              <div className="inline-error" role="alert">
                <p>{t(error)}</p>
                <p>{t("Your previous settings are still in use.")}</p>
              </div>
            )}
          </div>
          <div className="dialog-actions settings-actions">
            <p className="settings-autosave">
              {t("Changes apply and save automatically.")}
            </p>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
