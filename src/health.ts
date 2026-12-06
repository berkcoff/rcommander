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
    desktop: true;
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
      desktop: true,
      git: true
    },
    note: 'system_info, fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash, powershell_execute, process_list, process_details, process_start, process_wait, process_terminate, resource_cpu, resource_memory, resource_storage, resource_network_interfaces, resource_network_connections, service_list, service_details, service_control, environment_list, environment_get, environment_set, environment_delete and system_config, git_status, git_diff, git_log, git_branch_list, git_branch_create, git_branch_switch, git_branch_delete, git_stage, git_unstage, git_commit, dev_environment, dev_project_scripts, dev_run_script, package_manager_discover, npm_package_list, npm_package_install, npm_package_remove, npm_package_update, npm_package_outdated, choco_package_list, choco_package_install, choco_package_upgrade and choco_package_uninstall, desktop_monitors, desktop_windows, desktop_screenshot, desktop_window_focus, desktop_window_control, desktop_mouse and desktop_keyboard are registered. All operations run under the Zone MCP Windows process account and remain subject to Windows permissions.'
  };
}
