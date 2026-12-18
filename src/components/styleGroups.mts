/** Shared grouping for the lists that offer figures and dances by dance
 *  style and syllabus (the figure library and the Open menu's presets). Groups are
 *  sorted by style and the items in each by name, both alphabetically
 *  as a reader expects: ignoring case and accents ("Promenade Chassé"
 *  sorts with "Promenade Chasse"), so "Reverse Box Turn" comes before
 *  "RF Closed Change". */
const collator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}

/** The library group an item of `style` goes in for one of its
 *  syllabuses: "tango (ISTD)", or the bare style where it has none. */
export function groupLabel(style: string, syllabus?: string): string {
  return syllabus === undefined ? style : `${style} (${syllabus})`;
}

/**
 * Groups items by dance style and, within a style, by syllabus
 * (Figure.syllabus), so two versions of a figure for different technique
 * books sit under separate headings ("Tango (ISTD)", "Tango (JDSF)")
 * rather than side by side. An item that follows several syllabuses
 * appears in each of their groups; one with none recorded goes in the
 * bare style's group.
 */
export function groupByStyle<
  T extends { name: string; style: string; syllabus?: readonly string[] },
>(items: readonly T[]): [group: string, items: T[]][] {
  const byGroup = new Map<string, T[]>();
  for (const item of items) {
    const labels =
      item.syllabus && item.syllabus.length > 0
        ? item.syllabus.map((syllabus) => groupLabel(item.style, syllabus))
        : [groupLabel(item.style)];
    for (const label of labels) {
      const group = byGroup.get(label);
      if (group) {
        group.push(item);
      } else {
        byGroup.set(label, [item]);
      }
    }
  }
  return [...byGroup.entries()]
    .sort(([a], [b]) => compareNames(a, b))
    .map(([label, group]) => [
      label,
      group.sort((a, b) => compareNames(a.name, b.name)),
    ]);
}

export function capitalize(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1);
}
