import { afterEach, describe, expect, it, mock } from 'bun:test';
import { homedir } from 'os';
import { join } from 'path';

mock.module('../../src/shared/SettingsDefaultsManager.js', () => ({
  SettingsDefaultsManager: {
    get: (key: string) => {
      if (key === 'CLAUDE_MEM_DATA_DIR') return join(homedir(), '.claude-mem');
      return '';
    },
    loadFromFile: () => ({
      CLAUDE_MEM_CONTEXT_SHOW_TERMINAL_OUTPUT: 'false',
    }),
  },
}));

mock.module('../../src/shared/worker-utils.js', () => ({
  ensureWorkerRunning: () => Promise.resolve(true),
  getWorkerPort: () => 37777,
  getWorkerHost: () => '127.0.0.1',
  workerHttpRequest: (apiPath: string) => Promise.resolve({
    ok: true,
    text: () => Promise.resolve(`# Context for ${apiPath}`),
  }),
}));

describe('Gemini cross-platform context', () => {
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
  });

  it('requests shared project context without a gemini-only platform filter', async () => {
    const { contextHandler } = await import('../../src/cli/handlers/context.js');

    const result = await contextHandler.execute({
      sessionId: 'gemini-cross-1',
      cwd: '/Users/chenxuanyu/OpenSource/claude-mem',
      platform: 'gemini-cli',
    });

    expect(result.hookSpecificOutput?.hookEventName).toBe('SessionStart');
    expect(result.hookSpecificOutput?.additionalContext).toContain('/api/context/inject?projects=claude-mem');
    expect(result.hookSpecificOutput?.additionalContext).not.toContain('platformSource=');
  });
});
