import type { Slot } from "./types.js";

export const MIN_TIMELINE_CARD_HEIGHT = 28;

type TimelineCard<T> = {
  slot: T;
  height: number;
  lane: number;
};

export function layoutTimelineEvents<
  T extends Pick<Slot, "start" | "duration">,
>(slots: readonly T[], pixelsPerMinute: number) {
  const cards: (TimelineCard<T> & { laneCount: number })[] = [];
  let group: TimelineCard<T>[] = [];
  let laneEnds: number[] = [];

  function finishGroup() {
    for (const card of group) {
      cards.push({ ...card, laneCount: laneEnds.length });
    }
    group = [];
    laneEnds = [];
  }

  // Slots are ordered by start time. Only cards whose display heights collide share lanes.
  for (const slot of slots) {
    const top = slot.start * pixelsPerMinute;
    if (group.length && laneEnds.every((end) => end <= top)) finishGroup();
    const height = Math.max(
      MIN_TIMELINE_CARD_HEIGHT,
      slot.duration * pixelsPerMinute - 2,
    );
    const freeLane = laneEnds.findIndex((end) => end <= top);
    const lane = freeLane === -1 ? laneEnds.length : freeLane;
    laneEnds[lane] = top + height + 1;
    group.push({ slot, height, lane });
  }
  finishGroup();
  return cards;
}
