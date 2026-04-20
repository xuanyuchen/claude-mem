import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

const capturedApiPaths: string[] = [];
const capturedAgentsWrites: Array<{ path: string; content: string }> = [];

mock.module('../src/shared/worker-utils.js', () => ({
  ensureWorkerRunning: () => Promise.resolve(true),
  getWorkerPort: () => 37777,
  getWorkerHost: () => '127.0.0.1',
  workerHttpRequest: (apiPath: string) => {
    capturedApiPaths.push(apiPath);
    if (apiPath.includes('/api/sessions/init')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          sessionDbId: 42,
          promptNumber: 1,
          skipped: false,
          contextInjected: false,
        }),
      });
    }
    if (apiPath.includes('/sessions/42/init')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'initialized' }),
      });
    }
    return Promise.resolve({
      ok: true,
      text: () => Promise.resolve('# Shared cross-platform context'),
    });
  },
}));

mock.module('../src/utils/agents-md-utils.js', () => ({
  writeAgentsMd: (agentsPath: string, content: string) => {
    capturedAgentsWrites.push({ path: agentsPath, content });
  },
}));

mock.module('../src/utils/project-name.js', () => ({
  getProjectContext: () => ({
    primary: 'claude-mem',
    allProjects: ['claude-mem'],
  }),
}));

describe('Codex cross-platform context', () => {
  beforeEach(() => {
    capturedApiPaths.length = 0;
    capturedAgentsWrites.length = 0;
  });

  afterEach(() => {
    capturedApiPaths.length = 0;
    capturedAgentsWrites.length = 0;
  });

  it('updates workspace AGENTS.md from shared project context without a codex-only platform filter', async () => {
    const { TranscriptEventProcessor } = await import('../src/services/transcripts/processor.js');

    const processor = new TranscriptEventProcessor();

    await processor.processEntry(
      {
        type: 'session_meta',
        payload: {
          id: 'codex-cross-1',
          cwd: '/Users/chenxuanyu/OpenSource/claude-mem',
        },
      },
      {
        name: 'codex',
        path: '~/.codex/sessions/**/*.jsonl',
        schema: 'codex',
        context: {
          mode: 'agents',
          updateOn: ['session_start'],
        },
      } as any,
      {
        events: [
          {
            name: 'session-meta',
            match: { path: 'type', equals: 'session_meta' },
            action: 'session_context',
            fields: {
              sessionId: 'payload.id',
              cwd: 'payload.cwd',
            },
          },
          {
            name: 'user-message',
            match: { path: 'type', equals: 'session_meta' },
            action: 'session_init',
            fields: {
              sessionId: 'payload.id',
              cwd: 'payload.cwd',
              prompt: { value: 'Use shared project context' },
            },
          },
        ],
      } as any,
    );

    expect(capturedApiPaths.some(path => path.includes('/api/context/inject?projects=claude-mem'))).toBe(true);
    expect(capturedApiPaths.some(path => path.includes('platformSource='))).toBe(false);
    expect(capturedAgentsWrites).toHaveLength(1);
    expect(capturedAgentsWrites[0].content).toContain('Shared cross-platform context');
  });
});
