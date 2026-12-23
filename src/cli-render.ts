import type { DiagnosticReport } from './cli-contracts.js';

export const CLI_HELP = [
  'RCommander - local AI platform for Windows and ChatGPT app',
  '',
  'Usage:',
  '  rcommander [command] [options]',
  '  rcommander --help',
  '  rcommander --version',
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
  '  watchdog status                 Show automatic tunnel recovery status',
  '  watchdog enable                 Enable and start Tunnel Watchdog',
  '  watchdog disable                Disable and stop Tunnel Watchdog',
  '  watchdog logs                   Show recent Watchdog events',
  '  guide                           Open the local first-run and setup guide',
  '  version                         Print the installed RCommander version',
  '  setup                           Initialize protected per-user storage and run first-time setup',
  '  storage init                    Explicitly create protected per-user storage and setup journal',
  '  storage status                  Verify existing storage, ACL and setup journal (read-only)',
  '  host start                      Start the diagnostic-only loopback HTTP Host',
  '  host status                     Inspect diagnostic Host supervisor and endpoint state',
  '  host stop                       Request shutdown of the diagnostic-only HTTP Host',
  '  uninstall [options]             Inventory, then optionally remove verified RCommander-owned data',
  '  reset [options]                 Remove verified RCommander-owned data but retain installed package files',
  '  help                            Show this help',
  '',
  'Options:',
  '  -h, --help                      Show help; does not initialize or modify user data',
  '      --version                   Print version; does not run diagnostics',
  '      --json                      Emit schema-versioned JSON (doctor/status only)',
  '      --confirm                   Confirm product-data deletion (uninstall/reset only)',
  '      --delete-runtime-credential Also delete the exact RCommander runtime credential; requires --confirm',
  '',
  'Command details:',
  '  guide opens the bundled offline HTML guide in the default browser.',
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
  '  watchdog monitors the local health endpoint and remote control-plane heartbeat.',
  '  Watchdog is disabled by default; enable it explicitly after validating the installation.',
  '  Watchdog recovery is deferred while outbound network connectivity is unavailable.',
  '  host start/status/stop control a separate diagnostic HTTP Host exposing system_info only.',
  '  The diagnostic HTTP endpoint is unauthenticated and must not be exposed through a tunnel.',
  '  uninstall/reset first perform a dry-run inventory. Without --confirm no deletion occurs.',
  '  --delete-runtime-credential is separate, opt-in and limited to the exact RCommander target.',
  '',
  'Not yet provided by this CLI:',
  '  RCommander package self-update; use npm for package installation/update/removal.',
  '  Windows service, scheduled task or login startup persistence.',
  '  Watchdog runs as a managed user process while the production tunnel is active.',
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
  '  rcommander guide',
  '  rcommander doctor',
  '  rcommander status --json',
  '  rcommander tunnel doctor',
  '  rcommander tunnel status',
  '  rcommander watchdog status',
  '  rcommander watchdog enable',
  '  rcommander watchdog disable',
  '  rcommander start',
  '  rcommander stop',
  '  rcommander restart',
  '  rcommander setup',
  '  rcommander storage status',
  '  rcommander host status',
  '  rcommander uninstall',
  '  rcommander uninstall --confirm',
  ''
].join('\n') + '\n';

export function renderDiagnostics(report: DiagnosticReport, compact = false): string {
  const lines = [
    compact ? 'RCommander status' : 'RCommander doctor',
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
