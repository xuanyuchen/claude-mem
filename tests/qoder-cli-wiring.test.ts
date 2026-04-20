import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'fs';

describe('Qoder CLI wiring', () => {
  it('exports the installer from the integrations index', () => {
    const src = readFileSync('src/services/integrations/index.ts', 'utf-8');

    expect(src).toContain("export * from './QoderCliInstaller.js';");
  });

  it('routes qodercli subcommands through worker-service', () => {
    const src = readFileSync('src/services/worker-service.ts', 'utf-8');

    expect(src).toContain("handleQoderCliCommand");
    expect(src).toContain("case 'qodercli'");
  });

  it('registers qodercli in the platform adapter switch', () => {
    const src = readFileSync('src/cli/adapters/index.ts', 'utf-8');

    expect(src).toContain("case 'qodercli'");
    expect(src).toContain('qoderCliAdapter');
  });

  it('offers qodercli in npx install and help text', () => {
    const installSrc = readFileSync('src/npx-cli/commands/install.ts', 'utf-8');
    const helpSrc = readFileSync('src/npx-cli/index.ts', 'utf-8');

    expect(installSrc).toContain("case 'qodercli'");
    expect(helpSrc).toContain('qodercli');
  });

  it('cleans up qodercli during uninstall', () => {
    const src = readFileSync('src/npx-cli/commands/uninstall.ts', 'utf-8');

    expect(src).toContain('Qoder CLI');
    expect(src).toContain('uninstallQoderCli');
  });

  it('marks qodercli as a detected supported IDE', () => {
    const src = readFileSync('src/npx-cli/commands/ide-detection.ts', 'utf-8');

    expect(src).toContain("id: 'qodercli'");
    expect(src).toContain("label: 'Qoder CLI'");
    expect(src).toContain("supported: true");
    expect(src).toContain("join(home, '.qoder')");
  });
});
