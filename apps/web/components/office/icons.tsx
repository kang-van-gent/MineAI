"use client";
import {
  Ban, Brain, CircleX, Ellipsis, Hand, Hourglass, Keyboard, OctagonX, Pause, PencilLine, WifiOff, type LucideIcon,
} from "lucide-react";
import type { AssetSpec } from "@aicos/contracts";
import type { Msg } from "@/lib/i18n";
import type { IconKey } from "@/lib/office-behavior";

/** lucide icons for the behaviour keys produced by lib/office-behavior.ts. */
export const BEHAVIOR_ICONS: Record<Exclude<IconKey, null>, LucideIcon> = {
  stop: OctagonX,
  pause: Pause,
  draft: PencilLine,
  human: Hand,
  error: CircleX,
  tool: Keyboard,
  think: Brain,
  queued: Ellipsis,
  quota: Hourglass,
  offline: WifiOff,
};

export const BlockedIcon = Ban;

export function BehaviorIcon({ icon, className = "size-3" }: { icon: IconKey; className?: string }) {
  if (!icon) return null;
  const I = BEHAVIOR_ICONS[icon];
  return <I className={className} strokeWidth={2.75} aria-hidden data-icon={icon} />;
}

/** What an asset version is drawn with. */
export const RENDERER_LABEL = {
  procedural: "toon geometry", sprite2d: "2D image", glb: "3D model", character2d: "character",
} as const satisfies Record<AssetSpec["renderer"], Msg>;
