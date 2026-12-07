const SENSITIVE_RUNTIME_ENVIRONMENT_KEYS = ['CONTROL_PLANE_API_KEY'] as const;

/**
 * Remove tunnel bootstrap credentials from the MCP Host process before tools
 * are initialized. The Tunnel Client parent retains its own copy for the
 * control-plane connection; child processes launched by RCommander must not
 * inherit that credential.
 */
export function sanitizeSensitiveEnvironment(environment: NodeJS.ProcessEnv = process.env): void {
  for (const key of SENSITIVE_RUNTIME_ENVIRONMENT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(environment, key)) {
      delete environment[key];
    }
  }
}
