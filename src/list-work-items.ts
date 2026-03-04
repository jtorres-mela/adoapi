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

type WorkItem = {
  id: number;
  title: string;
  state: string;
  assignedTo: string;
  type: string;
  iterationPath: string;
};

type CliOptions = {
  workItemId?: number;
  currentSprint: boolean;
  teamName?: string;
};

type TaskQueryOptions = {
  iterationPath?: string;
  useCurrentIterationMacro?: boolean;
  teamName?: string;
};

const baseFields = [
  "System.Id",
  "System.Title",
  "System.State",
  "System.AssignedTo",
  "System.WorkItemType",
  "System.IterationPath",
];

const org = requiredEnv(["ORG_NAME", "ADO_ORG", "ADO_ORGANIZATION"]);
const project = requiredEnv(["ADO_PROJECT", "PROJECT_NAME"]);
const pat = requiredEnv(["ADO_PAT", "AZDO_PAT", "Jeff_PAT"]);
const configuredTeam = firstEnv(["ADO_TEAM", "TEAM_NAME"]);
const apiVersion = process.env.ADO_API_VERSION || "7.0";

const base64Auth = Buffer.from(`:${pat}`).toString("base64");

if (!process.env.ADO_PAT && !process.env.AZDO_PAT && process.env.Jeff_PAT) {
  console.warn(
    "Using legacy env var Jeff_PAT. Prefer ADO_PAT for shared project setup."
  );
}

async function run() {
  const options = parseArgs(process.argv.slice(2));

  if (options.workItemId !== undefined) {
    await showWorkItem(options.workItemId);
    return;
  }

  if (options.currentSprint) {
    const teamName = options.teamName || configuredTeam;
    const items = await getAssignedTasks({
      useCurrentIterationMacro: true,
      teamName,
    });
    const heading = teamName
      ? `Current sprint tasks (@CurrentIteration for [${project}]\\${teamName})`
      : "Current sprint tasks (@CurrentIteration)";
    printTaskList(items, heading, true);
    return;
  }

  const items = await getAssignedTasks();
  printTaskList(items, "Assigned active tasks:");
}

function printTaskList(items: WorkItem[], heading: string, showIterationSummary = false) {
  console.log(heading);
  if (!items.length) {
    console.log("No tasks found.");
    return;
  }

  if (showIterationSummary) {
    const uniqueIterations = [...new Set(items.map((item) => item.iterationPath))].filter(
      (value) => value.length > 0
    );
    if (uniqueIterations.length) {
      console.log(`Iteration path(s): ${uniqueIterations.join(" | ")}`);
    }
  }

  console.log(`Found ${items.length} task(s):`);
  for (const item of items) {
    console.log(
      `#${item.id} [${item.state}] (${item.type}) ${item.title} - ${item.assignedTo}`
    );
  }
}

async function getAssignedTasks(options: TaskQueryOptions = {}): Promise<WorkItem[]> {
  const whereParts = [
    `[System.TeamProject] = '${wiqlEscape(project)}'`,
    "[System.WorkItemType] = 'Task'",
    "[System.AssignedTo] = @Me",
    "[System.State] <> 'Closed'",
  ];

  if (options.iterationPath) {
    whereParts.push(
      `[System.IterationPath] UNDER '${wiqlEscape(options.iterationPath)}'`
    );
  } else if (options.useCurrentIterationMacro) {
    whereParts.push(getCurrentIterationClause(options.teamName));
  }

  const wiqlQuery = `
SELECT [System.Id], [System.Title], [System.State], [System.AssignedTo], [System.WorkItemType], [System.IterationPath], [System.ChangedDate]
FROM workitems
WHERE ${whereParts.join("\n  AND ")}
ORDER BY [System.ChangedDate] DESC`;

  const wiqlBody = JSON.stringify({ query: wiqlQuery });
  const wiqlUrl = `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(
    project
  )}/_apis/wit/wiql?api-version=${apiVersion}`;

  const wiqlResponse = await fetchJson<WiqlResponse>(wiqlUrl, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": "application/json",
    },
    body: wiqlBody,
  });

  const ids = wiqlResponse.workItems?.map((workItem) => workItem.id) ?? [];
  if (!ids.length) {
    return [];
  }

  const itemUrl = `https://dev.azure.com/${encodeURIComponent(
    org
  )}/_apis/wit/workitems?ids=${ids.join(",")}&api-version=${apiVersion}&fields=${encodeURIComponent(
    baseFields.join(",")
  )}`;

  const itemsResponse = await fetchJson<{ value: WorkItemResponse[] }>(itemUrl, {
    headers: authHeaders(),
  });

  return itemsResponse.value.map((item) => {
    const fields = item.fields;
    const assigned =
      (fields["System.AssignedTo"] as { displayName?: string })?.displayName ||
      "Unassigned";

    return {
      id: item.id,
      title: (fields["System.Title"] as string) || "",
      state: (fields["System.State"] as string) || "",
      assignedTo: assigned,
      type: (fields["System.WorkItemType"] as string) || "",
      iterationPath: (fields["System.IterationPath"] as string) || "",
    };
  });
}

async function showWorkItem(id: number) {
  const detailFields = [
    ...baseFields,
    "System.AreaPath",
    "System.IterationPath",
    "System.Tags",
    "Microsoft.VSTS.Common.Priority",
    "Microsoft.VSTS.Common.Severity",
    "Microsoft.VSTS.Scheduling.DueDate",
    "System.Description",
  ];

  const itemUrl = `https://dev.azure.com/${encodeURIComponent(
    org
  )}/_apis/wit/workitems/${id}?api-version=${apiVersion}&fields=${encodeURIComponent(
    detailFields.join(",")
  )}`;

  const item = await fetchJson<WorkItemResponse>(itemUrl, {
    headers: authHeaders(),
  });

  const fields = item.fields;
  const get = (name: string) => fields[name] as string | undefined;
  const assigned =
    (fields["System.AssignedTo"] as { displayName?: string })?.displayName ||
    "Unassigned";

  console.log(
    `#${item.id} [${get("System.State") || ""}] (${get(
      "System.WorkItemType"
    ) || ""}) ${get("System.Title") || ""}`
  );
  console.log(`Assigned: ${assigned}`);

  const area = get("System.AreaPath");
  const iteration = get("System.IterationPath");
  const tags = get("System.Tags");
  const priority = fields["Microsoft.VSTS.Common.Priority"];
  const severity = fields["Microsoft.VSTS.Common.Severity"];
  const due = get("Microsoft.VSTS.Scheduling.DueDate");
  const description = get("System.Description");

  if (area) console.log(`Area: ${area}`);
  if (iteration) console.log(`Iteration: ${iteration}`);
  if (priority !== undefined) console.log(`Priority: ${priority}`);
  if (severity) console.log(`Severity: ${severity}`);
  if (due) console.log(`Due Date: ${due}`);
  if (tags) console.log(`Tags: ${tags}`);
  if (description) {
    console.log("Description:");
    console.log(formatDescription(description));
  }
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = { currentSprint: false };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--current-sprint") {
      options.currentSprint = true;
      continue;
    }
    if (arg === "--team" && args[i + 1]) {
      options.teamName = args[i + 1];
      i++;
      continue;
    }
    if (arg === "--id" && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed)) {
        options.workItemId = parsed;
      }
      i++;
      continue;
    }
    if (/^\d+$/.test(arg) && options.workItemId === undefined) {
      options.workItemId = Number(arg);
      continue;
    }
  }

  return options;
}

function getCurrentIterationClause(teamName?: string): string {
  if (!teamName) {
    return "[System.IterationPath] = @CurrentIteration";
  }

  const teamContext = `[${project}]\\${teamName}`;
  return `[System.IterationPath] = @CurrentIteration('${wiqlEscape(teamContext)}')`;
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

function formatDescription(html: string): string {
  // Light HTML-to-text: keep line breaks for <br> and block tags, strip the rest.
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*p\s*>/gi, "\n")
    .replace(/<\s*p[^>]*>/gi, "");
  const withoutTags = withBreaks.replace(/<[^>]+>/g, "");
  return withoutTags.trim();
}

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Basic ${base64Auth}`,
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

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
