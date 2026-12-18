/**
 * Returns true if setting `child.parent = newParent` would create a cycle in a parent-pointer tree
 * (used for manager lines and department hierarchy).
 */
export function wouldCreateParentCycle(parentOf: ReadonlyMap<string, string | null>, child: string, newParent: string | null): boolean {
  let cur: string | null = newParent;
  const seen = new Set<string>();
  while (cur) {
    if (cur === child) return true;
    if (seen.has(cur)) return true; // pre-existing cycle: treat as invalid
    seen.add(cur);
    cur = parentOf.get(cur) ?? null;
  }
  return false;
}

/** True if adding edges `from -> each dep` creates a cycle in a dependency DAG (edges: task -> dependsOn). */
export function wouldCreateDependencyCycle(edges: ReadonlyMap<string, readonly string[]>, from: string, deps: readonly string[]): boolean {
  const stack = [...deps];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === from) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const m of edges.get(n) ?? []) stack.push(m);
  }
  return false;
}
