import { parseArgs } from 'node:util';
import { CliError, type CliInvocation } from './cli-contracts.js';

const COMMANDS = new Set(['help', 'guide', 'version', 'doctor', 'status', 'start', 'stop', 'restart', 'setup', 'uninstall', 'reset']);
const STORAGE_COMMANDS = new Set(['init', 'status']);
const HOST_COMMANDS = new Set(['start', 'status', 'stop']);
const TUNNEL_COMMANDS = new Set(['doctor', 'status', 'install', 'rollback']);
const WATCHDOG_COMMANDS = new Set(['status', 'enable', 'disable', 'logs']);

export function parseCliArguments(argv: string[]): CliInvocation {
  const parsed = (() => {
    try {
      return parseArgs({
        args: argv,
        options: {
          help: { type: 'boolean', short: 'h' },
          version: { type: 'boolean' },
          json: { type: 'boolean' },
          confirm: { type: 'boolean' },
          'delete-runtime-credential': { type: 'boolean' }
        },
        allowPositionals: true,
        strict: true,
        tokens: true
      });
    } catch {
      throw new CliError('CLI_INVALID_ARGUMENTS', 'Arguments are invalid. Run "rcommander --help" to see supported commands and options.');
    }
  })();

  const seen = new Set<string>();
  for (const token of parsed.tokens ?? []) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new CliError('CLI_INVALID_ARGUMENTS', 'An option may be specified only once.');
    seen.add(token.name);
  }
  if (parsed.positionals.length > 2) throw new CliError('CLI_INVALID_ARGUMENTS', 'Only one command and one subcommand may be specified. Run "rcommander --help".');

  const [first, second] = parsed.positionals;
  let command: CliInvocation['command'] | undefined;
  if (first === 'storage') {
    if (second === undefined || !STORAGE_COMMANDS.has(second)) {
      throw new CliError('CLI_INVALID_ARGUMENTS', 'Use "rcommander storage init" or "rcommander storage status".');
    }
    command = second === 'init' ? 'storage-init' : 'storage-status';
  } else if (first === 'host') {
    if (second === undefined || !HOST_COMMANDS.has(second)) {
      throw new CliError('CLI_INVALID_ARGUMENTS', 'Use "rcommander host start", "rcommander host status" or "rcommander host stop".');
    }
    command = ('host-' + second) as CliInvocation['command'];
  } else if (first === 'tunnel') {
    if (second === undefined || !TUNNEL_COMMANDS.has(second)) {
      throw new CliError('CLI_INVALID_ARGUMENTS', 'Use "rcommander tunnel install", "rcommander tunnel doctor", "rcommander tunnel status" or "rcommander tunnel rollback".');
    }
    command = ('tunnel-' + second) as CliInvocation['command'];
  } else if (first === 'watchdog') {
    if (second === undefined || !WATCHDOG_COMMANDS.has(second)) {
      throw new CliError('CLI_INVALID_ARGUMENTS', 'Use "rcommander watchdog status|enable|disable|logs".');
    }
    command = ('watchdog-' + second) as CliInvocation['command'];
  } else {
    if (second !== undefined || (first !== undefined && !COMMANDS.has(first))) {
      throw new CliError('CLI_UNKNOWN_COMMAND', 'Unknown command. Run "rcommander --help" to see supported commands.');
    }
    command = first as CliInvocation['command'] | undefined;
  }

  const help = parsed.values.help === true;
  const versionFlag = parsed.values.version === true;
  const json = parsed.values.json === true;
  if (help && versionFlag) throw new CliError('CLI_INVALID_ARGUMENTS', 'Use either "--help" or "--version", not both.');
  if (versionFlag && command !== undefined) throw new CliError('CLI_INVALID_ARGUMENTS', '"--version" cannot be combined with a command.');
  if (json && command !== 'doctor' && command !== 'status') throw new CliError('CLI_INVALID_ARGUMENTS', '"--json" is supported only by "doctor" and "status".');
  const confirm = parsed.values.confirm === true;
  const deleteRuntimeCredential = parsed.values['delete-runtime-credential'] === true;
  if ((confirm || deleteRuntimeCredential) && command !== 'uninstall' && command !== 'reset') throw new CliError('CLI_INVALID_ARGUMENTS', 'Confirmation options are supported only by rcommander uninstall/reset.');
  if (deleteRuntimeCredential && !confirm) throw new CliError('CLI_INVALID_ARGUMENTS', '"--delete-runtime-credential" requires the separate explicit "--confirm" action.');
  if ((help || versionFlag) && json) throw new CliError('CLI_INVALID_ARGUMENTS', '"--json" cannot be combined with help or version output.');
  if (help) return { command: 'help', json: false };
  if (versionFlag) return { command: 'version', json: false };
  if (command === undefined) return { command: 'help', json: false };
  return command === 'uninstall' || command === 'reset'
    ? { command, json, confirm, deleteRuntimeCredential }
    : { command, json };
}
