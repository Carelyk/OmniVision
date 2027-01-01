import { describe, expect, test } from "bun:test";
import {
  canAutoInstall,
  catalogStats,
  formatBytes,
  isJobActive,
  parseCatalog,
  parseInstallJob,
  statusLabel,
  type CatalogTool,
} from "../modules/shared-core/lib/tool-catalog";

function tool(partial: Partial<CatalogTool> & { id: string }): CatalogTool {
  return {
    name: partial.id,
    kind: "library",
    installed: false,
    status: "not_installed",
    version: null,
    sizeBytes: null,
    detail: "",
    runtime: "Python 3.12",
    device: "CPU",
    source: "https://pypi.org/",
    license: "MIT",
    install: { method: "pip", command: "python -m pip install x", auto: true, requiresNetwork: true, requiresAdmin: false },
    ...partial,
  };
}

describe("Tool catalog formatting", () => {
  test("formatBytes handles unknown, bytes and binary units", () => {
    expect(formatBytes(null)).toBe("Unknown");
    expect(formatBytes(undefined)).toBe("Unknown");
    expect(formatBytes(-4)).toBe("Unknown");
    expect(formatBytes(Number.NaN)).toBe("Unknown");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe("3.0 GB");
    expect(formatBytes(120 * 1024)).toBe("120 KB");
  });

  test("statusLabel and canAutoInstall reflect honest install states", () => {
    expect(statusLabel(tool({ id: "a", installed: true, status: "installed" }))).toBe("Installed");
    expect(statusLabel(tool({ id: "b", status: "manual" }))).toBe("Manual install");
    expect(statusLabel(tool({ id: "c" }))).toBe("Not installed");
    expect(canAutoInstall(tool({ id: "d" }))).toBe(true);
    expect(canAutoInstall(tool({ id: "e", installed: true, status: "installed" }))).toBe(false);
    expect(canAutoInstall(tool({ id: "f", status: "manual" }))).toBe(false);
    expect(canAutoInstall(tool({ id: "g", install: { method: "bundled", command: "npm i", auto: false, requiresNetwork: true, requiresAdmin: false } }))).toBe(false);
    // A manual entry can never be auto-installed even if the engine flag says otherwise.
    expect(canAutoInstall(tool({ id: "h", status: "manual", install: { method: "pip", command: "x", auto: true, requiresNetwork: true, requiresAdmin: false } }))).toBe(false);
    expect(isJobActive({ status: "running" })).toBe(true);
    expect(isJobActive({ status: "done" })).toBe(false);
    expect(isJobActive({ status: "failed" })).toBe(false);
    expect(isJobActive(null)).toBe(false);
  });

  test("catalogStats counts installed, manual and installable tools", () => {
    const tools = [
      tool({ id: "a", installed: true, status: "installed" }),
      tool({ id: "b" }),
      tool({ id: "c", status: "manual", install: { method: "manual", command: "winget x", auto: false, requiresNetwork: true, requiresAdmin: false } }),
      tool({ id: "d", status: "not_installed", install: { method: "bundled", command: "npm i", auto: false, requiresNetwork: true, requiresAdmin: false } }),
    ];
    expect(catalogStats(tools)).toEqual({ installed: 1, notInstalled: 2, manual: 1, total: 4 });
  });
});

describe("Catalog payload parsing", () => {
  test("valid payloads are normalized and derived counts recomputed", () => {
    const parsed = parseCatalog({
      ok: true,
      generatedAt: 99,
      total: 999,
      installed: 999,
      autoInstallable: 999,
      tools: [
        {
          id: "opencv-python",
          name: "OpenCV (Python)",
          kind: "library",
          installed: true,
          status: "installed",
          version: "5.1.0.95",
          sizeBytes: 123456,
          detail: "cv2 importable",
          runtime: "Python 3.12",
          device: "CPU",
          source: "https://pypi.org/",
          license: "Apache-2.0",
          install: { method: "pip", command: "pip install opencv-python-headless", auto: true, requiresNetwork: true, requiresAdmin: false },
        },
        {
          id: "model-raft",
          name: "RAFT",
          kind: "model",
          installed: false,
          status: "manual",
          install: { method: "manual", command: "manual", auto: false, requiresNetwork: true, requiresAdmin: false },
        },
        { id: "bad" },
        "junk",
      ],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.tools).toHaveLength(2);
    expect(parsed?.total).toBe(2);
    expect(parsed?.installed).toBe(1);
    expect(parsed?.autoInstallable).toBe(1);
    expect(parsed?.tools[0].sizeBytes).toBe(123456);
    expect(parsed?.tools[1].kind).toBe("model");
    expect(parsed?.tools[1].install.method).toBe("manual");
    expect(parsed?.tools[1]).toMatchObject({
      id: "model-raft",
      installed: false,
      status: "manual",
      version: null,
      sizeBytes: null,
      install: { method: "manual", auto: false, requiresNetwork: true, requiresAdmin: false },
    });
  });

  test("malformed payloads are rejected instead of rendered", () => {
    expect(parseCatalog(null)).toBeNull();
    expect(parseCatalog("x")).toBeNull();
    expect(parseCatalog({ tools: "nope" })).toBeNull();
    expect(parseCatalog({})).toBeNull();
    expect(parseCatalog({ tools: [] })?.tools).toEqual([]);
  });

  test("install job payload parsing handles running, done and failed states", () => {
    const running = parseInstallJob({
      ok: true,
      job: {
        id: "abc",
        toolId: "torch",
        toolName: "PyTorch",
        status: "running",
        stage: "downloading packages",
        progress: 0.35,
        command: "python -m pip install torch",
        log: ["Collecting torch", 42, "Downloading torch"],
        error: null,
        exitCode: null,
        startedAt: 1000,
        finishedAt: null,
      },
    });
    expect(running).toMatchObject({ id: "abc", toolId: "torch", status: "running", progress: 0.35, error: null });
    expect(running?.log).toEqual(["Collecting torch", "Downloading torch"]);
    const failed = parseInstallJob({ job: { id: "def", toolId: "torch", status: "failed", progress: 7, error: "pip exited with code 1", exitCode: 1 } });
    expect(failed).toMatchObject({ status: "failed", progress: 1, error: "pip exited with code 1", exitCode: 1 });
    const unknown = parseInstallJob({ job: { id: "ghi", toolId: "x", status: "weird" } });
    expect(unknown?.status).toBe("running");
    expect(parseInstallJob({ ok: true })).toBeNull();
    expect(parseInstallJob(null)).toBeNull();
    expect(parseInstallJob("x")).toBeNull();
  });
});
