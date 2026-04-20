import type { PlatformAdapter, HookResult } from '../types.js';

export const qoderCliAdapter: PlatformAdapter = {
  normalizeInput(raw) {
    const r = (raw ?? {}) as any;

    const metadata: Record<string, unknown> = {};
    if (r.hook_event_name) metadata.hook_event_name = r.hook_event_name;
    if (r.error) metadata.error = r.error;
    if (r.stop_hook_active !== undefined) metadata.stop_hook_active = r.stop_hook_active;
    if (r.last_assistant_message) metadata.last_assistant_message = r.last_assistant_message;

    const toolResponse = r.hook_event_name === 'PostToolUseFailure'
      ? {
          _failed: true,
          _error: r.error,
        }
      : r.tool_response;

    return {
      sessionId: r.session_id,
      cwd: r.cwd ?? process.cwd(),
      prompt: r.prompt,
      toolName: r.tool_name,
      toolInput: r.tool_input,
      toolResponse,
      transcriptPath: r.transcript_path,
      metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
    };
  },

  formatOutput(result) {
    const output: Record<string, unknown> = {
      continue: result.continue ?? true,
    };

    if (result.suppressOutput !== undefined) {
      output.suppressOutput = result.suppressOutput;
    }

    const hookEventName = result.hookSpecificOutput?.hookEventName;
    if (hookEventName && hookEventName !== 'Stop') {
      output.hookSpecificOutput = {
        hookEventName,
        additionalContext: result.hookSpecificOutput?.additionalContext ?? '',
      };
    }

    if ((result.exitCode === 2 || result.systemMessage) && hookEventName === 'Stop') {
      output.decision = 'block';
      output.reason = result.systemMessage ?? 'Stop hook requested additional work.';
    }

    return output;
  },
};

