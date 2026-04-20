import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { homedir } from 'os';
import { join } from 'path';

mock.module('../../src/shared/SettingsDefaultsManager.js', () => ({
  SettingsDefaultsManager: {
    get: (key: string) => {
      if (key === 'CLAUDE_MEM_DATA_DIR') return join(homedir(), '.claude-mem');
      return '';
    },
    getInt: () => 0,
    loadFromFile: () => ({
      CLAUDE_MEM_EXCLUDED_PROJECTS: [],
      CLAUDE_MEM_SEMANTIC_INJECT: 'false',
    }),
  },
}));

mock.module('../../src/shared/worker-utils.js', () => ({
  ensureWorkerRunning: () => Promise.resolve(true),
  getWorkerPort: () => 37777,
  workerHttpRequest: (apiPath: string, options?: any) => {
    const url = `http://127.0.0.1:37777${apiPath}`;
    return globalThis.fetch(url, {
      method: options?.method ?? 'GET',
      headers: options?.headers,
      body: options?.body,
    });
  },
}));

mock.module('../../src/utils/project-filter.js', () => ({
  isProjectExcluded: () => false,
}));

import { logger } from '../../src/utils/logger.js';

let loggerSpies: ReturnType<typeof spyOn>[] = [];

beforeEach(() => {
  loggerSpies = [
    spyOn(logger, 'info').mockImplementation(() => {}),
    spyOn(logger, 'debug').mockImplementation(() => {}),
    spyOn(logger, 'warn').mockImplementation(() => {}),
    spyOn(logger, 'error').mockImplementation(() => {}),
    spyOn(logger, 'failure').mockImplementation(() => {}),
  ];
});

afterEach(() => {
  loggerSpies.forEach(spy => spy.mockRestore());
});

describe('Qoder reinjection', () => {
  it('returns standard qoder context as additionalContext during session-init', async () => {
    const fetchedUrls: string[] = [];

    const mockFetch = mock((url: string | URL | Request) => {
      const urlStr = typeof url === 'string' ? url : url.toString();
      fetchedUrls.push(urlStr);

      if (urlStr.includes('/api/sessions/init')) {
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

      if (urlStr.includes('/sessions/42/init')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ status: 'initialized' }),
        });
      }

      if (urlStr.includes('/api/context/inject?project=claude-mem')) {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve('# Prior Qoder Memory\n\nRecovered details from last session.'),
        });
      }

      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ context: '', count: 0 }),
      });
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = mockFetch as any;

    try {
      const { sessionInitHandler } = await import('../../src/cli/handlers/session-init.js');

      const result = await sessionInitHandler.execute({
        sessionId: 'qoder-session-1',
        cwd: '/Users/chenxuanyu/OpenSource/claude-mem',
        prompt: 'Continue qoder hook implementation with prior memory',
        platform: 'qodercli',
      });

      expect(result.continue).toBe(true);
      expect(result.suppressOutput).toBe(true);
      expect(result.hookSpecificOutput?.hookEventName).toBe('UserPromptSubmit');
      expect(result.hookSpecificOutput?.additionalContext).toContain('Prior Qoder Memory');
      expect(
        fetchedUrls.some(url => url.includes('/api/context/inject?project=claude-mem'))
      ).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
