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
    note: 'system_info, fs_list, fs_search and powershell_execute are registered. Filesystem and command execution run under the Zone MCP Windows process account and remain subject to Windows permissions.'
  };
}
