import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import os from "os";
import { normalizeEngineId } from "@/lib/engines";
import { OPENCLAW_HOME } from "@/lib/openclaw-paths";

const MAX_PREVIEW_BYTES = 256 * 1024;
const TEXT_EXTENSIONS = new Set([
  ".json",
  ".jsonl",
  ".md",
  ".txt",
  ".log",
  ".yaml",
  ".yml",
  ".toml",
  ".csv",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".css",
  ".html",
  ".py",
  ".sh",
  ".ps1",
]);

function getWorkspaceRoot(engine: string): string {
  if (engine === "hermes") {
    if (process.env.HERMES_WSL_DISTRO) {
      throw new Error("Hermes workspace over WSL is not supported in this read-only browser yet");
    }
    return process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
  }
  return OPENCLAW_HOME;
}

function resolveSafePath(rootPath: string, rawPath: string | null): { relativePath: string; absolutePath: string } {
  const normalized = (rawPath || ".").replace(/\\/g, "/").replace(/^\/+/, "");
  const absolutePath = path.resolve(rootPath, normalized);
  const root = path.resolve(rootPath);
  if (absolutePath !== root && !absolutePath.startsWith(root + path.sep)) {
    throw new Error("Path is outside engine workspace");
  }
  const relativePath = path.relative(root, absolutePath).replace(/\\/g, "/") || ".";
  return { relativePath, absolutePath };
}

function formatEntryType(entry: fs.Dirent): "dir" | "file" | "other" {
  if (entry.isDirectory()) return "dir";
  if (entry.isFile()) return "file";
  return "other";
}

function isTextPreviewable(filePath: string, size: number): boolean {
  if (size > MAX_PREVIEW_BYTES) return false;
  return TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function readPreview(filePath: string, size: number): { type: "text" | "none"; content?: string; reason?: string } {
  if (!isTextPreviewable(filePath, size)) {
    return { type: "none", reason: size > MAX_PREVIEW_BYTES ? "file-too-large" : "unsupported-type" };
  }
  return { type: "text", content: fs.readFileSync(filePath, "utf-8") };
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const mode = url.searchParams.get("mode") || "list";
    const engine = normalizeEngineId(url.searchParams.get("engine"));
    const rootPath = getWorkspaceRoot(engine);
    const { relativePath, absolutePath } = resolveSafePath(rootPath, url.searchParams.get("path"));
    const stat = fs.statSync(absolutePath);

    if (mode === "preview") {
      if (!stat.isFile()) {
        return NextResponse.json({ error: "Preview target is not a file" }, { status: 400 });
      }
      const preview = readPreview(absolutePath, stat.size);
      return NextResponse.json({
        engineId: engine,
        root: rootPath,
        path: relativePath,
        name: path.basename(absolutePath),
        size: stat.size,
        modifiedAt: stat.mtimeMs,
        preview,
      });
    }

    if (!stat.isDirectory()) {
      return NextResponse.json({ error: "List target is not a directory" }, { status: 400 });
    }

    const entries = fs.readdirSync(absolutePath, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith(".DS_Store"))
      .map((entry) => {
        const full = path.join(absolutePath, entry.name);
        const entryStat = fs.statSync(full);
        const type = formatEntryType(entry);
        return {
          name: entry.name,
          type,
          path: path.relative(rootPath, full).replace(/\\/g, "/") || ".",
          size: type === "file" ? entryStat.size : null,
          modifiedAt: entryStat.mtimeMs,
          previewable: type === "file" && isTextPreviewable(full, entryStat.size),
        };
      })
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    return NextResponse.json({
      engineId: engine,
      root: rootPath,
      path: relativePath,
      parent: relativePath === "." ? null : (path.dirname(relativePath).replace(/\\/g, "/") || "."),
      entries,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Workspace request failed" }, { status: 400 });
  }
}
