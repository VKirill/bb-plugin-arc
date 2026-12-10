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
  globalAgentsPath: string;
  globalAdhdSkillPath: string;
}

function deriveGlobalAdhdSkillPath(workspacePath: string): string {
  if (isWindowsPath(workspacePath)) {
    const winUser = /^([A-Za-z]:\\Users\\[^\\]+)/i.exec(workspacePath);
    if (winUser?.[1]) return `${winUser[1]}\\.gemini\\config\\plugins\\i-have-adhd\\rules\\AGENTS.md`;
    return "~/.gemini/config/plugins/i-have-adhd/rules/AGENTS.md";
  }
  const macUser = /^(\/Users\/[^/]+)/.exec(workspacePath);
  if (macUser?.[1]) return `${macUser[1]}/.gemini/config/plugins/i-have-adhd/rules/AGENTS.md`;
  const linuxUser = /^(\/home\/[^/]+)/.exec(workspacePath);
  if (linuxUser?.[1]) return `${linuxUser[1]}/.gemini/config/plugins/i-have-adhd/rules/AGENTS.md`;
  return "~/.gemini/config/plugins/i-have-adhd/rules/AGENTS.md";
}
function isMissingFileError(error: unknown): boolean {
  return /not.found|ENOENT|does not exist|no such file/i.test(
    error instanceof Error ? error.message : String(error),
  );
}

function deriveGlobalAgentsPath(workspacePath: string): string {
  if (isWindowsPath(workspacePath)) {
    const winUser = /^([A-Za-z]:\\Users\\[^\\]+)/i.exec(workspacePath);
    if (winUser?.[1]) return `${winUser[1]}\\AGENTS.md`;
    return "~/AGENTS.md";
  }
  const macUser = /^(\/Users\/[^/]+)/.exec(workspacePath);
  if (macUser?.[1]) return `${macUser[1]}/AGENTS.md`;
  const linuxUser = /^(\/home\/[^/]+)/.exec(workspacePath);
  if (linuxUser?.[1]) return `${linuxUser[1]}/AGENTS.md`;
  return "~/AGENTS.md";
}

export class WorkspaceHandoffRepository {
  constructor(private readonly bb: BbPluginApi) {}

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
    const candidateAgents = joinRemote(workspacePath, "AGENTS.md");

    let workspaceAgentsPath: string | null = null;
    try {
      await this.bb.sdk.files.read({
        hostId,
        rootPath: workspacePath,
        path: candidateAgents,
      });
      workspaceAgentsPath = candidateAgents;
    } catch {
      workspaceAgentsPath = null;
    }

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
      globalAgentsPath: deriveGlobalAgentsPath(workspacePath),
      globalAdhdSkillPath: deriveGlobalAdhdSkillPath(workspacePath),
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
            `context-handoff: failed reading ${candidatePath}: ${error instanceof Error ? error.message : String(error)}`,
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
          `context-handoff: failed writing revision archive ${archivePath}: ${error instanceof Error ? error.message : String(error)}`,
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
