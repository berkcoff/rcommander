import { ZONE_MCP_VERSION } from './version.js';

export { ZONE_MCP_VERSION };

export interface BootstrapStatus {
  status: 'ok';
  service: 'zone-mcp';
  version: string;
  capabilities: {
    filesystem: false;
    commands: false;
    secrets: false;
    processes: false;
    desktop: false;
    git: false;
  };
  note: string;
}

export function getBootstrapStatus(): BootstrapStatus {
  return {
    status: 'ok',
    service: 'zone-mcp',
    version: ZONE_MCP_VERSION,
    capabilities: {
      filesystem: false,
      commands: false,
      secrets: false,
      processes: false,
      desktop: false,
      git: false
    },
    note: 'Stage 2 security foundations are implemented; only the diagnostic MCP tool is registered and all operating-system capabilities remain disabled.'
  };
}
