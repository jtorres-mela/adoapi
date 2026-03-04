import http from "http";
import {
  getAssignedTasks,
  getWorkItemDetail,
  loadConfig,
  type TaskQueryOptions,
} from "./ado-client";

const config = loadConfig();
const host = process.env.API_HOST || "127.0.0.1";
const port = parsePort(process.env.API_PORT || process.env.PORT || "3000");

const server = http.createServer(async (req, res) => {
  setCommonHeaders(res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method not allowed. Use GET." });
    return;
  }

  const baseUrl = `http://${req.headers.host || `${host}:${port}`}`;
  const requestUrl = new URL(req.url || "/", baseUrl);
  const pathname = requestUrl.pathname;

  try {
    if (pathname === "/health") {
      sendJson(res, 200, {
        status: "ok",
        timestamp: new Date().toISOString(),
        org: config.org,
        project: config.project,
        apiVersion: config.apiVersion,
      });
      return;
    }

    if (pathname === "/tasks" || pathname === "/tasks-flat") {
      const taskQuery = parseTaskQuery(requestUrl.searchParams);
      const items = await getAssignedTasks(config, taskQuery);

      if (pathname === "/tasks-flat") {
        sendJson(res, 200, items);
        return;
      }

      sendJson(res, 200, {
        generatedAt: new Date().toISOString(),
        count: items.length,
        filters: {
          currentSprint: taskQuery.useCurrentIterationMacro || false,
          teamName: taskQuery.teamName || null,
          iterationPath: taskQuery.iterationPath || null,
        },
        items,
      });
      return;
    }

    const taskIdMatch = pathname.match(/^\/tasks\/(\d+)$/);
    if (taskIdMatch) {
      const id = Number(taskIdMatch[1]);
      const item = await getWorkItemDetail(config, id);
      sendJson(res, 200, item);
      return;
    }

    sendJson(res, 404, { error: "Not found." });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error";
    sendJson(res, 500, {
      error: message,
      timestamp: new Date().toISOString(),
    });
  }
});

server.listen(port, host, () => {
  console.log(`ADO JSON API server running at http://${host}:${port}`);
  console.log(`Health endpoint: http://${host}:${port}/health`);
  console.log(`Tasks endpoint: http://${host}:${port}/tasks?currentSprint=true`);
  console.log(`Flat endpoint: http://${host}:${port}/tasks-flat?currentSprint=true`);
});

function parseTaskQuery(searchParams: URLSearchParams): TaskQueryOptions {
  const currentSprint = parseBoolean(searchParams.get("currentSprint"));
  const teamName = readQueryValue(searchParams.get("team"));
  const iterationPath = readQueryValue(searchParams.get("iterationPath"));

  return {
    teamName: teamName || config.defaultTeamName,
    iterationPath,
    useCurrentIterationMacro: currentSprint && !iterationPath,
  };
}

function readQueryValue(value: string | null): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseBoolean(value: string | null): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

function parsePort(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid API port: ${value}`);
  }
  return parsed;
}

function setCommonHeaders(res: http.ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload, null, 2));
}
