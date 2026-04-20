import { afterEach, describe, expect, it, mock } from 'bun:test';
import { existsSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import {
  HOOK_NAME,
  QODER_HOOK_EVENT_TO_INTERNAL_EVENT,
  QODER_HOOK_EVENTS,
  buildQoderHookCommand,
  mergeQoderHooksIntoSettings,
  removeQoderAgentsMdContext,
  upsertQoderAgentsMdContext,
} from '../src/services/integrations/QoderCliInstaller.js';

describe('QoderCliInstaller - settings merge', () => {
  it('adds claude-mem lifecycle hooks without deleting unrelated settings', () => {
    const existing = {
      theme: 'dark',
      permissions: {
        allow: ['Read(/repo/**)'],
      },
      hooks: {
        UserPromptSubmit: [
          {
            hooks: [
              {
                name: 'user-hook',
                type: 'command',
                command: '/tmp/user-prompt.sh',
              },
            ],
          },
        ],
      },
    };

    const merged = mergeQoderHooksIntoSettings(existing, '/usr/local/bin/bun', '/tmp/worker-service.cjs');

    expect(merged.theme).toBe('dark');
    expect(merged.permissions.allow).toEqual(['Read(/repo/**)']);
    expect(merged.hooks.UserPromptSubmit).toHaveLength(2);
    expect(merged.hooks.UserPromptSubmit[0].hooks[0].name).toBe('user-hook');
    expect(merged.hooks.UserPromptSubmit[1].hooks[0].name).toBe(HOOK_NAME);
    expect(merged.hooks.PostToolUse).toHaveLength(1);
    expect(merged.hooks.PostToolUseFailure).toHaveLength(1);
    expect(merged.hooks.Stop).toHaveLength(1);
  });

  it('updates an existing claude-mem lifecycle hook in place instead of duplicating it', () => {
    const existing = {
      hooks: {
        Stop: [
          {
            hooks: [
              {
                name: HOOK_NAME,
                type: 'command',
                command: 'old command',
              },
            ],
          },
        ],
      },
    };

    const merged = mergeQoderHooksIntoSettings(existing, '/new/bun', '/new/worker-service.cjs');

    expect(merged.hooks.Stop).toHaveLength(1);
    expect(merged.hooks.Stop[0].hooks).toHaveLength(1);
    expect(merged.hooks.Stop[0].hooks[0].command).toContain('/new/worker-service.cjs');
    expect(merged.hooks.Stop[0].hooks[0].command).not.toBe('old command');
  });

  it('preserves other hook event groups while adding claude-mem lifecycle hooks', () => {
    const existing = {
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [
              {
                name: 'pre-tool-hook',
                type: 'command',
                command: '/tmp/pre-tool.sh',
              },
            ],
          },
        ],
      },
    };

    const merged = mergeQoderHooksIntoSettings(existing, '/usr/local/bin/bun', '/tmp/worker-service.cjs');

    expect(merged.hooks.PreToolUse).toHaveLength(1);
    expect(merged.hooks.PreToolUse[0].hooks[0].name).toBe('pre-tool-hook');
    expect(merged.hooks.UserPromptSubmit).toHaveLength(1);
    expect(merged.hooks.UserPromptSubmit[0].hooks[0].name).toBe(HOOK_NAME);
  });

  it('configures the expected qoder lifecycle events', () => {
    const merged = mergeQoderHooksIntoSettings({}, '/usr/local/bin/bun', '/tmp/worker-service.cjs');

    expect(Object.keys(merged.hooks).sort()).toEqual(QODER_HOOK_EVENTS.slice().sort());
  });

  it('maps each configured qoder event to the expected claude-mem internal event', () => {
    expect(QODER_HOOK_EVENT_TO_INTERNAL_EVENT).toEqual({
      UserPromptSubmit: 'session-init',
      PostToolUse: 'observation',
      PostToolUseFailure: 'observation',
      Stop: 'summarize',
    });
  });
});

describe('QoderCliInstaller - hook command generation', () => {
  it('builds a hook command that routes through worker-service.cjs', () => {
    const command = buildQoderHookCommand('/usr/local/bin/bun', '/tmp/worker-service.cjs', 'PostToolUse');

    expect(command).toContain('/usr/local/bin/bun');
    expect(command).toContain('/tmp/worker-service.cjs');
    expect(command).toContain('hook qodercli observation');
  });
});

describe('QoderCliInstaller - AGENTS.md context management', () => {
  it('inserts a claude-mem tagged block into an empty AGENTS.md', () => {
    const updated = upsertQoderAgentsMdContext('', 'Hello from memory');

    expect(updated).toContain('<claude-mem-context>');
    expect(updated).toContain('Hello from memory');
    expect(updated).toContain('# Memory Context');
  });

  it('preserves user-authored content outside the claude-mem tags', () => {
    const original = `# User Notes\n\nKeep this section.\n`;

    const updated = upsertQoderAgentsMdContext(original, 'Fresh memory');

    expect(updated).toContain('# User Notes');
    expect(updated).toContain('Keep this section.');
    expect(updated).toContain('Fresh memory');
  });

  it('removes only the claude-mem block during cleanup', () => {
    const original = `# User Notes\n\nKeep this section.\n\n<claude-mem-context>\n# Memory Context\n\nRemove me\n</claude-mem-context>\n`;

    const cleaned = removeQoderAgentsMdContext(original);

    expect(cleaned).toContain('# User Notes');
    expect(cleaned).toContain('Keep this section.');
    expect(cleaned).not.toContain('<claude-mem-context>');
    expect(cleaned).not.toContain('Remove me');
  });

  it('leaves AGENTS.md unchanged when no claude-mem block exists', () => {
    const original = `# User Notes\n\nKeep this section.\n`;

    const cleaned = removeQoderAgentsMdContext(original);

    expect(cleaned).toBe(original);
  });
});

describe('QoderCliInstaller - context sync', () => {
  const originalHome = process.env.HOME;

  afterEach(() => {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
  });

  it('writes fetched qoder context into ~/.qoder/AGENTS.md', async () => {
    const tempHome = path.join(tmpdir(), `qoder-installer-home-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    process.env.HOME = tempHome;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(() => Promise.resolve({
      ok: true,
      text: () => Promise.resolve('# Synced Context\n\nRecovered from worker.'),
    })) as any;

    try {
      const { getQoderAgentsMdPath, syncQoderContextToAgentsMd } = await import('../src/services/integrations/QoderCliInstaller.js');

      const context = await syncQoderContextToAgentsMd(37777, 'claude-mem');
      const agentsPath = getQoderAgentsMdPath();

      expect(context).toContain('Synced Context');
      expect(existsSync(agentsPath)).toBe(true);
      const agentsContent = readFileSync(agentsPath, 'utf-8');
      expect(agentsContent).toContain('<claude-mem-context>');
      expect(agentsContent).toContain('# Memory Context');
    } finally {
      globalThis.fetch = originalFetch;
      rmSync(tempHome, { recursive: true, force: true });
    }
  });
});
