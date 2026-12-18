"use client";
import type * as THREE from "three";
import { create } from "zustand";
import type { Behavior } from "@/lib/office-behavior";
import type { GoalKind } from "./walk";

/**
 * Character bubbles live in one DOM layer over the canvas (instead of one React root per
 * character): characters publish what to show and a 3D anchor; a single frame loop inside the
 * canvas moves each bubble element to its projected anchor.
 */
export interface BubbleState {
  agentId: string;
  name: string;
  role: string;
  behavior: Pick<Behavior, "anim" | "icon" | "label" | "state" | "tone">;
  showLabel: boolean;
  missingSeat: boolean;
  blocked: boolean;
  walkingTo: GoalKind | null;
  dimmed: boolean;
}

interface Overlay {
  bubbles: Record<string, BubbleState>;
  put: (b: BubbleState) => void;
  remove: (agentId: string) => void;
}

const same = (a: BubbleState | undefined, b: BubbleState) =>
  !!a && a.name === b.name && a.role === b.role && a.showLabel === b.showLabel && a.missingSeat === b.missingSeat && a.blocked === b.blocked &&
  a.walkingTo === b.walkingTo && a.dimmed === b.dimmed && a.behavior.anim === b.behavior.anim && a.behavior.icon === b.behavior.icon &&
  a.behavior.label === b.behavior.label && a.behavior.state === b.behavior.state && a.behavior.tone === b.behavior.tone;

export const useOverlay = create<Overlay>((set, get) => ({
  bubbles: {},
  put: (b) => { if (!same(get().bubbles[b.agentId], b)) set((s) => ({ bubbles: { ...s.bubbles, [b.agentId]: b } })); },
  remove: (agentId) => set((s) => {
    const { [agentId]: _gone, ...rest } = s.bubbles;
    return { bubbles: rest };
  }),
}));

/** agentId → 3D point above the head (inside the canvas tree). */
export const bubbleAnchors = new Map<string, THREE.Object3D>();
/** agentId → bubble element (inside the DOM overlay). */
export const bubbleElements = new Map<string, HTMLElement>();
