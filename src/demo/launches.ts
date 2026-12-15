import type { LaunchView } from "../domain/api.ts";
import { execution } from "./executions.ts";
import type { SeedEvent } from "./world.ts";

export const demoLaunchIds = [
  "1a100000-0000-4000-8000-000000000001",
  "1a200000-0000-4000-8000-000000000002",
  "1a300000-0000-4000-8000-000000000003",
] as const;

export function demoLaunches(now: number): LaunchView[] {
  const base: LaunchView = {
    launch: demoLaunchIds[0],
    execution: execution.id,
    stage: "held",
    area: "Checkout",
    service: "web",
    environment: "staging",
    reason: null,
    exposedAt: new Date(now - 900_000).toISOString(),
    nextCheckAt: null,
    windowEnd: new Date(now + 900_000).toISOString(),
    pending: {
      id: "1a110000-0000-4000-8000-000000000001",
      kind: "evidence",
      reason: "Not enough samples at the last check.",
      actions: ["recheck", "disable"],
    },
    canDecide: false,
    decisionPending: false,
    decisionRejection: null,
    readings: [
      {
        metric: "errors",
        variant: "B",
        minimumSample: 50,
        anomalyRules: [],
        worseWhen: "higher",
        limit: 0.02,
        value: null,
        sampleCount: 12,
        observedAt: new Date(now - 180_000).toISOString(),
        problem: null,
      },
    ],
    effects: [
      { effect: "configure", outcome: "confirmed" },
      { effect: "target", outcome: "confirmed" },
    ],
  };
  return [
    {
      ...base,
      comparison: {
        status: "unavailable",
        reason: "unavailable",
        experiment: "checkout-v2",
        metric: "orders",
        windowStart: new Date(now - 900_000).toISOString(),
        windowEnd: new Date(now + 900_000).toISOString(),
        criteria: "Review finished checkouts after the minimum window.",
      },
    },
    {
      ...base,
      launch: demoLaunchIds[1],
      stage: "queued",
      reason: "Waiting for the area to be free.",
      exposedAt: null,
      windowEnd: null,
      pending: null,
      readings: [],
      effects: [],
    },
    {
      ...base,
      launch: demoLaunchIds[2],
      stage: "awaiting-comparison",
      area: "Payment",
      service: "api",
      exposedAt: new Date(now - 3_900_000).toISOString(),
      windowEnd: new Date(now - 300_000).toISOString(),
      pending: {
        id: "1a310000-0000-4000-8000-000000000003",
        kind: "comparison",
        reason: "The minimum window ended. Decide on the exposure.",
        actions: ["promote", "disable", "recheck"],
      },
      comparison: {
        status: "ready",
        experiment: "payment-step-v2",
        metric: "orders",
        windowStart: new Date(now - 3_900_000).toISOString(),
        windowEnd: new Date(now - 300_000).toISOString(),
        criteria: "Review orders in both groups.",
        groups: [
          { variant: "current-flow", value: 0, sampleCount: 100 },
          { variant: "new-flow", value: 0.04, sampleCount: 120 },
        ],
        difference: 0.04,
        observedAt: new Date(now - 180_000).toISOString(),
      },
      readings: [],
    },
  ];
}

export function demoLaunchProgress(
  artifact: string,
  time: string,
  {
    launch,
    execution,
    stage,
    area,
    service,
    environment,
    reason,
    exposedAt,
    nextCheckAt,
    windowEnd,
    pending,
  }: LaunchView,
): SeedEvent {
  return {
    artifact,
    time,
    type: "launch.progress-changed",
    fields: {
      launch,
      execution,
      stage,
      area,
      service,
      environment,
      reason,
      exposedAt,
      nextCheckAt,
      windowEnd,
      pending,
    },
  };
}
