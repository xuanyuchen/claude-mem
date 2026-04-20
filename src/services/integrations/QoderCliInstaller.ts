import path from 'path';
import { homedir } from 'os';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { logger } from '../../utils/logger.js';
import { findWorkerServicePath, findBunPath } from './CursorHooksInstaller.js';
import { replaceTaggedContent } from '../../utils/claude-md-utils.js';
import { writeAgentsMd } from '../../utils/agents-md-utils.js';

export const HOOK_NAME = 'claude-mem';
export const QODER_HOOK_EVENT_TO_INTERNAL_EVENT: Record<string, string> = {
  UserPromptSubmit: 'session-init',
  PostToolUse: 'observation',
  PostToolUseFailure: 'observation',
  Stop: 'summarize',
};
export const QODER_HOOK_EVENTS = Object.keys(QODER_HOOK_EVENT_TO_INTERNAL_EVENT);

function getQoderConfigDir(): string {
  return path.join(homedir(), '.qoder');
}

function getQoderSettingsPath(): string {
  return path.join(getQoderConfigDir(), 'settings.json');
}

export function getQoderAgentsMdPath(): string {
  return path.join(getQoderConfigDir(), 'AGENTS.md');
}

interface QoderHookEntry {
  name?: string;
  name: string;
  type: 'command';
  command: string;
}

interface QoderHookGroup {
  matcher?: string;
  hooks: QoderHookEntry[];
}

interface QoderSettingsJson {
  hooks?: Record<string, QoderHookGroup[]>;
  [key: string]: any;
}

export function buildQoderHookCommand(bunPath: string, workerServicePath: string, qoderEventName: string): string {
  const internalEvent = QODER_HOOK_EVENT_TO_INTERNAL_EVENT[qoderEventName];
  if (!internalEvent) {
    throw new Error(`Unknown Qoder hook event: ${qoderEventName}`);
  }

  const escapedBunPath = bunPath.replace(/\\/g, '\\\\');
  const escapedWorkerPath = workerServicePath.replace(/\\/g, '\\\\');
  return `"${escapedBunPath}" "${escapedWorkerPath}" hook qodercli ${internalEvent}`;
}

export function mergeQoderHooksIntoSettings(
  existingSettings: QoderSettingsJson,
  bunPath: string,
  workerServicePath: string,
): QoderSettingsJson {
  const settings: QoderSettingsJson = { ...existingSettings };
  const hooks = { ...(settings.hooks ?? {}) };

  for (const qoderEventName of QODER_HOOK_EVENTS) {
    const command = buildQoderHookCommand(bunPath, workerServicePath, qoderEventName);
    const existingGroups = [...(hooks[qoderEventName] ?? [])];

    let replaced = false;
    const nextGroups = existingGroups.map(group => {
      const hookIndex = group.hooks.findIndex(hook => hook.name === HOOK_NAME);
      if (hookIndex === -1) return group;

      replaced = true;
      const nextHooks = [...group.hooks];
      nextHooks[hookIndex] = {
        name: HOOK_NAME,
        type: 'command',
        command,
      };
      return { ...group, hooks: nextHooks };
    });

    if (!replaced) {
      nextGroups.push({
        hooks: [
          {
            name: HOOK_NAME,
            type: 'command',
            command,
          },
        ],
      });
    }

    hooks[qoderEventName] = nextGroups;
  }

  settings.hooks = hooks;
  return settings;
}

export function upsertQoderAgentsMdContext(existingContent: string, contextContent: string): string {
  const contentBlock = `# Memory Context\n\n${contextContent}`;
  return replaceTaggedContent(existingContent, contentBlock);
}

export function removeQoderAgentsMdContext(existingContent: string): string {
  const startTag = '<claude-mem-context>';
  const endTag = '</claude-mem-context>';
  const startIdx = existingContent.indexOf(startTag);
  const endIdx = existingContent.indexOf(endTag);

  if (startIdx === -1 || endIdx === -1) return existingContent;

  const before = existingContent.substring(0, startIdx).replace(/\n+$/, '');
  const after = existingContent.substring(endIdx + endTag.length).replace(/^\n+/, '');
  const finalContent = (before + (after ? '\n\n' + after : '')).trim();
  return finalContent ? `${finalContent}\n` : '';
}

function readQoderSettings(): QoderSettingsJson {
  const settingsPath = getQoderSettingsPath();
  if (!existsSync(settingsPath)) return {};
  return JSON.parse(readFileSync(settingsPath, 'utf-8')) as QoderSettingsJson;
}

function writeQoderSettings(settings: QoderSettingsJson): void {
  mkdirSync(getQoderConfigDir(), { recursive: true });
  writeFileSync(getQoderSettingsPath(), JSON.stringify(settings, null, 2) + '\n');
}

function setupQoderAgentsMdPlaceholder(): void {
  const agentsMdPath = getQoderAgentsMdPath();
  const existingContent = existsSync(agentsMdPath)
    ? readFileSync(agentsMdPath, 'utf-8')
    : '';

  const updatedContent = upsertQoderAgentsMdContext(
    existingContent,
    '*No context yet. Run claude-mem context generation or complete a supported session to populate this section.*',
  );

  mkdirSync(getQoderConfigDir(), { recursive: true });
  writeFileSync(agentsMdPath, updatedContent);
}

export async function syncQoderContextToAgentsMd(
  port: number,
  project: string,
  platformSource?: string,
): Promise<string | null> {
  const params = new URLSearchParams({ project });
  if (platformSource) {
    params.set('platformSource', platformSource);
  }

  const response = await fetch(`http://127.0.0.1:${port}/api/context/inject?${params.toString()}`);

  if (!response.ok) {
    return null;
  }

  const contextText = (await response.text()).trim();
  if (!contextText) {
    return null;
  }

  writeAgentsMd(getQoderAgentsMdPath(), contextText);
  return contextText;
}

export async function installQoderCli(): Promise<number> {
  console.log('\nInstalling Claude-Mem Qoder CLI integration...\n');

  const workerServicePath = findWorkerServicePath();
  if (!workerServicePath) {
    console.error('Could not find worker-service.cjs');
    return 1;
  }

  const bunPath = findBunPath();
  const mergedSettings = mergeQoderHooksIntoSettings(readQoderSettings(), bunPath, workerServicePath);
  writeQoderSettings(mergedSettings);
  setupQoderAgentsMdPlaceholder();

  console.log(`  Merged hooks into ${getQoderSettingsPath()}`);
  console.log(`  Setup context injection in ${getQoderAgentsMdPath()}`);
  console.log('\nConfigured lifecycle hooks: UserPromptSubmit, PostToolUse, PostToolUseFailure, Stop\n');
  return 0;
}

export function uninstallQoderCli(): number {
  console.log('\nUninstalling Claude-Mem Qoder CLI integration...\n');

  const settingsPath = getQoderSettingsPath();
  const agentsMdPath = getQoderAgentsMdPath();

  if (existsSync(settingsPath)) {
    const settings = readQoderSettings();
    if (settings.hooks) {
      for (const qoderEventName of QODER_HOOK_EVENTS) {
        const groups = settings.hooks[qoderEventName] ?? [];
        const filteredGroups = groups
          .map(group => ({ ...group, hooks: group.hooks.filter(hook => hook.name !== HOOK_NAME) }))
          .filter(group => group.hooks.length > 0);

        if (filteredGroups.length > 0) settings.hooks[qoderEventName] = filteredGroups;
        else delete settings.hooks[qoderEventName];
      }
      if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
    }

    writeQoderSettings(settings);
    console.log(`  Removed claude-mem lifecycle hook entries from ${settingsPath}`);
  }

  if (existsSync(agentsMdPath)) {
    const cleaned = removeQoderAgentsMdContext(readFileSync(agentsMdPath, 'utf-8'));
    writeFileSync(agentsMdPath, cleaned);
    console.log(`  Cleaned context section from ${agentsMdPath}`);
  }

  return 0;
}

export function checkQoderCliStatus(): number {
  console.log('\nClaude-Mem Qoder CLI Integration Status\n');

  const settingsPath = getQoderSettingsPath();
  const agentsMdPath = getQoderAgentsMdPath();

  console.log(`Settings: ${existsSync(settingsPath) ? settingsPath : 'Not found'}`);
  if (existsSync(settingsPath)) {
    const settings = readQoderSettings();
    const installedEvents = QODER_HOOK_EVENTS.filter(qoderEventName =>
      (settings.hooks?.[qoderEventName] ?? []).some(group => group.hooks.some(hook => hook.name === HOOK_NAME)),
    );
    console.log(`Lifecycle hooks: ${installedEvents.length > 0 ? installedEvents.join(', ') : 'Not installed'}`);
  }

  if (existsSync(agentsMdPath)) {
    const content = readFileSync(agentsMdPath, 'utf-8');
    console.log(`Context: ${content.includes('<claude-mem-context>') ? 'Active' : 'Missing claude-mem section'}`);
  } else {
    console.log('Context: No ~/.qoder/AGENTS.md found');
  }

  console.log('Mode: Lifecycle hook integration with AGENTS.md context support.');
  return 0;
}

export async function handleQoderCliCommand(subcommand: string, _args: string[]): Promise<number> {
  switch (subcommand) {
    case 'install':
      return installQoderCli();
    case 'uninstall':
      return uninstallQoderCli();
    case 'status':
      return checkQoderCliStatus();
    default:
      console.log(`
Claude-Mem Qoder CLI Integration

Usage: claude-mem qodercli <command>

Commands:
  install             Install Qoder CLI integration
  uninstall           Remove claude-mem Qoder integration
  status              Check installation status
      `);
      return 0;
  }
}
