import type { DiagnosticReport } from './cli-contracts.js';

export const CLI_HELP = [
  'Zone MCP - local policy-governed MCP server',
  '',
  'Usage:',
  '  zone-mcp [--help]',
  '  zone-mcp --version',
  '  zone-mcp version',
  '  zone-mcp doctor [--json]',
  '  zone-mcp status [--json]',
  '  zone-mcp storage init',
  '  zone-mcp storage status',
  '  zone-mcp setup',
  '  zone-mcp host start',
  '  zone-mcp host status',
  '  zone-mcp host stop',
  '  zone-mcp uninstall [--confirm] [--delete-runtime-credential]',
  '  zone-mcp reset [--confirm] [--delete-runtime-credential]',
  '',
  'Commands:',
  '  doctor       Run read-only environment and readiness diagnostics',
  '  status       Show the current readiness summary',
  '  storage init   Create the protected per-user data root and initial setup journal',
  '  storage status Verify the protected data root, ACL and setup journal without changes',
  '  setup        Run the interactive first-time configuration wizard',
  '  host start   Start the local diagnostic HTTP Host (system_info only)',
  '  host status  Verify the local Host supervisor and rendezvous state',
  '  host stop    Request a protected local Host shutdown',
  '  uninstall    Dry-run inventory; --confirm deletes only verified ZoneMCP-owned data',
  '  reset        Same guarded data cleanup, retaining the installed package files',
  '  version      Print the Zone MCP version',
  '  help         Show this help',
  '',
  'Options:',
  '  -h, --help   Show help without initializing user state',
  '      --version  Print version without initializing user state',
  '      --json   Emit versioned JSON diagnostics (doctor/status only)',
  '      --confirm  Explicitly confirm deletion for uninstall/reset only',
  '      --delete-runtime-credential  Separately delete the exact ZoneMCP Credential Manager target (requires --confirm)',
  '',
  'Safety:',
  '  Setup writes only a deny-by-default HTTP Host template.',
  '  Capability categories are configured only in ChatGPT plugin settings.',
  '  Diagnostics do not start Host, activate Windows access, execute tunnel-client,',
  '  contact network endpoints, or change configuration. Storage init is an explicit',
  '  local write command; storage status and doctor only inspect existing state.',
  '  Host start runs only the diagnostic loopback HTTP Host; it does not start a Remote Device or relay connection,',
  '  perform OAuth, configure remote Device enrollment, or enable operating-system capabilities.',
  '  The HTTP endpoint is not authenticated and must not be exposed through a relay or tunnel.',
  '  Readiness does not enable capabilities; local application safeguards remain enforced.',
  '',
  'Exit codes: 0 success, 1 incomplete diagnostics, 2 blocked, 64 usage error, 70 internal error.'
].join('\n') + '\n';

export function renderDiagnostics(report: DiagnosticReport, compact = false): string {
  const lines = [
    compact ? 'Zone MCP status' : 'Zone MCP doctor',
    'Overall: ' + report.summary.overall,
    'Version: ' + report.version,
    'Runtime: ' + report.platform.os + ' ' + report.platform.architecture + '; Node ' + report.platform.nodeVersion,
    'Checks: ' + report.summary.ready + '/' + report.summary.total + ' READY; ' +
      report.summary.byState.BLOCKED + ' BLOCKED; ' +
      report.summary.byState.NOT_CONFIGURED + ' NOT_CONFIGURED; ' +
      report.summary.byState.NEEDS_USER_ACTION + ' NEEDS_USER_ACTION; ' +
      report.summary.byState.UNAVAILABLE + ' UNAVAILABLE; ' +
      report.summary.byState.ERROR + ' ERROR; ' +
      report.summary.byState.NOT_VERIFIED + ' NOT_VERIFIED'
  ];
  for (const item of report.checks) {
    if (compact && item.state === 'READY') continue;
    lines.push('[' + item.state + '] ' + item.id + ': ' + item.summary);
    if (!compact) {
      lines.push('  Evidence: ' + item.evidence);
      if (item.remediation !== undefined) lines.push('  Next: ' + item.remediation);
    }
  }
  return lines.join('\n');
}