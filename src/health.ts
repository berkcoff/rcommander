import { ZONE_MCP_VERSION } from './version.js';

export { ZONE_MCP_VERSION };

export interface BootstrapStatus {
  status: 'ok';
  service: 'zone-mcp';
  version: string;
  capabilities: {
    filesystem: true;
    commands: true;
    secrets: false;
    processes: true;
    desktop: false;
    git: true;
  };
  note: string;
}

export function getBootstrapStatus(): BootstrapStatus {
  return {
    status: 'ok',
    service: 'zone-mcp',
    version: ZONE_MCP_VERSION,
    capabilities: {
      filesystem: true,
      commands: true,
      secrets: false,
      processes: true,
      desktop: false,
      git: true
    },
    note: 'system_info, fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash, powershell_execute, process_list, process_details, process_start, process_wait and process_terminate are registered. All operations run under the Zone MCP Windows process account and remain subject to Windows permissions.'
  };
}
