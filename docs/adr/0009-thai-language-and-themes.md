# ADR-0009: Thai language and light/dark themes

Date: 2026-12-18 · Status: accepted

## Context
The owner asked for Thai and a dark theme. Every screen was English with fixed light colours, and the UI also shows text that
arrives as data: status codes, API errors, layout problems, and the names the seed creates.

## Decisions
1. **English source text is the key.** `tr("Save version")` looks up `apps/web/lib/i18n/th.ts`. The key type is the dictionary's
   key set, so a message without a Thai entry does not compile. No i18n library: two languages and `{placeholder}` filling are enough.
2. **Three kinds of text, three functions** (from `useT()`, or `getT()` outside React):
   - `tr("…", { n })` for UI copy.
   - `tr.code(value)` for status and enum values. English keeps the raw code; Thai keeps it as the tooltip.
   - `tr.any(text)` for text that arrives as data. Known built-in text is translated; anything else is shown as written.
3. **Translation is display only.** The database, API, events and audit log keep their original values. Event types, tool keys, schema names
   and cron stay untranslated. Text written by the owner or by agents is never translated.
4. **Preferences are cookies** (`aicos_lang`, `aicos_theme`), so the server renders the right language and theme on the first paint.
   Without a saved choice, language follows the browser and theme follows the device. They belong to the browser, not the account.
5. **One token set with `light-dark()`.** `globals.css` defines each colour once as `light-dark(light, dark)`; a theme only switches `color-scheme`.
   Components use tokens (`border-line`, `bg-field`, `text-alert`, …) and never name a theme. This needs Chrome 123, Firefox 120 or Safari 17.5.
6. **Thai typography.** Thai system fonts (no font download), no letter-spacing, and taller small lines so tone marks are not clipped.
   Dates use the Gregorian year, matching the browser's date inputs. Money stays `1,234.56 THB`.
7. An agent is "พนักงาน AI" in Thai: it matches the "พนักงาน" page, and browsers break lines inside "เอเจนต์".

The 3D scene looks the same in both themes: its lighting is layout data (ADR-0007), not a UI preference.

## Consequences
- `apps/web/test/i18n.test.ts` checks placeholders, coverage of contract enums, error codes, layout problems and seed names, scans the
  source for text outside `tr()` and for fixed colours, and checks text contrast (4.5:1) in both themes.
- White text on `coral` in the light theme is below 4.5:1. It predates this change and is limited to bold badges and buttons.
- Agents still receive English prompts and write English output. Thai content generation is a separate decision.
