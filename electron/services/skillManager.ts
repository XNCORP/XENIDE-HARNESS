// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as fs from 'fs';
import { safeReadTrustedFile } from './workspaceTrust';
import * as path from 'path';
import * as os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { SkillItem } from '../types';
import { assertPublicUrl } from './netGuard';

const execFileAsync = promisify(execFile);

function sanitizeSkillFolderName(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/^\//, '')
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/^\.+/, '');
  if (!clean || clean === '.' || clean === '..') {
    return 'skill';
  }
  return clean;
}

function copyDirWithoutGitOrSymlinks(src: string, dest: string) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git' || entry.isSymbolicLink()) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirWithoutGitOrSymlinks(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function validateSkillGitUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('-') || /[\s"'`;&|<>()$\r\n]/.test(trimmed)) {
    throw new Error(`Invalid skill repository URL: '${rawUrl}'`);
  }
  if (/^ext::/i.test(trimmed)) {
    throw new Error(`Invalid skill repository URL: '${rawUrl}'`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid skill repository URL: '${rawUrl}'`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Invalid skill repository URL protocol '${parsed.protocol}' (https: required)`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Invalid skill repository URL: embedded credentials are not allowed');
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  if (!parsed.pathname.endsWith('.git')) {
    parsed.pathname = `${parsed.pathname}.git`;
  }
  return parsed.toString();
}

const SKILL_DIR_CACHE = new Map<string, { signature: string; items: SkillItem[] }>();

export function clearSkillCache(): void {
  SKILL_DIR_CACHE.clear();
}

export class SkillManager {
  public static parseFrontmatter(rawContent: string): { name?: string; description?: string; body: string } {
    const fmMatch = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    if (fmMatch) {
      const yamlBlock = fmMatch[1];
      const body = fmMatch[2].trim();
      let name: string | undefined;
      let description: string | undefined;

      for (const line of yamlBlock.split('\n')) {
        const trimmed = line.trim();
        const colonIdx = trimmed.indexOf(':');
        if (colonIdx > 0) {
          const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
          const val = trimmed.slice(colonIdx + 1).trim().replace(/^['"]|['"]$/g, '');
          if (key === 'name') name = val;
          if (key === 'description') description = val;
        }
      }
      return { name, description, body };
    }
    return { body: rawContent.trim() };
  }

  public static getCandidateDirs(workspacePath?: string): Array<{ dir: string; scope: 'workspace' | 'global' }> {
    const list: Array<{ dir: string; scope: 'workspace' | 'global' }> = [];

    // Global dirs
    const home = os.homedir();
    list.push({ dir: path.join(home, '.xenide', 'skills'), scope: 'global' });
    list.push({ dir: path.join(home, '.xcode', 'skills'), scope: 'global' });
    list.push({ dir: path.join(home, '.claude', 'skills'), scope: 'global' });

    // Workspace dirs
    if (workspacePath) {
      list.push({ dir: path.join(workspacePath, '.xenide', 'skills'), scope: 'workspace' });
      list.push({ dir: path.join(workspacePath, '.xcode', 'skills'), scope: 'workspace' });
      list.push({ dir: path.join(workspacePath, '.claude', 'skills'), scope: 'workspace' });
    }

    return list;
  }

  public static listSkills(workspacePath?: string, options?: { includeWorkspaceSkills?: boolean }): SkillItem[] {
    const includeWorkspace = options?.includeWorkspaceSkills !== false;
    const candidateDirs = this.getCandidateDirs(includeWorkspace ? workspacePath : undefined);
    const skillsByName = new Map<string, SkillItem>();

    for (const { dir, scope } of candidateDirs) {
      if (scope === 'workspace' && !includeWorkspace) continue;
      if (!fs.existsSync(dir)) continue;
      try {
        if (fs.lstatSync(dir).isSymbolicLink()) continue;
      } catch {
        continue;
      }

      let entries: fs.Dirent[] = [];
      let dirSig = '';
      try {
        const dirStat = fs.statSync(dir);
        entries = fs.readdirSync(dir, { withFileTypes: true });
        const childSigs: string[] = [];
        for (const e of entries) {
          if (e.isSymbolicLink() || !e.isDirectory()) continue;
          const sd = path.join(dir, e.name);
          let fileSig = '0';
          for (const c of ['SKILL.md', 'skill.md', 'README.md']) {
            const tp = path.join(sd, c);
            try {
              const st = fs.statSync(tp);
              fileSig = `${c}:${st.mtimeMs}:${st.size}`;
              break;
            } catch {}
          }
          childSigs.push(`${e.name}=${fileSig}`);
        }
        dirSig = `${dirStat.mtimeMs}|${childSigs.join(';')}`;
        const cached = SKILL_DIR_CACHE.get(`${scope}:${dir}`);
        if (cached && cached.signature === dirSig) {
          for (const item of cached.items) {
            if (!skillsByName.has(item.name) || scope === 'workspace') {
              skillsByName.set(item.name, item);
            }
          }
          continue;
        }
      } catch {
        continue;
      }

      const dirItems: SkillItem[] = [];
      for (const entry of entries) {
        if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
        const skillDir = path.join(dir, entry.name);
        try {
          if (fs.lstatSync(skillDir).isSymbolicLink()) continue;
        } catch {
          continue;
        }

        // Find SKILL.md or variations
        const candidates = ['SKILL.md', 'skill.md', 'README.md'];
        let skillFilePath: string | null = null;
        for (const c of candidates) {
          const testPath = path.join(skillDir, c);
          if (fs.existsSync(testPath)) {
            skillFilePath = testPath;
            break;
          }
        }

        if (!skillFilePath) continue;

        try {
          const SKILL_MAX_BYTES = 50 * 1024;
          const safeRead = safeReadTrustedFile(skillFilePath, skillDir, SKILL_MAX_BYTES);
          if (safeRead.content === null) continue;
          const raw = safeRead.content;
          const { name, description, body } = this.parseFrontmatter(raw);
          const skillName = (name || entry.name).toLowerCase();
          const skillDesc = description || body.slice(0, 160).replace(/[#*`\r\n]/g, ' ').trim();

          const item: SkillItem = {
            name: skillName,
            description: skillDesc,
            path: skillDir,
            scope,
            content: body || raw,
          };

          dirItems.push(item);
          // Workspace scope overrides global scope if already present
          if (!skillsByName.has(skillName) || scope === 'workspace') {
            skillsByName.set(skillName, item);
          }
        } catch {
          // Ignore read errors
        }
      }
      if (dirSig) {
        SKILL_DIR_CACHE.set(`${scope}:${dir}`, { signature: dirSig, items: dirItems });
      }
    }

    return Array.from(skillsByName.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  public static getSkill(name: string, workspacePath?: string): SkillItem | null {
    const normalized = name.toLowerCase().replace(/^\//, '');
    const all = this.listSkills(workspacePath);
    return all.find((s) => s.name === normalized) || null;
  }

  public static async installSkill(params: {
    url: string;
    workspacePath?: string;
    global?: boolean;
  }): Promise<{ success: boolean; installedSkills: string[]; message: string }> {
    const rawUrl = params.url.trim();
    if (!rawUrl) {
      throw new Error('A skill URL or repository is required.');
    }

    // Determine target directory
    const targetBaseDir = params.global || !params.workspacePath
      ? path.join(os.homedir(), '.xenide', 'skills')
      : path.join(params.workspacePath, '.xenide', 'skills');

    fs.mkdirSync(targetBaseDir, { recursive: true });

    // Temp folder for git clone
    const tempDir = path.join(os.tmpdir(), `xenide_skill_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

    const cloneUrl = validateSkillGitUrl(rawUrl);
    await assertPublicUrl(cloneUrl);

    try {
      await execFileAsync('git', ['clone', '--depth', '1', '--', cloneUrl, tempDir], {
        windowsHide: true,
        timeout: 60000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: 'never',
        },
      });

      // Find skills inside temp directory
      const installed: string[] = [];

      // Check if skills subfolder exists (e.g. skills/unslop/SKILL.md)
      const skillsSubfolder = path.join(tempDir, 'skills');
      if (fs.existsSync(skillsSubfolder)) {
        const subEntries = fs.readdirSync(skillsSubfolder, { withFileTypes: true });
        for (const sub of subEntries) {
          if (sub.isDirectory() && !sub.isSymbolicLink()) {
            const subSkillPath = path.join(skillsSubfolder, sub.name);
            if (fs.existsSync(path.join(subSkillPath, 'SKILL.md')) || fs.existsSync(path.join(subSkillPath, 'skill.md'))) {
              const folderName = sanitizeSkillFolderName(sub.name);
              const destDir = path.join(targetBaseDir, folderName);
              copyDirWithoutGitOrSymlinks(subSkillPath, destDir);
              installed.push(folderName);
            }
          }
        }
      }

      // If no subfolder skill found, check root for SKILL.md
      if (installed.length === 0) {
        if (fs.existsSync(path.join(tempDir, 'SKILL.md')) || fs.existsSync(path.join(tempDir, 'skill.md'))) {
          // Derive repo name safely
          const urlObj = new URL(cloneUrl);
          const rawRepoName = urlObj.pathname.split('/').filter(Boolean).pop()?.replace(/\.git$/i, '') || 'skill';
          const folderName = sanitizeSkillFolderName(rawRepoName);
          const destDir = path.join(targetBaseDir, folderName);
          copyDirWithoutGitOrSymlinks(tempDir, destDir);
          installed.push(folderName);
        }
      }

      if (installed.length === 0) {
        throw new Error('No SKILL.md or valid skill package found in the repository.');
      }

      return {
        success: true,
        installedSkills: installed,
        message: `Successfully installed ${installed.length} skill(s): ${installed.join(', ')}`,
      };
    } catch (err: any) {
      throw new Error(`Failed to install skill from ${rawUrl}: ${err.message}`);
    } finally {
      // Clean up temp
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {}
    }
  }

  public static deleteSkill(params: {
    name: string;
    workspacePath?: string;
    global?: boolean;
  }): boolean {
    const rawName = params.name.trim().toLowerCase().replace(/^\//, '');
    if (!rawName || rawName === '.' || rawName === '..' || /[\\/]/.test(rawName) || rawName.includes('..')) {
      throw new Error(`Invalid skill name: '${params.name}'`);
    }
    const candidateDirs = params.global || !params.workspacePath
      ? [path.join(os.homedir(), '.xenide', 'skills'), path.join(os.homedir(), '.xcode', 'skills')]
      : [path.join(params.workspacePath, '.xenide', 'skills'), path.join(params.workspacePath, '.xcode', 'skills')];

    let deleted = false;
    for (const dir of candidateDirs) {
      if (!fs.existsSync(dir)) continue;
      const realDir = fs.realpathSync.native(dir);
      const target = path.resolve(realDir, rawName);
      if (target !== realDir && target.startsWith(realDir + path.sep) && fs.existsSync(target)) {
        try {
          fs.rmSync(target, { recursive: true, force: true });
          deleted = true;
        } catch {}
      }
    }
    return deleted;
  }
}
