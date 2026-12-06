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
    resources: true;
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
      resources: true,
      desktop: false,
      git: true
    },
    note: 'system_info, fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash, powershell_execute, process_list, process_details, process_start, process_wait, process_terminate, resource_cpu, resource_memory, resource_storage, resource_network_interfaces, resource_network_connections, service_list, service_details, service_control, environment_list, environment_get, environment_set, environment_delete and system_config are registered. All operations run under the Zone MCP Windows process account and remain subject to Windows permissions.'
  };
}
