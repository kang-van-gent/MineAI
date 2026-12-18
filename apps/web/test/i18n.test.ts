import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as contracts from "@aicos/contracts";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError, errorText, fmtTime, money } from "../lib/api";
import { describeEvent } from "../lib/events";
import { fill, setCurrentLang, translator } from "../lib/i18n";
import { TH } from "../lib/i18n/th";
import { TH_CODES, TH_DATA, TH_ERRORS } from "../lib/i18n/th-data";
import { agentBehavior } from "../lib/office-behavior";
import { pickLang, pickTheme } from "../lib/prefs-shared";

const en = translator("en");
const th = translator("th");
const THAI = /[\u0e00-\u0e7f]/;
const web = join(import.meta.dirname, "..");
const seed = readFileSync(join(web, "../../packages/engine/src/seed.ts"), "utf8");
afterEach(() => setCurrentLang("en"));

describe("Thai dictionary", () => {
  it("keeps every placeholder of the English text", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k, v] of Object.entries(TH)) expect(names(v), k).toEqual(names(k));
  });

  it("covers every status code and API error the contracts define", () => {
    const { AgentStatus, ExecutionStatus, AutonomyMode, TaskState, TaskSideEffect, AttemptStatus, HumanTaskKind, HumanTaskStatus, MembershipRole, ControlState, ReservationStatus, BudgetScope, CapabilityStatus, ToolRisk, ApprovalClass, CatchupPolicy, UsageSource, AssetKind } = contracts;
    const codes = [AgentStatus, ExecutionStatus, AutonomyMode, TaskState, TaskSideEffect, AttemptStatus, HumanTaskKind, HumanTaskStatus, MembershipRole, ControlState, ReservationStatus, BudgetScope, CapabilityStatus, ToolRisk, ApprovalClass, CatchupPolicy, UsageSource, AssetKind].flat();
    expect(codes.filter((c) => !TH_CODES[c])).toEqual([]);
    expect(Object.keys(contracts.ErrorCode).filter((c) => !TH_ERRORS[c])).toEqual([]);
  });

  it("covers the starter team's roles, departments and descriptions", () => {
    const texts = [...seed.matchAll(/(?:role|dept|description): "([^"]+)"/g)].map((m) => m[1]!).filter((t) => t !== "CEO");
    expect(texts.length).toBeGreaterThan(20);
    expect(texts.filter((t) => !TH_DATA[t])).toEqual([]);
  });

  it("covers every behaviour bubble", () => {
    for (const control of contracts.ControlState) for (const status of contracts.AgentStatus) for (const executionStatus of contracts.ExecutionStatus) {
      const { label } = agentBehavior({ id: "a", status, executionStatus }, control, [], 0);
      expect(th.any(label), label).toMatch(THAI);
      expect(en.any(label)).toBe(label);
    }
    expect(th.any("Using mock.web_search")).toBe("กำลังใช้ mock.web_search");
  });

  it("translates every layout problem and keeps the names in it", () => {
    for (const f of ["layout.ts", "nav.ts"]) {
      const src = readFileSync(join(web, "../../packages/company-core/src", f), "utf8");
      const problems = [...src.matchAll(/(?:errors|problems)\.push\((?:`([^`]+)`|"([^"]+)")\)/g)].map((m) => (m[1] ?? m[2])!.replace(/\$\{[^}]+\}/g, "x1"));
      expect(problems.length).toBeGreaterThan(0);
      for (const p of problems) expect(th.any(p), p).toMatch(THAI);
    }
    expect(th.any('"desk-1" overlaps "plant-2"')).toBe('"desk-1" ซ้อนทับกับ "plant-2"');
  });
});

describe("translate functions", () => {
  it("shows owner- and agent-written text unchanged, including names of built-in object members", () => {
    for (const t of ["Plan the spring campaign", "constructor", "toString"]) { expect(th.any(t)).toBe(t); expect(th.code(t)).toBe(t); }
    expect(th.any(null)).toBe("");
  });

  it("does not expand placeholders that come from a value", () => {
    expect(fill("{a} {b} {c}", { a: "{b}", b: "x" })).toBe("{b} x {c}");
  });

  it("keeps raw codes in English", () => {
    expect(en.code("WAITING_HUMAN")).toBe("WAITING_HUMAN");
    expect(th.code("WAITING_HUMAN")).toBe("รอคน");
  });
});

describe("text built outside React", () => {
  const event = (type: string, payload: object) => ({ type, payload }) as never;

  it("explains API errors in Thai without losing an unknown message", () => {
    const bad = new ApiError(401, { code: "UNAUTHENTICATED", message: "invalid credentials", correlationId: "12345678-9" });
    const other = new ApiError(409, { code: "CONFLICT", message: "something specific" });
    expect(errorText(bad)).toBe("UNAUTHENTICATED: invalid credentials (ref 12345678)");
    setCurrentLang("th");
    expect(errorText(bad)).toBe("อีเมลหรือรหัสผ่านไม่ถูกต้อง (อ้างอิง 12345678)");
    expect(errorText(other)).toContain("(something specific)");
    expect(errorText(other)).toMatch(THAI);
  });

  it("formats dates with the Gregorian year, matching the date inputs", () => {
    setCurrentLang("th");
    expect(fmtTime("2026-12-18T02:47:57Z")).toBe("18/12/2026 09:47:57");
    expect(money(123456)).toBe("1,234.56 THB");
    expect(money(null)).toBe("ไม่ทราบ");
  });

  it("describes events in both languages", () => {
    const e = event("task.state_changed", { type: "research.trend", from: "QUEUED", to: "RUNNING" });
    expect(describeEvent(e, en)).toBe("research.trend QUEUED → RUNNING");
    expect(describeEvent(e, th)).toBe("research.trend เข้าคิว → กำลังทำงาน");
    expect(describeEvent(event("budget.warning", { percent: 80 }), en)).toBe("budget at 80%");
  });
});

describe("preferences", () => {
  it("uses the saved language, then the browser's", () => {
    expect(pickLang("en", "th-TH")).toBe("en");
    expect(pickLang(undefined, "th-TH,th;q=0.9,en;q=0.8")).toBe("th");
    expect(pickLang(undefined, "en-US,en;q=0.9,th;q=0.8")).toBe("en");
    expect(pickLang(undefined, "en;q=0.5, th;q=0.9")).toBe("th");
    expect(pickLang("fr", "ja")).toBe("en");
    expect(pickLang(undefined, null)).toBe("en");
  });
  it("accepts only known themes", () => {
    expect([pickTheme("dark"), pickTheme("light"), pickTheme("x"), pickTheme(undefined)]).toEqual(["dark", "light", "system", "system"]);
  });
});

describe("source scan", () => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const files = ["app", "components"].flatMap((d) => walk(join(web, d))).filter((f) => f.endsWith(".tsx"));
  const ATTRS = new Set(["title", "label", "hint", "placeholder", "aria-label", "alt"]);
  // Units written the same in both languages.
  const allowed = /^(px ·|m|m ·)$/;

  it("has no UI text outside tr()", () => {
    const found: string[] = [];
    for (const f of files) {
      const sf = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const report = (n: ts.Node, text: string) => {
        const t = text.trim();
        if (/[A-Za-z]{2,}/.test(t) && !allowed.test(t)) found.push(`${relative(web, f)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${t}`);
      };
      const literal = (x: ts.Expression): void => {
        if (ts.isParenthesizedExpression(x)) literal(x.expression);
        else if (ts.isConditionalExpression(x)) { literal(x.whenTrue); literal(x.whenFalse); }
        else if (ts.isBinaryExpression(x)) literal(x.right);
        else if (ts.isStringLiteralLike(x)) report(x, x.text);
        else if (ts.isTemplateExpression(x)) { report(x, [x.head.text, ...x.templateSpans.map((s) => s.literal.text)].join(" ")); x.templateSpans.forEach((s) => literal(s.expression)); }
      };
      const visit = (n: ts.Node): void => {
        if (ts.isJsxText(n)) report(n, n.text);
        else if (ts.isJsxAttribute(n) && ATTRS.has(n.name.getText()) && n.initializer) {
          if (ts.isStringLiteral(n.initializer)) report(n, n.initializer.text);
          else if (ts.isJsxExpression(n.initializer) && n.initializer.expression) literal(n.initializer.expression);
        } else if (ts.isJsxExpression(n) && n.expression && !ts.isJsxAttribute(n.parent)) literal(n.expression);
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(found).toEqual([]);
  });

  it("uses colour tokens, so both themes apply", () => {
    const bad = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/className="[^"]*"|className=\{`[^`]*`\}/g)]
      .filter((m) => /\b(bg-white|text-black|bg-black)(?![/\w])|\b(text|border)-\[#|\bbg-\[#/.test(m[0])).map((m) => `${relative(web, f)} ${m[0]}`));
    expect(bad).toEqual([]);
  });
});

describe("theme contrast", () => {
  const css = readFileSync(join(web, "app/globals.css"), "utf8");
  const token = (name: string, dark: boolean) => {
    const v = new RegExp(`--color-${name}: (?:light-dark\\((#\\w{6}), (#\\w{6})\\)|(#\\w{6}));`).exec(css)!;
    return v[3] ?? (dark ? v[2]! : v[1]!);
  };
  const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
  const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

  it.each([false, true])("text is readable (dark: %s)", (dark) => {
    for (const bg of ["paper", "sand", "cream", "field", "glow", "warn"]) expect(contrast(token("ink", dark), token(bg, dark)), `ink on ${bg}`).toBeGreaterThanOrEqual(4.5);
    for (const bg of ["paper", "sand", "field"]) expect(contrast(token("alert", dark), token(bg, dark)), `alert on ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#ffffff", token("teal", dark)), "white on teal").toBeGreaterThanOrEqual(4.5);
    if (dark) expect(contrast("#ffffff", token("coral", dark)), "white on coral").toBeGreaterThanOrEqual(4.5);
  });
});
