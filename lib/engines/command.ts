import { execFile } from "child_process";

export interface CommandInvocation {
  command: string;
  args: string[];
}

export interface CommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  error?: string;
}

export function buildWslInvocation(distro: string, command: string, args: string[] = []): CommandInvocation {
  return {
    command: "wsl.exe",
    args: ["-d", distro, "--", command, ...args],
  };
}

export function runCommand(command: string, args: string[] = [], timeoutMs = 30_000): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 * 8 }, (error: any, stdout, stderr) => {
      const exitCode = typeof error?.code === "number" ? error.code : error ? 1 : 0;
      resolve({
        ok: !error,
        stdout: typeof stdout === "string" ? stdout : String(stdout || ""),
        stderr: typeof stderr === "string" ? stderr : String(stderr || ""),
        exitCode,
        ...(error && { error: error.killed ? "Command timed out" : error.message }),
      });
    });
  });
}
