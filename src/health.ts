export const ZONE_MCP_VERSION = '0.1.0';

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
    note: 'Stage 1 protocol smoke test only; operating-system access is disabled.'
  };
}
