import type { BbPluginApi } from "@get-bb/plugin-sdk";
import {
  isWindowsPath,
  joinRemote,
  parseHandoffDocument,
  type ParsedHandoffDocument,
} from "../models/handoff-document.js";

export interface ThreadWorkspaceLocation {
  threadId: string;
  threadTitle: string | null;
  isHidden: boolean;
  hostId: string;
  workspacePath: string;
  handoffPath: string;
  legacyHandoffPath: string;
  historyDirPath: string;
  workspaceAgentsPath: string | null;
  globalAgentsPath: string | null;
  globalAdhdSkillPath: string | null;
}

function isMissingFileError(error: unknown): boolean {
  return /not.found|ENOENT|does not exist|no such file/i.test(
    error instanceof Error ? error.message : String(error),
  );
}

function deriveUserHomeFromPath(workspacePath: string): string | null {
  if (isWindowsPath(workspacePath)) {
    const winUser = /^([A-Za-z]:\\Users\\[^\\]+)/i.exec(workspacePath);
    return winUser?.[1] ?? null;
  }
  const macUser = /^(\/Users\/[^/]+)/.exec(workspacePath);
  if (macUser?.[1]) return macUser[1];
  const linuxUser = /^(\/home\/[^/]+)/.exec(workspacePath);
  if (linuxUser?.[1]) return linuxUser[1];
  if (workspacePath === "/root" || workspacePath.startsWith("/root/")) return "/root";
  return null;
}

export class WorkspaceHandoffRepository {
  constructor(private readonly bb: BbPluginApi) {}

  private async fileExists(hostId: string, rootPath: string, filePath: string): Promise<boolean> {
    try {
      await this.bb.sdk.files.read({
        hostId,
        rootPath,
        path: filePath,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async resolveFirstExisting(
    hostId: string,
    rootPath: string,
    candidates: string[],
  ): Promise<string | null> {
    for (const candidate of candidates) {
      if (await this.fileExists(hostId, rootPath, candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private async resolveUserHome(hostId: string, workspacePath: string): Promise<string | null> {
    const fromPath = deriveUserHomeFromPath(workspacePath);
    if (fromPath) return fromPath;
    try {
      const hostsArea = (
        this.bb.sdk as unknown as {
          hosts?: {
            directory?: (args: { hostId: string }) => Promise<{ directory?: string }>;
          };
        }
      ).hosts;
      if (hostsArea?.directory) {
        const listing = await hostsArea.directory({ hostId });
        const dir = typeof listing?.directory === "string" ? listing.directory.trim() : "";
        if (dir) return dir;
      }
    } catch {
      // Fall back to null
    }
    return null;
  }

  async resolveLocation(threadId: string): Promise<ThreadWorkspaceLocation | null> {
    let thread;
    try {
      thread = await this.bb.sdk.threads.get({ threadId });
    } catch {
      return null;
    }
    const rawThread = thread as unknown as Record<string, unknown>;
    const isHidden =
      rawThread.hidden === true ||
      rawThread.visibility === "hidden" ||
      typeof rawThread.originPluginId === "string";

    if (!thread.environmentId) return null;

    let env;
    try {
      env = await this.bb.sdk.environments.get({ environmentId: thread.environmentId });
    } catch {
      return null;
    }
    const envObj = env as unknown as Record<string, unknown>;
    const hostId = typeof envObj.hostId === "string" ? envObj.hostId : "";
    const workspacePath =
      typeof envObj.path === "string"
        ? envObj.path
        : typeof envObj.directory === "string"
          ? envObj.directory
          : "";
    if (!hostId || !workspacePath) return null;

    const chatDir = joinRemote(workspacePath, ".bb/chats", threadId);
    const handoffPath = joinRemote(chatDir, `notes/summary_${threadId}.md`);
    const legacyHandoffPath = joinRemote(chatDir, "notes/handoff.md");
    const historyDirPath = joinRemote(chatDir, "notes/summary-history");

    const userHome = await this.resolveUserHome(hostId, workspacePath);

    const [workspaceAgentsPath, globalAgentsPath, globalAdhdSkillPath] = await Promise.all([
      this.resolveFirstExisting(hostId, workspacePath, [
        joinRemote(workspacePath, "AGENTS.md"),
        joinRemote(workspacePath, "CLAUDE.md"),
      ]),
      userHome
        ? this.resolveFirstExisting(hostId, userHome, [
            joinRemote(userHome, "AGENTS.md"),
            joinRemote(userHome, ".claude/CLAUDE.md"),
          ])
        : Promise.resolve(null),
      userHome
        ? this.resolveFirstExisting(hostId, userHome, [
            joinRemote(userHome, ".gemini/config/plugins/i-have-adhd/rules/AGENTS.md"),
            joinRemote(userHome, ".agents/skills/i-have-adhd/SKILL.md"),
          ])
        : Promise.resolve(null),
    ]);

    return {
      threadId,
      threadTitle: typeof thread.title === "string" ? thread.title : null,
      isHidden,
      hostId,
      workspacePath,
      handoffPath,
      legacyHandoffPath,
      historyDirPath,
      workspaceAgentsPath,
      globalAgentsPath,
      globalAdhdSkillPath,
    };
  }

  async readHandoff(
    loc: ThreadWorkspaceLocation,
  ): Promise<{ exists: boolean; markdown: string; parsed: ParsedHandoffDocument }> {
    for (const candidatePath of [loc.handoffPath, loc.legacyHandoffPath]) {
      try {
        const res = (await this.bb.sdk.files.read({
          hostId: loc.hostId,
          rootPath: loc.workspacePath,
          path: candidatePath,
        })) as unknown;
        const markdown =
          typeof res === "string"
            ? res
            : typeof (res as { content?: unknown })?.content === "string"
              ? ((res as { content: string }).content ?? "")
              : "";
        return {
          exists: true,
          markdown,
          parsed: parseHandoffDocument(markdown, loc.threadId),
        };
      } catch (error) {
        if (!isMissingFileError(error)) {
          this.bb.log.warn(
            `arc: failed reading ${candidatePath}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    return {
      exists: false,
      markdown: "",
      parsed: parseHandoffDocument("", loc.threadId),
    };
  }

  async writeHandoff(
    loc: ThreadWorkspaceLocation,
    markdown: string,
    archivePrevious?: { previousMarkdown: string; previousRevision: number },
  ): Promise<void> {
    if (
      archivePrevious &&
      archivePrevious.previousMarkdown.trim().length > 0 &&
      archivePrevious.previousRevision > 0
    ) {
      const archiveName = `compact-${String(archivePrevious.previousRevision).padStart(3, "0")}.md`;
      const archivePath = joinRemote(loc.historyDirPath, archiveName);
      try {
        await this.bb.sdk.files.write({
          hostId: loc.hostId,
          rootPath: loc.workspacePath,
          path: archivePath,
          content: archivePrevious.previousMarkdown,
          createParents: true,
        });
      } catch (error) {
        this.bb.log.warn(
          `arc: failed writing revision archive ${archivePath}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    await this.bb.sdk.files.write({
      hostId: loc.hostId,
      rootPath: loc.workspacePath,
      path: loc.handoffPath,
      content: markdown,
      createParents: true,
    });
  }
}
