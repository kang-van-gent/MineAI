"use client";
import { NAV, type AssetSpec, type DomainEvent, type GlbSpec, type LayoutData, type LayoutObject, type Part, type ProceduralSpec, type SpriteSpec } from "@aicos/contracts";
import type { NavGrid, Point2 } from "@aicos/company-core/nav";
import { Html, OrbitControls, Outlines, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Component, memo, Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/addons/controls/OrbitControls.js";
import { fileUrl } from "@/lib/api";
import { agentBehavior, type Behavior } from "@/lib/office-behavior";
import { useBuilder } from "./builder";
import { addObject, draftProblems, moveObject, snapTo, type Versions } from "./builder-ops";
import { CHIBI_H, CHIBI_W, drawChibi } from "./chibi";
import { bubbleAnchors, bubbleElements, useOverlay } from "./overlay";
import { useOfficeUi, type OfficeAgent, type OfficeAssetVersion, type OfficeData } from "./store";
import { along, navGridFor, planGoals, routeTo, type Goal, type GoalKind } from "./walk";
import { color, glowMaterial, INK, partGeometry, seeded, toonMaterial, toonRamp } from "./toon";
import { useT } from "@/lib/prefs";

const ELEVATION = THREE.MathUtils.degToRad(35);
const BASE_YAW = Math.PI / 4;
const OUTLINE = 0.028;
const SELECT_INK = "#2A9D8F";
const CLASH_INK = "#D64545";
/** Generated placeholder chibis: a bit taller than a desk-height adult so they read at office zoom. */
const GENERATED_HEIGHT = 1.4;
const deg = THREE.MathUtils.degToRad;

type Floor = LayoutData["floors"][number];

/** A click that ended a drag (pan) is not a selection. */
const isDrag = (e: ThreeEvent<MouseEvent>) => e.delta > 5;
const pointer = (on: boolean) => () => { document.body.style.cursor = on ? "pointer" : ""; };

// ---------------------------------------------------------------- textures

const texCache = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();
function useImageTexture(url: string | null): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(() => (url ? texCache.get(url) ?? null : null));
  useEffect(() => {
    if (!url) return setTex(null);
    const hit = texCache.get(url);
    if (hit) return setTex(hit);
    let live = true;
    loader.load(url, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      texCache.set(url, t);
      if (live) setTex(t);
    }, undefined, () => live && setTex(null));
    return () => { live = false; };
  }, [url]);
  return tex;
}

function canvasTexture(c: HTMLCanvasElement, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function floorTexture(f: Floor) {
  const px = 64;
  const tiles = 1 / f.tile;
  const c = document.createElement("canvas");
  c.width = Math.round(f.width * px);
  c.height = Math.round(f.depth * px);
  const g = c.getContext("2d")!;
  const a = color(f.palette.floorA), b = color(f.palette.floorB);
  const step = px / tiles;
  for (let y = 0; y * step < c.height; y++) for (let x = 0; x * step < c.width; x++) {
    g.fillStyle = (x + y) % 2 ? b : a;
    g.fillRect(x * step, y * step, step, step);
    g.fillStyle = "rgba(255,240,220,0.06)";
    g.fillRect(x * step + 3, y * step + 3, step - 6, 3);
  }
  return canvasTexture(c);
}

function wallTexture(f: Floor, length: number) {
  const px = 64;
  const c = document.createElement("canvas");
  c.width = Math.round(length * px);
  c.height = Math.round(f.wallHeight * px);
  const g = c.getContext("2d")!;
  const H = c.height;
  const y = (m: number) => H - m * px;
  g.fillStyle = color(f.palette.wall);
  g.fillRect(0, 0, c.width, H);
  g.fillStyle = color(f.palette.wallTrim);
  g.fillRect(0, y(0.95), c.width, 0.95 * px);
  g.fillStyle = "rgba(63,48,62,0.35)";
  g.fillRect(0, y(0.97), c.width, 4);
  g.fillRect(0, y(2.2), c.width, 3);
  g.fillStyle = color(f.palette.baseboard);
  g.fillRect(0, y(0.14), c.width, 0.14 * px);
  // panel seams + rivets, like a retro office shell
  for (let x = 0.75; x < length; x += 1.5) {
    g.fillStyle = "rgba(63,48,62,0.22)";
    g.fillRect(x * px - 1.5, y(f.wallHeight), 3, (f.wallHeight - 0.97) * px);
    g.fillStyle = "rgba(189,116,108,0.55)";
    for (const hy of [2.45, 1.4]) {
      g.beginPath(); g.arc(x * px + 22, y(hy), 4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x * px - 22, y(hy), 4, 0, Math.PI * 2); g.fill();
    }
  }
  return canvasTexture(c);
}

// ---------------------------------------------------------------- camera

function CameraRig({ floor }: { floor: Floor }) {
  const { camera, size, controls } = useThree();
  const { yawStep, focus, resetN, zoomN } = useOfficeUi();
  // Build mode overlays a catalog (left), an inspector (right) and a toolbar (top): fit the room between them.
  const building = useBuilder((s) => s.active);
  const yaw = useRef(BASE_YAW);
  const goal = useRef(new THREE.Vector3(floor.width / 2, 0.6, floor.depth / 2));
  const animating = useRef(true);
  const fit = useRef(60);

  useEffect(() => {
    const span = (floor.width + floor.depth) * Math.SQRT1_2;
    const w = building ? Math.max(320, size.width - 600) : size.width;
    const h = building ? Math.max(320, size.height - 110) : size.height;
    const z = Math.min(w / (span * 1.06), h / (span * Math.sin(ELEVATION) + floor.wallHeight * Math.cos(ELEVATION) + 0.8));
    fit.current = z;
    const cam = camera as THREE.OrthographicCamera;
    cam.zoom = z;
    cam.updateProjectionMatrix();
    const ctl = controls as unknown as OrbitControlsImpl | null;
    if (ctl) { ctl.minZoom = z * 0.6; ctl.maxZoom = z * 4.5; }
    goal.current.set(floor.width / 2, 0.6, floor.depth / 2);
    animating.current = true;
  }, [resetN, size.width, size.height, floor, camera, controls, building]);

  useEffect(() => {
    if (!focus) return;
    goal.current.set(focus.x, 0.8, focus.z);
    animating.current = true;
    const cam = camera as THREE.OrthographicCamera;
    cam.zoom = Math.max(cam.zoom, fit.current * 1.8);
    cam.updateProjectionMatrix();
  }, [focus, camera]);

  useEffect(() => {
    if (!zoomN) return;
    const cam = camera as THREE.OrthographicCamera;
    cam.zoom = THREE.MathUtils.clamp(cam.zoom * (zoomN.dir > 0 ? 1.25 : 0.8), fit.current * 0.6, fit.current * 4.5);
    cam.updateProjectionMatrix();
  }, [zoomN, camera]);

  useEffect(() => {
    const ctl = controls as unknown as OrbitControlsImpl | null;
    if (!ctl) return;
    const stop = () => { animating.current = false; };
    ctl.addEventListener("start", stop);
    return () => ctl.removeEventListener("start", stop);
  }, [controls]);

  useFrame((_, dt) => {
    const ctl = controls as unknown as OrbitControlsImpl | null;
    if (!ctl) return;
    const target = BASE_YAW + yawStep * (Math.PI / 2);
    let d = target - yaw.current;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw.current += d * Math.min(1, dt * 7);
    if (animating.current) {
      ctl.target.lerp(goal.current, Math.min(1, dt * 5));
      if (ctl.target.distanceTo(goal.current) < 0.005) animating.current = false;
    }
    const t = ctl.target;
    const dist = 60;
    camera.position.set(t.x + Math.sin(yaw.current) * Math.cos(ELEVATION) * dist, t.y + Math.sin(ELEVATION) * dist, t.z + Math.cos(yaw.current) * Math.cos(ELEVATION) * dist);
    camera.lookAt(t);
  });
  return null;
}

// ---------------------------------------------------------------- room

function wallVisible(normal: [number, number], yawStep: number) {
  const yaw = BASE_YAW + yawStep * (Math.PI / 2);
  return normal[0] * Math.sin(yaw) + normal[1] * Math.cos(yaw) > 0;
}

function walls(f: Floor) {
  const T = 0.16, W = f.width, D = f.depth, H = f.wallHeight;
  return [
    { key: "back", normal: [0, 1] as [number, number], pos: [W / 2, H / 2, -T / 2], rotY: 0, length: W + 2 * T },
    { key: "left", normal: [1, 0] as [number, number], pos: [-T / 2, H / 2, D / 2], rotY: Math.PI / 2, length: D + 2 * T },
    { key: "front", normal: [0, -1] as [number, number], pos: [W / 2, H / 2, D + T / 2], rotY: Math.PI, length: W + 2 * T },
    { key: "right", normal: [-1, 0] as [number, number], pos: [W + T / 2, H / 2, D / 2], rotY: -Math.PI / 2, length: D + 2 * T },
  ];
}

const Room = memo(function Room({ floor, yawStep }: { floor: Floor; yawStep: number }) {
  const floorMat = useMemo(() => new THREE.MeshToonMaterial({ map: floorTexture(floor), gradientMap: toonRamp() }), [floor]);
  const wallDefs = useMemo(() => walls(floor).map((w) => {
    const inner = new THREE.MeshToonMaterial({ map: wallTexture(floor, w.length), gradientMap: toonRamp() });
    const plain = toonMaterial(floor.palette.wallTrim);
    // BoxGeometry face order: +x, -x, +y, -y, +z (inner), -z
    return { ...w, materials: [plain, plain, plain, plain, inner, plain] };
  }), [floor]);
  useEffect(() => () => { floorMat.map?.dispose(); floorMat.dispose(); }, [floorMat]);

  return (
    <group>
      <mesh position={[floor.width / 2, -0.16, floor.depth / 2]} material={toonMaterial("wood-dark")} receiveShadow>
        <boxGeometry args={[floor.width + 0.32, 0.32, floor.depth + 0.32]} />
        <Outlines thickness={OUTLINE * 1.4} color={INK} />
      </mesh>
      <mesh position={[floor.width / 2, 0.001, floor.depth / 2]} rotation={[-Math.PI / 2, 0, 0]} material={floorMat} receiveShadow>
        <planeGeometry args={[floor.width, floor.depth]} />
      </mesh>
      {wallDefs.map((w) => (
        <mesh key={w.key} visible={wallVisible(w.normal, yawStep)} position={w.pos as [number, number, number]} rotation={[0, w.rotY, 0]} material={w.materials} castShadow receiveShadow>
          <boxGeometry args={[w.length, floor.wallHeight, 0.16]} />
          <Outlines thickness={OUTLINE * 1.4} color={INK} />
        </mesh>
      ))}
    </group>
  );
});

function LightShafts({ floor, preset }: { floor: Floor; preset: string }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#FFE3AE", transparent: true, opacity: preset === "night-shift" ? 0 : 0.16, blending: THREE.AdditiveBlending, depthWrite: false }), [preset]);
  const shafts = useMemo(() => [
    [floor.width * 0.62, floor.depth * 0.78, 3.2, 1.3],
    [floor.width * 0.8, floor.depth * 0.66, 2.4, 1.0],
    [floor.width * 0.45, floor.depth * 0.9, 2.0, 0.8],
  ], [floor]);
  return (
    <group>
      {shafts.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x!, 0.012, z!]} rotation={[-Math.PI / 2, 0, deg(-28)]} material={mat}>
          <planeGeometry args={[w!, d!]} />
        </mesh>
      ))}
    </group>
  );
}

function Lights({ floor, preset }: { floor: Floor; preset: string }) {
  const sun = useRef<THREE.DirectionalLight>(null);
  const cx = floor.width / 2, cz = floor.depth / 2;
  const r = Math.max(floor.width, floor.depth) * 0.85;
  useEffect(() => {
    if (!sun.current) return;
    sun.current.target.position.set(cx, 0, cz);
    sun.current.target.updateMatrixWorld();
  }, [cx, cz]);
  const night = preset === "night-shift";
  return (
    <>
      <ambientLight intensity={night ? 0.55 : 1.05} color={night ? "#B9A6D6" : "#FFF0DA"} />
      <hemisphereLight args={["#FFE9C7", "#7E5F5C", night ? 0.25 : 0.55]} />
      <directionalLight
        ref={sun}
        position={[cx + 9, 14, cz + 5]}
        intensity={night ? 0.6 : 1.7}
        color={preset === "soft-morning" ? "#FFF4E0" : "#FFE3AE"}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={1}
        shadow-camera-far={60}
      />
    </>
  );
}

// ---------------------------------------------------------------- furniture

/** Outline color for a highlighted object: selected (teal) or colliding in build mode (red). */
type Highlight = string | null;

function PartMesh({ p, highlight }: { p: Part; highlight: Highlight }) {
  const isSphere = p.shape === "sphere";
  return (
    <mesh
      geometry={partGeometry(p.shape, p.size)}
      material={p.glow ? glowMaterial(p.color) : toonMaterial(p.color)}
      position={p.at}
      rotation={p.rotDeg ? [deg(p.rotDeg[0]), deg(p.rotDeg[1]), deg(p.rotDeg[2])] : undefined}
      scale={isSphere ? p.size : undefined}
      castShadow={p.castShadow}
      receiveShadow
    >
      {(p.outline || highlight) && <Outlines thickness={highlight ? OUTLINE * 1.8 : OUTLINE} color={highlight ?? INK} />}
    </mesh>
  );
}

const ProceduralAsset = memo(function ProceduralAsset({ spec, highlight }: { spec: ProceduralSpec; highlight: Highlight }) {
  return <>{spec.parts.map((p, i) => <PartMesh key={i} p={p} highlight={p.outline ? highlight : null} />)}</>;
});

const DIR = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const YAW_Q = new THREE.Quaternion();
const PARENT_Q = new THREE.Quaternion();

/** A flat image standing on its pivot (feet/base), turned toward the camera unless "fixed". */
function SpriteCard({ url, heightMeters, pivot, pixelWidth, pixelHeight, facing, tint, opacityFloor = 0.5, bodyRef, children }: {
  url: string | null; heightMeters: number; pivot: { x: number; y: number }; pixelWidth: number; pixelHeight: number;
  facing: "camera" | "billboard-y" | "fixed"; tint?: string; opacityFloor?: number; bodyRef?: React.Ref<THREE.Group>; children?: React.ReactNode;
}) {
  const card = useRef<THREE.Group>(null);
  const tex = useImageTexture(url);
  const w = heightMeters * (pixelWidth / pixelHeight);
  const geom = useMemo(() => new THREE.PlaneGeometry(w, heightMeters).translate((0.5 - pivot.x) * w, (0.5 - pivot.y) * heightMeters, 0), [w, heightMeters, pivot.x, pivot.y]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ transparent: false, alphaTest: opacityFloor, side: THREE.DoubleSide, toneMapped: false }), [opacityFloor]);
  useEffect(() => { mat.map = tex; mat.needsUpdate = true; }, [tex, mat]);
  useEffect(() => { mat.color.set(tint ?? "#ffffff"); }, [tint, mat]);
  useEffect(() => () => { geom.dispose(); mat.dispose(); }, [geom, mat]);
  useFrame(({ camera }) => {
    if (!card.current || facing === "fixed") return;
    // Upright card turned toward the camera (yaw only), so depth testing stays physically correct:
    // a desk in front hides the legs, a chair behind never covers the face. The card is stretched by
    // 1/cos(elevation) so the art keeps its proportions on screen under the fixed orthographic tilt.
    camera.getWorldDirection(DIR);
    YAW_Q.setFromAxisAngle(UP, Math.atan2(-DIR.x, -DIR.z));
    const parentQ = card.current.parent!.getWorldQuaternion(PARENT_Q).invert();
    card.current.quaternion.copy(parentQ.multiply(YAW_Q));
  });
  return (
    <group ref={card} scale={facing === "fixed" ? 1 : [1, 1 / Math.cos(ELEVATION), 1]}>
      <group ref={bodyRef}>
        {tex ? <mesh geometry={geom} material={mat} /> : (
          <mesh geometry={geom}><meshBasicMaterial color="#E6D3B3" transparent opacity={0.6} /></mesh>
        )}
      </group>
      {children}
    </group>
  );
}

function MissingAsset({ label = "asset missing" }: { label?: string }) {
  return (
    <mesh position={[0, 0.4, 0]}>
      <boxGeometry args={[0.8, 0.8, 0.8]} />
      <meshBasicMaterial color="#FF4FA3" wireframe />
      <Html center style={{ pointerEvents: "none" }}><div className="rounded bg-coral px-1 text-[10px] font-bold whitespace-nowrap text-white">{label}</div></Html>
    </mesh>
  );
}

function FootprintPlate({ size, highlight, opacity = 0.14 }: { size: [number, number]; highlight: Highlight; opacity?: number }) {
  return (
    <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={size} />
      <meshBasicMaterial color={highlight ?? INK} transparent opacity={highlight ? 0.35 : opacity} depthWrite={false} />
    </mesh>
  );
}

function SpriteProp({ spec, companyId, highlight }: { spec: SpriteSpec; companyId: string; highlight: Highlight }) {
  return (
    <>
      <FootprintPlate size={spec.footprint} highlight={highlight} />
      <SpriteCard url={fileUrl(companyId, spec.fileId)} heightMeters={spec.heightMeters} pivot={spec.pivot} pixelWidth={spec.pixelWidth} pixelHeight={spec.pixelHeight} facing={spec.facing} />
    </>
  );
}

// ---------------------------------------------------------------- GLB models

const toonFromCache = new Map<string, THREE.Material>();
/** Owner models are redrawn with the room's cel ramp so they match the procedural furniture. */
function toToon(m: THREE.Material): THREE.Material {
  const hit = toonFromCache.get(m.uuid);
  if (hit) return hit;
  const src = m as THREE.MeshStandardMaterial;
  const t = new THREE.MeshToonMaterial({
    color: src.color ?? new THREE.Color("#ffffff"), map: src.map ?? null, gradientMap: toonRamp(),
    transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest, side: src.side,
    emissive: src.emissive ?? new THREE.Color(0), emissiveMap: src.emissiveMap ?? null, emissiveIntensity: src.emissiveIntensity ?? 1,
  });
  toonFromCache.set(m.uuid, t);
  return t;
}

function GlbModel({ spec, url, highlight }: { spec: GlbSpec; url: string; highlight: Highlight }) {
  // No Draco/Meshopt decoders: the server only accepts self-contained, uncompressed GLB files.
  const gltf = useGLTF(url, false, false);
  const model = useMemo(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const meshes: { key: string; geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; matrix: THREE.Matrix4 }[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = Array.isArray(m.material) ? m.material.map((x) => (spec.toon ? toToon(x) : x)) : spec.toon ? toToon(m.material) : m.material;
      meshes.push({ key: m.uuid, geometry: m.geometry, material: mat, matrix: m.matrixWorld.clone() });
    });
    const c = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    return { meshes, offset: [-c.x, box.isEmpty() ? 0 : -box.min.y, -c.z] as [number, number, number] };
  }, [gltf, spec.toon]);
  const s = spec.scale;
  return (
    <group rotation={[0, deg(spec.yawOffsetDeg), 0]} scale={s}>
      <group position={model.offset}>
        {model.meshes.map((m) => (
          <mesh key={m.key} geometry={m.geometry} material={m.material} matrixAutoUpdate={false} matrix={m.matrix} castShadow receiveShadow>
            <Outlines thickness={(highlight ? OUTLINE * 1.8 : OUTLINE) / s} color={highlight ?? INK} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

class AssetBoundary extends Component<{ children: React.ReactNode; fallback: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function GlbProp({ spec, companyId, highlight }: { spec: GlbSpec; companyId: string; highlight: Highlight }) {
  const tr = useT();
  const url = fileUrl(companyId, spec.fileId);
  return (
    <>
      <FootprintPlate size={spec.footprint} highlight={highlight} opacity={0.08} />
      <AssetBoundary key={url} fallback={<MissingAsset label={tr("model failed to load")} />}>
        <Suspense fallback={<mesh position={[0, 0.3, 0]}><boxGeometry args={[spec.footprint[0], 0.6, spec.footprint[1]]} /><meshBasicMaterial color="#E6D3B3" transparent opacity={0.4} /></mesh>}>
          <GlbModel spec={spec} url={url} highlight={highlight} />
        </Suspense>
      </AssetBoundary>
    </>
  );
}

function AssetBody({ spec, companyId, highlight }: { spec: AssetSpec | undefined; companyId: string; highlight: Highlight }) {
  if (!spec || spec.renderer === "character2d") return <MissingAsset />;
  if (spec.renderer === "procedural") return <ProceduralAsset spec={spec} highlight={highlight} />;
  if (spec.renderer === "glb") return <GlbProp spec={spec} companyId={companyId} highlight={highlight} />;
  return <SpriteProp spec={spec} companyId={companyId} highlight={highlight} />;
}

const PlacedObject = memo(function PlacedObject({ obj, version, companyId, highlight, hidden, position, onPointerDown, onClick }: {
  obj: LayoutObject; version: OfficeAssetVersion | undefined; companyId: string; highlight: Highlight; hidden: boolean;
  position?: [number, number, number];
  onPointerDown?: (e: ThreeEvent<PointerEvent>, obj: LayoutObject) => void;
  onClick?: (e: ThreeEvent<MouseEvent>, obj: LayoutObject) => void;
}) {
  return (
    <group
      visible={!hidden}
      position={position ?? obj.position}
      quaternion={obj.rotation as unknown as THREE.Quaternion}
      scale={obj.scale}
      onPointerDown={onPointerDown && ((e) => { if (!hidden) onPointerDown(e, obj); })}
      onClick={onClick && ((e) => { if (!hidden) onClick(e, obj); })}
      onPointerOver={pointer(true)}
      onPointerOut={pointer(false)}
      userData={{ objectId: obj.id }}
    >
      <AssetBody spec={version?.spec} companyId={companyId} highlight={highlight} />
    </group>
  );
});

// ---------------------------------------------------------------- characters

const chibiCache = new Map<string, string>();
function chibiUrl(agent: OfficeAgent) {
  const key = `${agent.id}:${agent.department?.name ?? ""}`;
  let u = chibiCache.get(key);
  if (!u) {
    u = drawChibi(agent.id, agent.department?.name ?? null).toDataURL("image/png");
    chibiCache.set(key, u);
  }
  return u;
}

function Character({ agent, goal, grid, revision, behavior, selected, office, companyId, reducedMotion, building }: {
  agent: OfficeAgent; goal: Goal; grid: NavGrid | null; revision: number; behavior: Behavior; selected: boolean;
  office: OfficeData; companyId: string; reducedMotion: boolean; building: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const select = useOfficeUi((s) => s.select);
  const [hover, setHover] = useState(false);
  const phase = useMemo(() => seeded(agent.id)() * Math.PI * 2, [agent.id]);
  const reaction = useRef({ celebrateAt: -1, shakeAt: -1 });
  const clock = useThree((s) => s.clock);
  // First render places the agent at its goal; later goal changes walk there along the nav grid.
  const initial = useRef<[number, number, number]>([goal.x, 0, goal.z]).current;
  const walk = useRef<{ path: Point2[]; d: number } | null>(null);
  const [walkingTo, setWalkingTo] = useState<GoalKind | null>(null);
  const [blocked, setBlocked] = useState(false);
  const goalKey = `${goal.x.toFixed(3)}:${goal.z.toFixed(3)}`;
  const mounted = useRef(false);

  useEffect(() => {
    const g = root.current;
    if (!g) return;
    agentRoots.set(agent.name, g);
    return () => { if (agentRoots.get(agent.name) === g) agentRoots.delete(agent.name); };
  }, [agent.name]);
  useEffect(() => { if (behavior.celebrate) reaction.current.celebrateAt = clock.elapsedTime; }, [behavior.celebrate, clock]);
  useEffect(() => { if (behavior.shake) reaction.current.shakeAt = clock.elapsedTime; }, [behavior.shake, clock]);

  useEffect(() => {
    const g = root.current;
    if (!g) return;
    const from = { x: g.position.x, z: g.position.z };
    const r = routeTo(grid, from, goal);
    setBlocked(r.blocked);
    if (!mounted.current || reducedMotion) {
      mounted.current = true;
      const end = r.path[r.path.length - 1]!;
      g.position.set(end.x, 0, end.z);
      walk.current = null;
      setWalkingTo(null);
      return;
    }
    if (Math.hypot(goal.x - from.x, goal.z - from.z) < 0.02 && !r.blocked) return;
    walk.current = { path: r.path, d: 0 };
    setWalkingTo(goal.kind);
    // Route again when the goal or the published layout changes; the goal object itself is rebuilt each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalKey, revision, grid]);

  const charVersion = agent.characterVersionId ? office.assets[agent.characterVersionId] : undefined;
  const spec = charVersion?.spec.renderer === "character2d" ? charVersion.spec : null;
  const url = spec ? fileUrl(companyId, spec.fileId) : chibiUrl(agent);
  const height = spec?.heightMeters ?? GENERATED_HEIGHT;
  const pivot = spec?.pivot ?? { x: 0.5, y: 0.02 };
  const pw = spec?.pixelWidth ?? CHIBI_W;
  const ph = spec?.pixelHeight ?? CHIBI_H;
  const dim = building || behavior.anim === "paused" || behavior.anim === "draft" || behavior.anim === "stopped";

  useFrame(({ clock: c }, dt) => {
    const g = root.current, b = body.current;
    if (!g || !b) return;
    const t = c.elapsedTime + phase;
    let moving = false;
    const w = walk.current;
    if (w) {
      w.d += Math.min(dt, 0.1) * NAV.walkSpeed;
      const p = along(w.path, w.d);
      g.position.x = p.x;
      g.position.z = p.z;
      if (p.done) { walk.current = null; setWalkingTo(null); } else moving = true;
    }
    let y = 0, sy = 1, sx = 1, rz = 0, x = 0;
    if (!reducedMotion) {
      if (moving) {
        y = 0.05 * Math.abs(Math.sin(t * 9));
        rz = 0.06 * Math.sin(t * 9);
      } else {
        switch (behavior.anim) {
          case "idle": case "queued": sy = 1 + 0.018 * Math.sin(t * 2.1); sx = 1 - 0.008 * Math.sin(t * 2.1); break;
          case "work": y = 0.025 * Math.abs(Math.sin(t * 7)); break;
          case "think": rz = 0.07 * Math.sin(t * 1.4); sy = 1 + 0.01 * Math.sin(t * 2); break;
          case "wait": case "human": y = 0.012 * Math.sin(t * 1.3); break;
          default: break;
        }
      }
      const since = c.elapsedTime - reaction.current.celebrateAt;
      if (reaction.current.celebrateAt >= 0 && since < 1.4) y += 0.28 * Math.abs(Math.sin(since * Math.PI * 2.2)) * (1 - since / 1.4);
      const shook = c.elapsedTime - reaction.current.shakeAt;
      if (reaction.current.shakeAt >= 0 && shook < 0.7) x = 0.04 * Math.sin(shook * 60) * (1 - shook / 0.7);
    }
    b.position.set(x, y, 0);
    b.scale.set(sx, sy, 1);
    b.rotation.z = rz;
  });

  const showLabel = !building && (hover || selected);
  const anchor = useRef<THREE.Object3D>(null);
  const put = useOverlay((s) => s.put);
  useEffect(() => {
    const o = anchor.current;
    if (o) bubbleAnchors.set(agent.id, o);
    return () => { bubbleAnchors.delete(agent.id); useOverlay.getState().remove(agent.id); };
  }, [agent.id]);
  useEffect(() => {
    put({
      agentId: agent.id, name: agent.name, role: agent.role, showLabel, missingSeat: goal.missingSeat, blocked, walkingTo, dimmed: building,
      behavior: { anim: behavior.anim, icon: behavior.icon, label: behavior.label, state: behavior.state, tone: behavior.tone },
    });
  });
  return (
    <group ref={root} position={initial}>
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.32, 0.2, 1]}>
        <circleGeometry args={[1, 24]} />
        <meshBasicMaterial color={INK} transparent opacity={0.28} depthWrite={false} />
      </mesh>
      {selected && !building && (
        <mesh position={[0, 0.014, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 0.62, 1]}>
          <ringGeometry args={[0.42, 0.5, 32]} />
          <meshBasicMaterial color={SELECT_INK} depthWrite={false} />
        </mesh>
      )}
      <SpriteCard url={url} heightMeters={height} pivot={pivot} pixelWidth={pw} pixelHeight={ph} facing="billboard-y" tint={dim ? "#B7ADB3" : undefined} bodyRef={body}>
        {!building && (
          <mesh
            position={[(0.5 - pivot.x) * height * (pw / ph), height / 2, 0.01]}
            onClick={(e) => { if (isDrag(e)) return; e.stopPropagation(); select({ type: "agent", id: agent.id }); }}
            onPointerOver={() => { setHover(true); pointer(true)(); }}
            onPointerOut={() => { setHover(false); pointer(false)(); }}
          >
            <planeGeometry args={[height * (pw / ph) * 0.7, height * 0.95]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
        <object3D ref={anchor} position={[0, height + 0.08, 0]} />
      </SpriteCard>
    </group>
  );
}

// ---------------------------------------------------------------- build mode

const FLOOR_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const RAY = new THREE.Raycaster();
const NDC = new THREE.Vector2();
const HIT = new THREE.Vector3();

/** Client coordinates → floor point (y = 0), independent of what the pointer is over. */
function useFloorPoint() {
  const { camera, gl } = useThree();
  return (clientX: number, clientY: number): { x: number; z: number } | null => {
    const r = gl.domElement.getBoundingClientRect();
    NDC.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    RAY.setFromCamera(NDC, camera);
    return RAY.ray.intersectPlane(FLOOR_PLANE, HIT) ? { x: HIT.x, z: HIT.z } : null;
  };
}

const clampTo = (f: Floor, p: { x: number; z: number }) => ({ x: THREE.MathUtils.clamp(p.x, 0, f.width), z: THREE.MathUtils.clamp(p.z, 0, f.depth) });

function FloorGrid({ floor, step }: { floor: Floor; step: number }) {
  const geom = useMemo(() => {
    const s = step || 0.5;
    const pts: number[] = [];
    for (let x = 0; x <= floor.width + 1e-6; x += s) pts.push(x, 0.02, 0, x, 0.02, floor.depth);
    for (let z = 0; z <= floor.depth + 1e-6; z += s) pts.push(0, 0.02, z, floor.width, 0.02, z);
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  }, [floor.width, floor.depth, step]);
  useEffect(() => () => geom.dispose(), [geom]);
  return (
    <lineSegments geometry={geom} raycast={() => null}>
      <lineBasicMaterial color={INK} transparent opacity={0.18} />
    </lineSegments>
  );
}

function Ghost({ floor, version, companyId, snap }: { floor: Floor; version: OfficeAssetVersion; companyId: string; snap: number }) {
  const ref = useRef<THREE.Group>(null);
  const floorPoint = useFloorPoint();
  const { gl } = useThree();
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = floorPoint(e.clientX, e.clientY);
      if (!p || !ref.current) return;
      const c = clampTo(floor, p);
      ref.current.position.set(snapTo(c.x, snap), 0, snapTo(c.z, snap));
      ref.current.visible = true;
    };
    gl.domElement.addEventListener("pointermove", move);
    return () => gl.domElement.removeEventListener("pointermove", move);
  }, [gl, floorPoint, floor, snap]);
  const fp = version.spec.renderer === "character2d" ? ([0.6, 0.6] as [number, number]) : version.spec.footprint;
  return (
    <group ref={ref} visible={false}>
      <group raycast={() => null}>
        <AssetBody spec={version.spec} companyId={companyId} highlight={SELECT_INK} />
      </group>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={fp} />
        <meshBasicMaterial color={SELECT_INK} transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}

function BuildLayer({ office, companyId, versions, hidden, floor }: {
  office: OfficeData; companyId: string; versions: Record<string, OfficeAssetVersion>; hidden: Set<string>; floor: Floor;
}) {
  const tr = useT();
  const b = useBuilder();
  const data = b.data!;
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null;
  const floorPoint = useFloorPoint();
  const versionMap = useMemo<Versions>(() => new Map(Object.entries(versions)), [versions]);
  const { colliding } = useMemo(() => draftProblems(data, versionMap, office.agents), [data, versionMap, office.agents]);
  const drag = useRef<{ id: string; dx: number; dz: number; start: { x: number; z: number }; moved: boolean } | null>(null);

  const startDrag = (e: ThreeEvent<PointerEvent>, obj: LayoutObject) => {
    if (b.placing || e.button !== 0) return;
    e.stopPropagation();
    b.select(obj.id);
    const p = floorPoint(e.nativeEvent.clientX, e.nativeEvent.clientY);
    if (!p) return;
    drag.current = { id: obj.id, dx: obj.position[0] - p.x, dz: obj.position[2] - p.z, start: { x: obj.position[0], z: obj.position[2] }, moved: false };
    if (controls) controls.enabled = false;
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      const q = d && floorPoint(ev.clientX, ev.clientY);
      if (!d || !q) return;
      const snap = useBuilder.getState().snap;
      const c = clampTo(floor, { x: q.x + d.dx, z: q.z + d.dz });
      const to = { x: snapTo(c.x, snap), z: snapTo(c.z, snap) };
      if (Math.hypot(to.x - d.start.x, to.z - d.start.z) > 0.01) d.moved = true;
      useBuilder.getState().setPreview({ id: d.id, ...to });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (controls) controls.enabled = true;
      const d = drag.current;
      drag.current = null;
      const s = useBuilder.getState();
      if (d?.moved && s.preview?.id === d.id && s.data) s.commit(moveObject(s.data, d.id, s.preview));
      s.setPreview(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Place on the floor under the cursor, not on whatever mesh the ray hit first.
  const placeAt = (ev: MouseEvent) => {
    const s = useBuilder.getState();
    const pt = floorPoint(ev.clientX, ev.clientY);
    if (!s.placing || !s.data || !pt) return;
    const c = clampTo(floor, pt);
    const r = addObject(s.data, versionMap, s.placing, { x: snapTo(c.x, s.snap), z: snapTo(c.z, s.snap) });
    s.commit(r.data, ev.shiftKey ? undefined : r.id);
    if (!ev.shiftKey) s.select(r.id);
  };

  const placingVersion = b.placing ? versions[b.placing] : undefined;
  const [sx, , sz] = data.spawn.position;
  return (
    <>
      <FloorGrid floor={floor} step={b.snap} />
      <mesh
        position={[floor.width / 2, 0.005, floor.depth / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(e) => { if (isDrag(e)) return; e.stopPropagation(); if (b.placing) placeAt(e.nativeEvent); else b.select(null); }}
      >
        <planeGeometry args={[floor.width + 6, floor.depth + 6]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {data.objects.map((o) => {
        const pv = b.preview?.id === o.id ? b.preview : null;
        const hl = b.selectedId === o.id ? SELECT_INK : colliding.has(o.id) ? CLASH_INK : null;
        return (
          <PlacedObject key={o.id} obj={o} version={versions[o.assetVersionId]} companyId={companyId} highlight={hl} hidden={hidden.has(o.id) && b.selectedId !== o.id}
            position={pv ? [pv.x, o.position[1], pv.z] : undefined} onPointerDown={startDrag}
            onClick={(e) => { if (isDrag(e)) return; e.stopPropagation(); if (b.placing) placeAt(e.nativeEvent); }} />
        );
      })}
      <group position={[sx, 0.03, sz]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[0.22, 0.32, 32]} />
          <meshBasicMaterial color={SELECT_INK} />
        </mesh>
        <Html center position={[0, 0.25, 0]} style={{ pointerEvents: "none" }}><div className="rounded bg-teal px-1 text-[10px] font-bold whitespace-nowrap text-white">{tr("entrance")}</div></Html>
      </group>
      {placingVersion && <Ghost floor={floor} version={placingVersion} companyId={companyId} snap={b.snap} />}
    </>
  );
}

// ---------------------------------------------------------------- bubble overlay

const OV = new THREE.Vector3();
/** Moves each DOM bubble to its character's projected head point; nearer characters draw on top. */
function OverlaySync() {
  const { camera, size } = useThree();
  useFrame(() => {
    for (const [id, el] of bubbleElements) {
      const a = bubbleAnchors.get(id);
      if (!a) { el.style.visibility = "hidden"; continue; }
      a.getWorldPosition(OV).project(camera);
      const x = ((OV.x + 1) / 2) * size.width, y = ((1 - OV.y) / 2) * size.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.zIndex = String(Math.round((1 - OV.z) * 1000));
      el.style.visibility = OV.z < 1 ? "visible" : "hidden";
    }
  });
  return null;
}

// ---------------------------------------------------------------- e2e probe

/** Character roots by agent name; read only by the e2e probe. */
const agentRoots = new Map<string, THREE.Object3D>();
const PROBE_V = new THREE.Vector3();

/**
 * Test-only, read-only hook for Playwright (built only when NEXT_PUBLIC_E2E=1): projects world
 * points to page coordinates and reports where characters stand. It never changes any state.
 */
function E2eProbe() {
  const { camera, gl } = useThree();
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E !== "1") return;
    const w = window as unknown as { __office?: unknown };
    w.__office = {
      project: (x: number, y: number, z: number) => {
        PROBE_V.set(x, y, z).project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return { x: r.left + ((PROBE_V.x + 1) / 2) * r.width, y: r.top + ((1 - PROBE_V.y) / 2) * r.height };
      },
      agent: (name: string) => {
        const o = agentRoots.get(name);
        return o ? { x: o.position.x, z: o.position.z } : null;
      },
    };
    return () => { delete w.__office; };
  }, [camera, gl]);
  return null;
}

// ---------------------------------------------------------------- scene

export interface OfficeSceneProps {
  office: OfficeData;
  companyId: string;
  events: DomainEvent[];
}

function wallObjectsHidden(data: LayoutData, floor: Floor, yawStep: number): Set<string> {
  const hidden = new Set<string>();
  const near = 0.35;
  for (const o of data.objects) {
    const [x, , z] = o.position;
    if (z < near && !wallVisible([0, 1], yawStep)) hidden.add(o.id);
    if (x < near && !wallVisible([1, 0], yawStep)) hidden.add(o.id);
    if (z > floor.depth - near && !wallVisible([0, -1], yawStep)) hidden.add(o.id);
    if (x > floor.width - near && !wallVisible([-1, 0], yawStep)) hidden.add(o.id);
  }
  return hidden;
}

function SceneContent({ office, companyId, events }: OfficeSceneProps) {
  const { selected, yawStep, reducedMotion } = useOfficeUi();
  const building = useBuilder((s) => s.active && !!s.data);
  const draft = useBuilder((s) => s.data);
  const extra = useBuilder((s) => s.extraAssets);
  const published = office.layout.data;
  const data = building && draft ? draft : published;
  const floor = data.floors[0]!;
  const versions = useMemo(() => (building ? { ...extra, ...office.assets } : office.assets), [building, extra, office.assets]);
  const hidden = useMemo(() => wallObjectsHidden(data, floor, yawStep), [data, floor, yawStep]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const behaviors = useMemo(
    () => new Map(office.agents.map((a) => [a.id, agentBehavior(a, office.company.controlState, events, now)])),
    [office.agents, office.company.controlState, events, now],
  );
  // Agents always follow the published office: a draft never moves anyone.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const grid = useMemo(() => navGridFor(office), [office.layout.id, office.layout.revision]);
  const goals = useMemo(() => planGoals(office, behaviors), [office, behaviors]);

  return (
    <>
      <CameraRig floor={floor} />
      <E2eProbe />
      <OverlaySync />
      <Lights floor={floor} preset={data.lightPreset} />
      <Room floor={floor} yawStep={yawStep} />
      <LightShafts floor={floor} preset={data.lightPreset} />
      {building ? (
        <BuildLayer office={office} companyId={companyId} versions={versions} hidden={hidden} floor={floor} />
      ) : (
        published.objects.map((o) => (
          <PlacedObject key={o.id} obj={o} version={office.assets[o.assetVersionId]} companyId={companyId}
            highlight={selected?.type === "object" && selected.id === o.id ? SELECT_INK : null} hidden={hidden.has(o.id)}
            onClick={selectObject} />
        ))
      )}
      {office.agents.map((a) => (
        <Character key={a.id} agent={a} goal={goals.get(a.id)!} grid={grid} revision={office.layout.revision} behavior={behaviors.get(a.id)!}
          selected={selected?.type === "agent" && selected.id === a.id} office={office} companyId={companyId} reducedMotion={reducedMotion} building={building} />
      ))}
    </>
  );
}

function selectObject(e: ThreeEvent<MouseEvent>, obj: LayoutObject) {
  if (isDrag(e)) return;
  e.stopPropagation();
  useOfficeUi.getState().select({ type: "object", id: obj.id });
}

export default function OfficeScene(props: OfficeSceneProps) {
  const tr = useT();
  const select = useOfficeUi((s) => s.select);
  return (
    <Canvas
      orthographic
      shadows="percentage"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      camera={{ position: [40, 30, 40], zoom: 50, near: 0.1, far: 400 }}
      onPointerMissed={() => { if (!useBuilder.getState().active) select(null); }}
      aria-label={tr("Live office scene")}
    >
      <OrbitControls
        makeDefault
        enableRotate={false}
        enableDamping={false}
        screenSpacePanning
        zoomToCursor
        mouseButtons={{ LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
        touches={{ ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }}
      />
      <SceneContent {...props} />
    </Canvas>
  );
}
