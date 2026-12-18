# ADR-0010: Right-hand drawers, response toasts and a collapsible side menu

Date: 2026-12-18 · Status: accepted

## Context
Forms sat inline on the pages, some confirmations used the browser's `confirm()`, and a successful action gave no response. The owner asked
for every create, edit and delete to open in a modal on the right that can be dragged wider, for minimal toasts at the top centre with the
countdown around the icon instead of along the bottom edge, and for a side menu in sections that collapses to icons.

## Decisions
1. **One `Drawer`** (`components/drawer.tsx`) for every create, edit and confirmation. It is a modal dialog: focus stays inside and returns to
   the button that opened it. Escape, Cancel, ✕ and the backdrop ask first when something was typed. It cannot be closed while saving.
2. **Width** is changed by dragging the left edge, with the arrow keys, or by double-clicking for full width. It is remembered per browser
   (`localStorage`). Form layouts use container queries, so they follow the drawer's width, not the window's. The office inspector uses the same handle.
3. **One-click commands** that are easy to undo (pause, activate, restore, duplicate, enable, probe, use a version) stay buttons and answer with a toast.
   Build mode's tool panels also stay as they are; its upload and discard use the drawer.
4. **Toasts** come from `useAction().run(fn, doneText)`. Success stays 4 s, errors 9 s; pointing at or focusing one pauses it. In a drawer the error also
   stays above the buttons, because a toast disappears. Autosave is silent unless it fails. Sign-in keeps its error in the form.
5. **Side menu**: five sections. Collapsed, names remain as tooltips and for screen readers, and language and theme become one button each.
   The state is a cookie (`aicos_nav`), like the other preferences (ADR-0009).

## Consequences
- The API has no hard delete for business records. Employees and budgets are archived, which keeps history; departments and runtime profiles cannot be removed yet.
