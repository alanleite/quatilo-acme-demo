const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isName = (value: unknown) => typeof value === "string" && value !== "";
const isSafeName = (value: unknown) =>
  typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
const isCount = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const isPositive = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

function exactKeys(
  value: Readonly<Record<string, unknown>>,
  keys: readonly string[],
  where: string,
): string[] {
  const extra = Object.keys(value).filter((key) => !keys.includes(key));
  const missing = keys.filter((key) => !(key in value));
  return [
    ...extra.map((key) => `${where}: unknown key ${key}`),
    ...missing.map((key) => `${where}: missing ${key}`),
  ];
}

function metric(value: unknown, where: string, protection: boolean): string[] {
  if (!isRecord(value)) return [`${where}: not an object`];
  const keys = ["name", "minimumSample", "anomalyRules"];
  const problems = exactKeys(
    value,
    protection ? [...keys, "worseWhen", "absoluteLimit"] : keys,
    where,
  );
  if (!isName(value.name)) problems.push(`${where}: empty name`);
  if (!isCount(value.minimumSample))
    problems.push(`${where}: minimumSample is not a nonnegative integer`);
  const rules = value.anomalyRules;
  if (
    !Array.isArray(rules) ||
    !rules.every(isName) ||
    new Set(rules).size !== rules.length
  )
    problems.push(`${where}: anomalyRules are not unique names`);
  if (protection) {
    if (value.worseWhen !== "higher" && value.worseWhen !== "lower")
      problems.push(`${where}: worseWhen is not higher or lower`);
    const limit = value.absoluteLimit;
    if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0)
      problems.push(`${where}: absoluteLimit is not finite and nonnegative`);
  }
  return problems;
}

export function rolloutProblems(value: unknown): string[] {
  if (!isRecord(value)) return ["not an object"];
  const days = "minimumWindowDays" in value || "checkEveryHours" in value;
  const window = days
    ? ["minimumWindowDays", "checkEveryHours"]
    : ["minimumWindowMinutes", "checkEveryMinutes"];
  const problems = exactKeys(
    value,
    [
      "version",
      "area",
      "service",
      "environment",
      "flag",
      "experiment",
      "productMetric",
      "protectionMetrics",
      ...window,
      "decisionCriteria",
      "irreversibleEffects",
    ],
    "rollout",
  );
  if (value.version !== 1) problems.push("version is not 1");
  if (!isSafeName(value.area)) problems.push("area is not a safe name");
  if (!isSafeName(value.service)) problems.push("service is not a safe name");
  if (!isName(value.environment)) problems.push("empty environment");
  if (!isName(value.flag)) problems.push("empty flag");
  for (const key of window)
    if (!isPositive(value[key])) problems.push(`${key} is not positive`);
  if (!isName(value.decisionCriteria)) problems.push("empty decisionCriteria");

  const experiment = value.experiment;
  if (!isRecord(experiment)) problems.push("experiment: not an object");
  else {
    problems.push(
      ...exactKeys(
        experiment,
        ["name", "variants", "allocations", "treatment"],
        "experiment",
      ),
    );
    const { variants, allocations } = experiment;
    if (!isName(experiment.name)) problems.push("experiment: empty name");
    if (
      !Array.isArray(variants) ||
      variants.length !== 2 ||
      !variants.every(isName) ||
      variants[0] === variants[1]
    )
      problems.push("experiment: variants are not two distinct names");
    else if (experiment.treatment !== variants[1])
      problems.push("experiment: treatment is not the second variant");
    if (
      !Array.isArray(allocations) ||
      allocations.length !== 2 ||
      !allocations.every(
        (share) => isPositive(share) && (share as number) < 100,
      ) ||
      (allocations[0] as number) + (allocations[1] as number) !== 100
    )
      problems.push("experiment: allocations do not split 100");
  }

  problems.push(...metric(value.productMetric, "productMetric", false));
  const protections = value.protectionMetrics;
  if (!Array.isArray(protections) || protections.length === 0)
    problems.push("protectionMetrics: empty");
  else
    protections.forEach((item, index) => {
      problems.push(...metric(item, `protectionMetrics[${index}]`, true));
    });
  const names = [
    value.productMetric,
    ...(Array.isArray(protections) ? protections : []),
  ].map((item) => (isRecord(item) ? item.name : undefined));
  if (new Set(names).size !== names.length)
    problems.push("metric names are not unique");

  const effects = value.irreversibleEffects;
  if (!Array.isArray(effects)) problems.push("irreversibleEffects: not a list");
  else
    effects.forEach((effect, index) => {
      const where = `irreversibleEffects[${index}]`;
      if (!isRecord(effect)) problems.push(`${where}: not an object`);
      else {
        problems.push(
          ...exactKeys(effect, ["description", "responsible"], where),
        );
        if (!isName(effect.description) || !isName(effect.responsible))
          problems.push(`${where}: empty description or responsible`);
      }
    });
  return problems;
}
