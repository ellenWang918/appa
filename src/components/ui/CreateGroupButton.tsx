import { Plus } from "@phosphor-icons/react";

export function CreateGroupButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="goal-link create-goal-link"
      onClick={onClick}
    >
      <Plus size={15} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
