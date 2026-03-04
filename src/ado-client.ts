import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

type WiqlResponse = {
  workItems: { id: number }[];
};

type WorkItemResponse = {
  id: number;
  fields: Record<string, unknown>;
};

export type AdoConfig = {
  org: string;
  project: string;
  pat: string;
  apiVersion: string;
  defaultTeamName?: string;
};

export type WorkItem = {
  id: number;
  title: string;
  state: string;
  assignedTo: string;
  type: string;
  iterationPath: string;
};

export type WorkItemDetail = WorkItem & {
  areaPath?: string;
  tags?: string;
  priority?: string | number;
  severity?: string;
  dueDate?: string;
  descriptionHtml?: string;
  descriptionText?: string;
};

export type TaskQueryOptions = {
  iterationPath?: string;
  useCurrentIterationMacro?: boolean;
  teamName?: string;
};

const taskFields = [
  "System.Id",
  "System.Title",
  "System.State",
  "System.AssignedTo",
  "System.WorkItemType",
  "System.IterationPath",
];

const detailFields = [
  ...taskFields,
  "System.AreaPath",
  "System.Tags",
  "Microsoft.VSTS.Common.Priority",
  "Microsoft.VSTS.Common.Severity",
  "Microsoft.VSTS.Scheduling.DueDate",
  "System.Description",
];

export function loadConfig(): AdoConfig {
  const org = requiredEnv(["ORG_NAME", "ADO_ORG", "ADO_ORGANIZATION"]);
  const project = requiredEnv(["ADO_PROJECT", "PROJECT_NAME"]);
  const pat = requiredEnv(["ADO_PAT", "AZDO_PAT", "Jeff_PAT"]);
  const defaultTeamName = firstEnv(["ADO_TEAM", "TEAM_NAME"]);
  const apiVersion = process.env.ADO_API_VERSION || "7.0";

  if (!process.env.ADO_PAT && !process.env.AZDO_PAT && process.env.Jeff_PAT) {
    console.warn(
      "Using legacy env var Jeff_PAT. Prefer ADO_PAT for shared project setup."
    );
  }

  return {
    org,
    project,
    pat,
    apiVersion,
    defaultTeamName,
  };
}

export async function getAssignedTasks(
  config: AdoConfig,
  options: TaskQueryOptions = {}
): Promise<WorkItem[]> {
  const whereParts = [
    `[System.TeamProject] = '${wiqlEscape(config.project)}'`,
    "[System.WorkItemType] = 'Task'",
    "[System.AssignedTo] = @Me",
    "[System.State] <> 'Closed'",
  ];

  if (options.iterationPath) {
    whereParts.push(
      `[System.IterationPath] UNDER '${wiqlEscape(options.iterationPath)}'`
    );
  } else if (options.useCurrentIterationMacro) {
    whereParts.push(
      getCurrentIterationClause(config.project, options.teamName)
    );
  }

  const wiqlQuery = `
SELECT [System.Id], [System.Title], [System.State], [System.AssignedTo], [System.WorkItemType], [System.IterationPath], [System.ChangedDate]
FROM workitems
WHERE ${whereParts.join("\n  AND ")}
ORDER BY [System.ChangedDate] DESC`;

  const wiqlUrl = `https://dev.azure.com/${encodeURIComponent(
    config.org
  )}/${encodeURIComponent(config.project)}/_apis/wit/wiql?api-version=${
    config.apiVersion
  }`;

  const wiqlResponse = await fetchJson<WiqlResponse>(wiqlUrl, {
    method: "POST",
    headers: {
      ...authHeaders(config.pat),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: wiqlQuery }),
  });

  const ids = wiqlResponse.workItems?.map((workItem) => workItem.id) ?? [];
  if (!ids.length) {
    return [];
  }

  const itemsUrl = `https://dev.azure.com/${encodeURIComponent(
    config.org
  )}/_apis/wit/workitems?ids=${ids.join(",")}&api-version=${
    config.apiVersion
  }&fields=${encodeURIComponent(taskFields.join(","))}`;

  const itemsResponse = await fetchJson<{ value: WorkItemResponse[] }>(itemsUrl, {
    headers: authHeaders(config.pat),
  });

  return itemsResponse.value.map(mapTaskItem);
}

export async function getWorkItemDetail(
  config: AdoConfig,
  id: number
): Promise<WorkItemDetail> {
  const itemUrl = `https://dev.azure.com/${encodeURIComponent(
    config.org
  )}/_apis/wit/workitems/${id}?api-version=${
    config.apiVersion
  }&fields=${encodeURIComponent(detailFields.join(","))}`;

  const item = await fetchJson<WorkItemResponse>(itemUrl, {
    headers: authHeaders(config.pat),
  });

  const task = mapTaskItem(item);
  const fields = item.fields;
  const descriptionHtml = readString(fields["System.Description"]);

  return {
    ...task,
    areaPath: readString(fields["System.AreaPath"]),
    tags: readString(fields["System.Tags"]),
    priority: readPriority(fields["Microsoft.VSTS.Common.Priority"]),
    severity: readString(fields["Microsoft.VSTS.Common.Severity"]),
    dueDate: readString(fields["Microsoft.VSTS.Scheduling.DueDate"]),
    descriptionHtml,
    descriptionText: descriptionHtml ? formatDescription(descriptionHtml) : undefined,
  };
}

export function getCurrentIterationClause(
  project: string,
  teamName?: string
): string {
  if (!teamName) {
    return "[System.IterationPath] = @CurrentIteration";
  }

  const teamContext = `[${project}]\\${teamName}`;
  return `[System.IterationPath] = @CurrentIteration('${wiqlEscape(
    teamContext
  )}')`;
}

export function formatDescription(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*p\s*>/gi, "\n")
    .replace(/<\s*p[^>]*>/gi, "");
  const withoutTags = withBreaks.replace(/<[^>]+>/g, "");
  return withoutTags.trim();
}

function mapTaskItem(item: WorkItemResponse): WorkItem {
  const fields = item.fields;
  return {
    id: item.id,
    title: readString(fields["System.Title"]) || "",
    state: readString(fields["System.State"]) || "",
    assignedTo: readAssignedTo(fields["System.AssignedTo"]),
    type: readString(fields["System.WorkItemType"]) || "",
    iterationPath: readString(fields["System.IterationPath"]) || "",
  };
}

function readString(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  return undefined;
}

function readPriority(value: unknown): string | number | undefined {
  if (typeof value === "string" || typeof value === "number") {
    return value;
  }
  return undefined;
}

function readAssignedTo(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value && typeof value === "object") {
    const displayName = (value as { displayName?: unknown }).displayName;
    if (typeof displayName === "string" && displayName.length > 0) {
      return displayName;
    }
  }
  return "Unassigned";
}

function requiredEnv(keys: string[]): string {
  for (const key of keys) {
    const value = process.env[key];
    if (value && value.trim().length > 0) {
      return value.trim();
    }
  }
  throw new Error(
    `Missing required env vars. Expected one of: ${keys.join(", ")}`
  );
}

function firstEnv(keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key];
    if (value && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

function wiqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

function authHeaders(pat: string): Record<string, string> {
  return {
    Authorization: `Basic ${Buffer.from(`:${pat}`).toString("base64")}`,
  };
}

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Request failed ${response.status}: ${response.statusText}\nURL: ${url}\nBody: ${body}`
    );
  }
  return (await response.json()) as T;
}
