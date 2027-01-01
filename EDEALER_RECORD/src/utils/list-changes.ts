/**
 * What saving a whole list changes, for endpoints that take the full list at once (task statuses,
 * agent work statuses). Each kind of change needs its own permission: add, edit or remove.
 */
export interface ListChanges {
  /** A row without an id, or with an id the list does not have (it is created). */
  added: boolean;
  /** A kept row whose fields or order changed. */
  edited: boolean;
  /** A saved row that is missing from the new list (it is deleted). */
  removed: boolean;
}

/** How to read ids and compare rows for {@link diffListSave}. */
export interface ListDiffOptions<C, I> {
  currentId: (row: C) => string;
  incomingId: (row: I) => string | undefined;
  /** True when the incoming row leaves the saved row's fields as they are. */
  same: (current: C, incoming: I) => boolean;
}

/**
 * Compares the saved list with the list being saved. Only the order of the kept rows counts as an
 * edit: adding or removing rows moves the others, but that is part of the add or remove.
 *
 * @param current - The saved rows, in their saved order.
 * @param incoming - The rows being saved, in their new order.
 * @param options - Id readers and the field comparison.
 */
export function diffListSave<C, I>(
  current: readonly C[],
  incoming: readonly I[],
  options: ListDiffOptions<C, I>,
): ListChanges {
  const byId = new Map(current.map((row) => [options.currentId(row), row]));
  const kept: string[] = [];
  let added = false;
  let edited = false;

  for (const row of incoming) {
    const id = options.incomingId(row);
    const saved = id ? byId.get(id) : undefined;
    if (!id || !saved) {
      added = true;
      continue;
    }
    kept.push(id);
    if (!options.same(saved, row)) edited = true;
  }

  const keptSet = new Set(kept);
  const removed = current.some((row) => !keptSet.has(options.currentId(row)));
  const savedOrder = current.map(options.currentId).filter((id) => keptSet.has(id));
  if (savedOrder.length !== kept.length || savedOrder.some((id, i) => kept[i] !== id)) {
    edited = true;
  }
  return { added, edited, removed };
}
