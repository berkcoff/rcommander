import type { DiagnosticReport } from './cli-contracts.js';

export const CLI_HELP = [
  'Zone MCP - local Windows MCP server and command-line launcher',
  '',
  'Usage:',
  '  zone-mcp [command] [options]',
  '  zone-mcp --help',
  '  zone-mcp --version',
  '',
  'Commands:',
  '  doctor [--json]                 Run full, read-only environment diagnostics',
  '  status [--json]                 Show a concise readiness summary',
  '  start                           Start the managed production stdio tunnel',
  '  stop                            Gracefully stop the managed Tunnel Client and MCP Host',
  '  restart                         Restart the managed production stdio tunnel',
  '  tunnel install                  Download, verify and install the official Tunnel Client release',
  '  tunnel doctor                   Validate the managed Tunnel Client and protected credential',
  '  tunnel status                   Inspect managed Tunnel Client process identity',
  '  tunnel rollback                 Switch to the previous verified Tunnel Client version',
  '  version                         Print the installed Zone MCP version',
  '  setup                           Initialize protected per-user storage and run first-time setup',
  '  storage init                    Explicitly create protected per-user storage and setup journal',
  '  storage status                  Verify existing storage, ACL and setup journal (read-only)',
  '  host start                      Start the diagnostic-only loopback HTTP Host',
  '  host status                     Inspect diagnostic Host supervisor and endpoint state',
  '  host stop                       Request shutdown of the diagnostic-only HTTP Host',
  '  uninstall [options]             Inventory, then optionally remove verified Zone MCP-owned data',
  '  reset [options]                 Remove verified Zone MCP-owned data but retain installed package files',
  '  help                            Show this help',
  '',
  'Options:',
  '  -h, --help                      Show help; does not initialize or modify user data',
  '      --version                   Print version; does not run diagnostics',
  '      --json                      Emit schema-versioned JSON (doctor/status only)',
  '      --confirm                   Confirm product-data deletion (uninstall/reset only)',
  '      --delete-runtime-credential Also delete the exact Zone MCP runtime credential; requires --confirm',
  '',
  'Command details:',
  '  doctor/status are read-only. Exit code 0 means diagnostics completed without blockers;',
  '  non-zero results indicate incomplete readiness, a blocker, invalid usage or an internal error.',
  '  setup is interactive and configures only the separate diagnostic HTTP Host; it is not required',
  '  for the production stdio tunnel. ChatGPT capability settings remain in plugin settings.',
  '  storage init is an explicit local write. It creates the protected root and managed directories.',
  '  start/stop/restart control the production stdio Host through the managed Tunnel Client.',
  '  tunnel install requires GitHub CLI and must run while Tunnel Client is stopped.',
  '  tunnel doctor validates the managed binary, profile and Credential Manager reference.',
  '  tunnel status verifies the managed PID, creation time, executable path and profile identity.',
  '  tunnel rollback requires a previously installed and verified version; versions are retained.',
  '  host start/status/stop control a separate diagnostic HTTP Host exposing system_info only.',
  '  The diagnostic HTTP endpoint is unauthenticated and must not be exposed through a tunnel.',
  '  uninstall/reset first perform a dry-run inventory. Without --confirm no deletion occurs.',
  '  --delete-runtime-credential is separate, opt-in and limited to the exact Zone MCP target.',
  '',
  'Not yet provided by this CLI:',
  '  Zone MCP package self-update; use npm for package installation/update/removal.',
  '  Windows service, scheduled task, startup persistence or background auto-start.',
  '',
  'Safety:',
  '  Configuration, audit data and credentials are stored outside the npm package directory.',
  '  No command prints credential values. Operations remain bounded and fail closed.',
  '  Capability categories are configured only in the connected ChatGPT plugin settings.',
  '',
  'Exit codes:',
  '  0   Success',
  '  1   Diagnostics incomplete / user action required',
  '  2   Operation blocked',
  '  64  Invalid command or arguments',
  '  70  Unexpected internal error',
  '',
  'Examples:',
  '  zone-mcp doctor',
  '  zone-mcp status --json',
  '  zone-mcp tunnel doctor',
  '  zone-mcp tunnel status',
  '  zone-mcp start',
  '  zone-mcp stop',
  '  zone-mcp restart',
  '  zone-mcp setup',
  '  zone-mcp storage status',
  '  zone-mcp host status',
  '  zone-mcp uninstall',
  '  zone-mcp uninstall --confirm',
  ''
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
