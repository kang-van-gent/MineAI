import { AdapterType } from "@aicos/contracts";
import { DisabledRuntimeAdapter } from "./disabled";
import { MockRuntimeAdapter, type MockProfileConfig } from "./mock";
import type { RuntimeAdapter, RuntimeProfileLike } from "./types";

export interface RuntimeEnv {
  runtimeMode: string; // "mock" in dev/CI
  paidRuntimeEnabled: boolean;
}

export function runtimeEnvFromProcess(): RuntimeEnv {
  return { runtimeMode: process.env.RUNTIME_MODE ?? "mock", paidRuntimeEnabled: process.env.PAID_RUNTIME_ENABLED === "true" };
}

export function createAdapter(profile: RuntimeProfileLike, env: RuntimeEnv): RuntimeAdapter {
  const type = profile.adapterType as AdapterType;
  if (!AdapterType.includes(type)) return new DisabledRuntimeAdapter("mock", `unknown adapter type ${profile.adapterType}`);
  if (type === "mock") return new MockRuntimeAdapter((profile.config ?? {}) as MockProfileConfig);
  if (env.runtimeMode === "mock") return new DisabledRuntimeAdapter(type, "RUNTIME_MODE=mock: only the mock adapter may execute");
  if (!env.paidRuntimeEnabled && type !== "local_model" && type !== "script_worker")
    return new DisabledRuntimeAdapter(type, "PAID_RUNTIME_ENABLED=false");
  return new DisabledRuntimeAdapter(type, `${type} adapter not implemented yet (Milestone C requires provider policy/plan verification first)`);
}
