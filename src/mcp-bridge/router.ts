import type { Tool } from '@modelcontextprotocol/client';
import type { BridgeToolDescriptor, ServerId, UpstreamGeneration } from './contracts.js';
import { UpstreamSession } from './upstream-session.js';
export class BridgeRouterError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'BridgeRouterError'; }
}
export class ToolRouter {
  constructor(private readonly resolveSession: (serverId: ServerId, generation: UpstreamGeneration) => UpstreamSession | undefined) {}
  async call(descriptor: BridgeToolDescriptor | undefined, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    if (!descriptor) throw new BridgeRouterError('BRIDGE_TOOL_NOT_FOUND');
    const session = this.resolveSession(descriptor.serverId, descriptor.upstreamGeneration);
    if (!session) throw new BridgeRouterError('BRIDGE_ROUTE_UNAVAILABLE');
    try { return await session.callTool(descriptor.originalName, args, descriptor.definition as Tool, signal); }
    catch { throw new BridgeRouterError('BRIDGE_UPSTREAM_CALL_FAILED'); }
  }
}
