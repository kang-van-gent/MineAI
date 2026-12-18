import { INK, seeded } from "./toon";

/**
 * Generated placeholder avatar for agents without imported art: an original flat chibi drawn on a
 * canvas (bold dark outline, warm palette). Variation is deterministic from the agent id and the
 * outfit color from the department, so it stays stable across reloads. Owners replace it by
 * importing a PNG in Character Studio.
 */
const HAIR = ["#F08F86", "#EFEAE2", "#2F2733", "#E5B35A", "#6C4A3E", "#86A9CC", "#B58BC9", "#D9714E", "#3E5A52"];
const EYES = ["#C9504A", "#3F8A7E", "#5C7FB0", "#9A5A3A", "#D79A3E", "#7B5BA6"];
const SKIN = ["#FCE6D4", "#F5D5BF", "#EBC2A2", "#D19A78"];
const OUTFIT = ["#487F76", "#BD746C", "#6B4553", "#D69A45", "#6F93B8", "#5E3C38", "#7E8F4E"];

export const CHIBI_W = 256;
export const CHIBI_H = 384;

function hashIndex(s: string, n: number) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % n;
}

export function drawChibi(agentId: string, department: string | null): HTMLCanvasElement {
  const r = seeded(agentId);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]!;
  const hair = pick(HAIR);
  const eye = pick(EYES);
  const skin = pick(SKIN);
  const outfit = department ? OUTFIT[hashIndex(department, OUTFIT.length)]! : pick(OUTFIT);
  const style = pick(["long", "bob", "twin", "short"] as const);
  const extra = pick(["none", "none", "cat", "fox", "horns", "headset", "headset"] as const);

  const c = document.createElement("canvas");
  c.width = CHIBI_W;
  c.height = CHIBI_H;
  const g = c.getContext("2d")!;
  g.lineJoin = "round";
  g.lineCap = "round";
  g.strokeStyle = INK;
  const LW = 7;
  const shape = (fill: string, draw: () => void, lw = LW) => {
    g.beginPath();
    draw();
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = lw;
    g.stroke();
  };
  const ellipse = (x: number, y: number, rx: number, ry: number, rot = 0) => g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  const rrect = (x: number, y: number, w: number, h: number, rad: number) => g.roundRect(x, y, w, h, rad);

  const cx = 128;
  // back hair
  if (style === "long") shape(hair, () => rrect(46, 96, 164, 210, 70));
  if (style === "twin") {
    shape(hair, () => ellipse(44, 214, 26, 70, 0.2));
    shape(hair, () => ellipse(212, 214, 26, 70, -0.2));
  }
  if (style === "bob") shape(hair, () => rrect(48, 100, 160, 150, 60));

  // legs + shoes
  shape("#4A3A48", () => rrect(102, 300, 22, 52, 8));
  shape("#4A3A48", () => rrect(132, 300, 22, 52, 8));
  shape("#5E3C38", () => ellipse(110, 356, 19, 11));
  shape("#5E3C38", () => ellipse(148, 356, 19, 11));

  // arms behind body
  shape(outfit, () => rrect(66, 236, 26, 62, 12));
  shape(outfit, () => rrect(164, 236, 26, 62, 12));
  shape(skin, () => ellipse(79, 302, 13, 12));
  shape(skin, () => ellipse(177, 302, 13, 12));

  // body
  shape(outfit, () => {
    g.moveTo(90, 228);
    g.lineTo(166, 228);
    g.quadraticCurveTo(186, 280, 184, 314);
    g.quadraticCurveTo(128, 326, 72, 314);
    g.quadraticCurveTo(70, 280, 90, 228);
    g.closePath();
  });
  shape("#FFF8EC", () => { g.moveTo(108, 228); g.lineTo(128, 260); g.lineTo(148, 228); g.closePath(); }, 5);
  shape("#E2A84B", () => { g.moveTo(128, 252); g.lineTo(136, 266); g.lineTo(128, 282); g.lineTo(120, 266); g.closePath(); }, 4);

  // ears/horns behind head
  if (extra === "cat" || extra === "fox") {
    const tall = extra === "fox" ? 1.35 : 1;
    shape(hair, () => { g.moveTo(66, 112); g.lineTo(70 - 6, 112 - 60 * tall); g.lineTo(110, 86); g.closePath(); });
    shape(hair, () => { g.moveTo(190, 112); g.lineTo(192, 112 - 60 * tall); g.lineTo(146, 86); g.closePath(); });
    shape("#E8A0A0", () => { g.moveTo(76, 104); g.lineTo(74, 112 - 44 * tall); g.lineTo(100, 92); g.closePath(); }, 3);
    shape("#E8A0A0", () => { g.moveTo(180, 104); g.lineTo(182, 112 - 44 * tall); g.lineTo(156, 92); g.closePath(); }, 3);
  }
  if (extra === "horns") {
    shape("#4A3A48", () => { g.moveTo(84, 96); g.quadraticCurveTo(58, 56, 76, 22); g.quadraticCurveTo(92, 60, 106, 84); g.closePath(); });
    shape("#4A3A48", () => { g.moveTo(172, 96); g.quadraticCurveTo(198, 56, 180, 22); g.quadraticCurveTo(164, 60, 150, 84); g.closePath(); });
  }

  // head
  shape(skin, () => ellipse(cx, 152, 80, 76));

  // bangs
  shape(hair, () => {
    g.moveTo(46, 168);
    g.bezierCurveTo(34, 60, 222, 60, 210, 168);
    const pts = [[196, 132], [180, 150], [166, 120], [146, 146], [128, 118], [110, 146], [90, 122], [76, 150], [60, 134]];
    for (const [x, y] of pts) g.lineTo(x!, y!);
    g.closePath();
  });
  if (style === "short") shape(hair, () => ellipse(cx, 78, 30, 14, 0));

  // face
  const eyeY = 170;
  for (const ex of [100, 156]) {
    shape(eye, () => ellipse(ex, eyeY, 13, 19), 4);
    g.beginPath(); ellipse(ex, eyeY + 4, 7, 10); g.fillStyle = "rgba(40,24,36,0.55)"; g.fill();
    g.beginPath(); ellipse(ex - 4, eyeY - 8, 5, 6); g.fillStyle = "#FFFFFF"; g.fill();
  }
  g.fillStyle = "rgba(232,120,120,0.45)";
  g.beginPath(); ellipse(80, 196, 13, 7); g.fill();
  g.beginPath(); ellipse(176, 196, 13, 7); g.fill();
  g.beginPath(); g.lineWidth = 4; g.arc(cx, 198, 8, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();

  if (extra === "headset") {
    g.beginPath(); g.lineWidth = 9; g.strokeStyle = INK; g.arc(cx, 150, 92, 1.08 * Math.PI, 1.92 * Math.PI); g.stroke();
    g.lineWidth = 5; g.strokeStyle = "#35625B"; g.stroke();
    g.strokeStyle = INK;
    shape("#35625B", () => rrect(34, 140, 22, 40, 8), 5);
    shape("#35625B", () => rrect(200, 140, 22, 40, 8), 5);
    g.beginPath(); g.lineWidth = 5; g.moveTo(45, 176); g.quadraticCurveTo(56, 214, 92, 214); g.stroke();
    shape("#3F303E", () => ellipse(96, 213, 7, 6), 3);
  }
  return c;
}
