import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runBoundedOperation, OperationFailure, OperationTracker } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';
import {
  DevelopmentToolError, getGitStatus, getGitDiff, getGitLog, getGitBranches,
  createGitBranch, switchGitBranch, deleteGitBranch, stageGitPaths, unstageGitPaths,
  createGitCommit, getDevelopmentEnvironment, listProjectScripts, runProjectScript
} from './development.js';

function developmentErrorCode(error: unknown): string {
  if (error instanceof OperationFailure) return error.code;
  if (error instanceof HostShuttingDownError) return 'HOST_SHUTTING_DOWN';
  if (error instanceof DevelopmentToolError) return error.code;
  return 'OPERATION_FAILED';
}

export function registerDevelopmentTools(server: McpServer, lifecycle: HostLifecycle | undefined, tracker: OperationTracker): void {
  const register = (
    name: string,
    description: string,
    schema: z.ZodType,
    handler: (args: any, operation: import('./operations/context.js').OperationContext) => Promise<unknown>,
    timeoutMs = 30_000
  ) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args: any, request) => {
      let release: (() => void) | undefined;
      let activeOperation: import('./operations/context.js').OperationContext | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => {
          activeOperation = operation;
          operation.throwIfAborted();
          return handler(args, operation);
        }, {
          timeoutMs,
          requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) {
        const code = activeOperation?.sideEffectState === 'STARTED' ? 'OUTCOME_UNKNOWN' : developmentErrorCode(error);
        return { isError: true, content: [{ type: 'text' as const, text: code }] };
      }
    });
  };

  register('git_status', 'Inspect one exact Git repository; returns branch and bounded porcelain-v2 working-tree entries.',
    z.object({ repositoryPath: z.string().min(1).max(32767) }).strict(),
    (a, op) => getGitStatus(a.repositoryPath, op));
  register('git_diff', 'Return a bounded Git diff without external diff or textconv; supplied paths are exact repository-relative pathspecs.',
    z.object({ repositoryPath: z.string().min(1).max(32767), staged: z.boolean().default(false), paths: z.array(z.string().min(1).max(4096)).max(100).default([]) }).strict(),
    (a, op) => getGitDiff(a.repositoryPath, a.staged, a.paths, op));
  register('git_log', 'Read bounded Git commit history with hash, author, date and subject.',
    z.object({ repositoryPath: z.string().min(1).max(32767), limit: z.number().int().min(1).max(100).default(20) }).strict(),
    (a, op) => getGitLog(a.repositoryPath, a.limit, op));
  register('git_branch_list', 'List local Git branches and identify the current branch.',
    z.object({ repositoryPath: z.string().min(1).max(32767) }).strict(),
    (a, op) => getGitBranches(a.repositoryPath, op));
  register('git_branch_create', 'Create one local Git branch without switching to it.',
    z.object({ repositoryPath: z.string().min(1).max(32767), branchName: z.string().min(1).max(200) }).strict(),
    (a, op) => createGitBranch(a.repositoryPath, a.branchName, op));
  register('git_branch_switch', 'Switch to one local Git branch; fails rather than stashing or discarding local changes.',
    z.object({ repositoryPath: z.string().min(1).max(32767), branchName: z.string().min(1).max(200) }).strict(),
    (a, op) => switchGitBranch(a.repositoryPath, a.branchName, op));
  register('git_branch_delete', 'Delete one merged local branch using non-force Git deletion; refuses the current branch.',
    z.object({ repositoryPath: z.string().min(1).max(32767), branchName: z.string().min(1).max(200) }).strict(),
    (a, op) => deleteGitBranch(a.repositoryPath, a.branchName, op));
  register('git_stage', 'Stage only explicitly supplied repository-relative paths. No add-all or implicit staging.',
    z.object({ repositoryPath: z.string().min(1).max(32767), paths: z.array(z.string().min(1).max(4096)).min(1).max(100) }).strict(),
    (a, op) => stageGitPaths(a.repositoryPath, a.paths, op));
  register('git_unstage', 'Unstage only explicitly supplied repository-relative paths; working-tree contents are preserved.',
    z.object({ repositoryPath: z.string().min(1).max(32767), paths: z.array(z.string().min(1).max(4096)).min(1).max(100) }).strict(),
    (a, op) => unstageGitPaths(a.repositoryPath, a.paths, op));
  register('git_commit', 'Create a commit from the current Git index only. Does not stage files or push to a remote.',
    z.object({ repositoryPath: z.string().min(1).max(32767), message: z.string().min(1).max(10000) }).strict(),
    (a, op) => createGitCommit(a.repositoryPath, a.message, op), 90_000);
  register('dev_environment', 'Return installed Node.js, npm, Git and Windows PowerShell versions and executable paths.',
    z.object({}).strict(), (_a, op) => getDevelopmentEnvironment(op));
  register('dev_project_scripts', 'List exact npm scripts from one project package.json without executing any lifecycle script.',
    z.object({ projectPath: z.string().min(1).max(32767) }).strict(), (a) => listProjectScripts(a.projectPath));
  register('dev_run_script', 'Run one exact script name present in project package.json using npm run; bounded to 90 seconds.',
    z.object({ projectPath: z.string().min(1).max(32767), scriptName: z.string().min(1).max(128), args: z.array(z.string().max(4096)).max(64).default([]) }).strict(),
    (a, op) => runProjectScript(a.projectPath, a.scriptName, a.args, op), 90_000);
}
