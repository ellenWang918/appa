import { CalendarStar } from "@phosphor-icons/react";
import { holidayLabel } from "../../holidayDates";
import type { PublicHoliday } from "../../types";

export function HolidayLabel({
  holiday,
  allDay = false,
}: {
  holiday: PublicHoliday;
  allDay?: boolean;
}) {
  const label = holidayLabel(holiday);
  return (
    <p
      className={allDay ? "holiday-label all-day-holiday" : "holiday-label"}
      title={label}
    >
      <CalendarStar size={14} aria-hidden="true" />
      <span>{label}</span>
    </p>
  );
}
