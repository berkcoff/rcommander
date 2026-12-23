import { RCOMMANDER_VERSION } from './version.js';

export { RCOMMANDER_VERSION };

export interface BootstrapStatus {
  status: 'ok';
  service: 'rcommander';
  version: string;
  capabilities: {
    filesystem: boolean;
    commands: boolean;
    secrets: false;
    processes: true;
    resources: boolean;
    desktop: boolean;
    git: true;
    mcpServerManager: true;
    promptsSkills: true;
  };
  note: string;
}

export function getBootstrapStatus(): BootstrapStatus {
  return {
    status: 'ok',
    service: 'rcommander',
    version: RCOMMANDER_VERSION,
    capabilities: {
      filesystem: true,
      commands: process.platform === 'win32',
      secrets: false,
      processes: true,
      resources: process.platform === 'win32',
      desktop: process.platform === 'win32',
      git: true,
      mcpServerManager: true,
      promptsSkills: true
    },
    note: 'system_info, fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash, powershell_execute, process_list, process_details, process_start, process_wait, process_terminate, resource_cpu, resource_memory, resource_storage, resource_network_interfaces, resource_network_connections, service_list, service_details, service_control, environment_list, environment_get, environment_set, environment_delete and system_config, git_status, git_diff, git_log, git_branch_list, git_branch_create, git_branch_switch, git_branch_delete, git_stage, git_unstage, git_commit, dev_environment, dev_project_scripts, dev_run_script, package_manager_discover, npm_package_list, npm_package_install, npm_package_remove, npm_package_update, npm_package_outdated, choco_package_list, choco_package_install, choco_package_upgrade and choco_package_uninstall, desktop_monitors, desktop_windows, desktop_screenshot, desktop_window_focus, desktop_window_control, desktop_mouse and desktop_keyboard, mcp_server_list, mcp_server_configure, mcp_server_enable, mcp_server_disable, mcp_server_remove, mcp_server_start, mcp_server_stop, mcp_server_restart, mcp_server_status, mcp_server_refresh, mcp_server_tools_list, prompt_list, prompt_get, prompt_create, prompt_update, prompt_set_enabled, prompt_delete, skill_list, skill_get, skill_create, skill_update, skill_set_enabled, skill_delete, ai_context_adapter_list and ai_context_render are registered. Dynamically aggregated upstream tools use the mcp_<serverId>__<toolName> namespace. All operations run under the launching operating-system account and remain subject to native operating-system permissions.'
  };
}
