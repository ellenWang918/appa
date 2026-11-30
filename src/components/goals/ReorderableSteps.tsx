import { DotsSixVertical } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Key, ReactNode } from "react";
import { useInterfaceText } from "../workspace/InterfaceLanguage";

export function moveStep<Step>(
  steps: readonly Step[],
  from: number,
  to: number,
) {
  const ordered = [...steps];
  const [step] = ordered.splice(from, 1);
  ordered.splice(to, 0, step);
  return ordered;
}

export function ReorderableSteps<Step>({
  steps,
  stepKey,
  listClassName,
  rowClassName,
  onMove,
  children,
}: {
  steps: readonly Step[];
  stepKey: (step: Step, index: number) => Key;
  listClassName: string;
  rowClassName: string;
  onMove: (from: number, to: number) => void;
  children: (step: Step, index: number) => ReactNode;
}) {
  const t = useInterfaceText();
  const list = useRef<HTMLDivElement>(null);
  const source = useRef<number | null>(null);
  const keyboardTarget = useRef<number | null>(null);
  const [marker, setMarker] = useState<{
    index: number;
    edge: "before" | "after";
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useLayoutEffect(() => {
    if (keyboardTarget.current === null) return;
    list.current
      ?.querySelectorAll<HTMLButtonElement>(".step-drag-handle")
      [keyboardTarget.current]?.focus();
    keyboardTarget.current = null;
  });

  function showTarget(index: number | null) {
    const from = source.current;
    setMarker(
      index === null || from === null || index === from
        ? null
        : { index, edge: index < from ? "before" : "after" },
    );
  }

  function finish(index: number | null, from = source.current) {
    source.current = null;
    setMarker(null);
    if (index === null || from === null || from === index) return;
    onMove(from, index);
    setAnnouncement(
      t("Step {from} moved to position {to}.", {
        from: from + 1,
        to: index + 1,
      }),
    );
  }

  function touchTarget(x: number, y: number) {
    const row = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-step-index]");
    return row && row.parentElement === list.current
      ? Number(row.dataset.stepIndex)
      : null;
  }

  return (
    <>
      <div ref={list} className={listClassName}>
        {steps.map((step, index) => (
          <div
            key={stepKey(step, index)}
            className={rowClassName}
            role="group"
            aria-label={t("Step {v0}", { v0: index + 1 })}
            data-step-index={index}
            data-drop-edge={marker?.index === index ? marker.edge : undefined}
            onDragOver={(event) => {
              if (source.current === null) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              showTarget(index);
            }}
            onDragLeave={(event) => {
              if (
                !(event.relatedTarget instanceof Node) ||
                !event.currentTarget.contains(event.relatedTarget)
              )
                showTarget(null);
            }}
            onDrop={(event) => {
              if (source.current === null) return;
              event.preventDefault();
              finish(index);
            }}
          >
            <div className="step-order">
              <button
                type="button"
                className="step-drag-handle"
                disabled={steps.length < 2}
                draggable={steps.length > 1}
                aria-label={t("Reorder step {v0}", { v0: index + 1 })}
                aria-keyshortcuts="ArrowUp ArrowDown"
                title={t("Drag to reorder, or use the Up and Down arrow keys")}
                onDragStart={(event) => {
                  source.current = index;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(index + 1));
                  const row =
                    event.currentTarget.closest<HTMLElement>(
                      "[data-step-index]",
                    );
                  if (row)
                    event.dataTransfer.setDragImage(
                      row,
                      12,
                      row.offsetHeight / 2,
                    );
                }}
                onDragEnd={() => finish(null)}
                onPointerDown={(event) => {
                  if (event.pointerType === "mouse" || !event.isPrimary) return;
                  event.preventDefault();
                  source.current = index;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId))
                    showTarget(touchTarget(event.clientX, event.clientY));
                }}
                onPointerUp={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId))
                    finish(touchTarget(event.clientX, event.clientY));
                }}
                onLostPointerCapture={(event) => {
                  if (event.pointerType !== "mouse") finish(null);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
                    return;
                  event.preventDefault();
                  const target = index + (event.key === "ArrowUp" ? -1 : 1);
                  if (target < 0 || target >= steps.length) return;
                  keyboardTarget.current = target;
                  finish(target, index);
                }}
              >
                <DotsSixVertical size={20} weight="bold" aria-hidden="true" />
              </button>
              <span className="step-number" aria-hidden="true">
                {index + 1}
              </span>
            </div>
            {children(step, index)}
          </div>
        ))}
      </div>
      <span className="sr-only" role="status">
        {announcement}
      </span>
    </>
  );
}
