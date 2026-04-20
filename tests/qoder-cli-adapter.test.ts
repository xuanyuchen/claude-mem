import { describe, expect, it } from 'bun:test';

import { qoderCliAdapter } from '../src/cli/adapters/qoder-cli.js';

describe('qoderCliAdapter normalizeInput', () => {
  it('normalizes UserPromptSubmit payloads for session initialization', () => {
    const input = qoderCliAdapter.normalizeInput({
      session_id: 'qoder-session-1',
      cwd: '/repo/project',
      hook_event_name: 'UserPromptSubmit',
      prompt: 'Implement the feature',
      transcript_path: '/tmp/qoder.jsonl',
    });

    expect(input.sessionId).toBe('qoder-session-1');
    expect(input.cwd).toBe('/repo/project');
    expect(input.prompt).toBe('Implement the feature');
    expect(input.transcriptPath).toBe('/tmp/qoder.jsonl');
    expect(input.metadata?.hook_event_name).toBe('UserPromptSubmit');
  });

  it('normalizes PostToolUse payloads for observation capture', () => {
    const input = qoderCliAdapter.normalizeInput({
      session_id: 'qoder-session-2',
      cwd: '/repo/project',
      hook_event_name: 'PostToolUse',
      tool_name: 'Write',
      tool_input: { file_path: '/repo/project/src/app.ts', content: 'const a = 1;' },
      tool_response: 'File written successfully',
      transcript_path: '/tmp/qoder.jsonl',
    });

    expect(input.toolName).toBe('Write');
    expect(input.toolInput).toEqual({ file_path: '/repo/project/src/app.ts', content: 'const a = 1;' });
    expect(input.toolResponse).toBe('File written successfully');
    expect(input.metadata?.hook_event_name).toBe('PostToolUse');
  });

  it('normalizes PostToolUseFailure payloads and preserves error metadata', () => {
    const input = qoderCliAdapter.normalizeInput({
      session_id: 'qoder-session-3',
      cwd: '/repo/project',
      hook_event_name: 'PostToolUseFailure',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
      error: 'Command exited with non-zero status code 1',
      transcript_path: '/tmp/qoder.jsonl',
    });

    expect(input.toolName).toBe('Bash');
    expect(input.toolInput).toEqual({ command: 'npm test' });
    expect(input.toolResponse).toEqual({
      _error: 'Command exited with non-zero status code 1',
      _failed: true,
    });
    expect(input.metadata?.error).toBe('Command exited with non-zero status code 1');
  });

  it('normalizes Stop payloads and preserves stop metadata', () => {
    const input = qoderCliAdapter.normalizeInput({
      session_id: 'qoder-session-4',
      cwd: '/repo/project',
      hook_event_name: 'Stop',
      transcript_path: '/tmp/qoder.jsonl',
      stop_hook_active: true,
      last_assistant_message: 'I finished the task.',
    });

    expect(input.sessionId).toBe('qoder-session-4');
    expect(input.transcriptPath).toBe('/tmp/qoder.jsonl');
    expect(input.metadata?.stop_hook_active).toBe(true);
    expect(input.metadata?.last_assistant_message).toBe('I finished the task.');
  });
});

describe('qoderCliAdapter formatOutput', () => {
  it('formats additionalContext for UserPromptSubmit hook output', () => {
    const output = qoderCliAdapter.formatOutput({
      continue: true,
      suppressOutput: true,
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: 'Remember to reuse the existing logger.',
      },
    });

    expect(output).toEqual({
      continue: true,
      suppressOutput: true,
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: 'Remember to reuse the existing logger.',
      },
    });
  });

  it('formats stop decisions using qoder stop-hook fields', () => {
    const output = qoderCliAdapter.formatOutput({
      continue: true,
      suppressOutput: true,
      systemMessage: 'Tests are still failing.',
      hookSpecificOutput: {
        hookEventName: 'Stop',
        additionalContext: '',
      },
      exitCode: 2,
    });

    expect(output).toEqual({
      continue: true,
      suppressOutput: true,
      decision: 'block',
      reason: 'Tests are still failing.',
    });
  });
});
