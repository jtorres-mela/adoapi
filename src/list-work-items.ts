import {
  getAssignedTasks,
  getWorkItemDetail,
  loadConfig,
  type WorkItem,
} from "./ado-client";

type CliOptions = {
  workItemId?: number;
  currentSprint: boolean;
  teamName?: string;
};

const config = loadConfig();

async function run() {
  const options = parseArgs(process.argv.slice(2));

  if (options.workItemId !== undefined) {
    await showWorkItem(options.workItemId);
    return;
  }

  if (options.currentSprint) {
    const teamName = options.teamName || config.defaultTeamName;
    const items = await getAssignedTasks(config, {
      useCurrentIterationMacro: true,
      teamName,
    });
    const heading = teamName
      ? `Current sprint tasks (@CurrentIteration for [${config.project}]\\${teamName})`
      : "Current sprint tasks (@CurrentIteration)";
    printTaskList(items, heading, true);
    return;
  }

  const items = await getAssignedTasks(config);
  printTaskList(items, "Assigned active tasks:");
}

function printTaskList(
  items: WorkItem[],
  heading: string,
  showIterationSummary = false
) {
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

async function showWorkItem(id: number) {
  const item = await getWorkItemDetail(config, id);

  console.log(
    `#${item.id} [${item.state}] (${item.type}) ${item.title}`
  );
  console.log(`Assigned: ${item.assignedTo}`);
  if (item.areaPath) console.log(`Area: ${item.areaPath}`);
  if (item.iterationPath) console.log(`Iteration: ${item.iterationPath}`);
  if (item.priority !== undefined) console.log(`Priority: ${item.priority}`);
  if (item.severity) console.log(`Severity: ${item.severity}`);
  if (item.dueDate) console.log(`Due Date: ${item.dueDate}`);
  if (item.tags) console.log(`Tags: ${item.tags}`);
  if (item.descriptionText) {
    console.log("Description:");
    console.log(item.descriptionText);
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

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
