// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import * as path from 'path';
import * as fs from 'fs';
import picomatch from 'picomatch';
import { PermissionMode } from '../types';

export type RuleAction = 'allow' | 'ask' | 'deny';

export interface PermissionRule {
  id: string;
  tool: string; // 'run_command', 'write_file', 'edit_file', or '*'
  pattern?: string;
  action: RuleAction;
  description?: string;
}

// Windows reserved device names (case-insensitive, with or without extension)
const RESERVED_DEVICE_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

/**
 * Standard list of sensitive/secret files that must be protected across all modes.
 * Case-insensitive matching with trailing dot/space sanitization.
 */
export function isSecretPath(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false;
  const lastSlash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const base = lastSlash === -1 ? filePath : filePath.slice(lastSlash + 1);
  const cleanBase = sanitizePathSegment(base).toLowerCase();

  // Exact or prefix matches for env and config
  if (cleanBase === '.env' || cleanBase.startsWith('.env.')) return true;
  if (
    cleanBase.endsWith('.pem') ||
    cleanBase.endsWith('.key') ||
    cleanBase.endsWith('.cert') ||
    cleanBase.endsWith('.pfx') ||
    cleanBase.endsWith('.kdbx')
  ) return true;
  if (
    cleanBase.startsWith('id_rsa') ||
    cleanBase.startsWith('id_ed25519') ||
    cleanBase.startsWith('id_ecdsa') ||
    cleanBase === 'known_hosts'
  ) return true;
  if (cleanBase === '.npmrc' || cleanBase === '.netrc') return true;
  if (cleanBase === 'git-credentials') return true;

  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  if (normalized.endsWith('.git/config')) return true;

  // Sensitive directory segments (e.g. .aws, .ssh)
  if (
    normalized.includes('/.aws/') ||
    normalized.includes('/.ssh/') ||
    normalized.startsWith('.aws/') ||
    normalized.startsWith('.ssh/') ||
    normalized === '.aws' ||
    normalized === '.ssh'
  ) return true;

  return false;
}

export const KNOWN_BUILTIN_TOOLS = new Set([
  'read_file', 'write_file', 'edit_file', 'multi_edit',
  'list_dir', 'grep', 'glob', 'todo_write', 'web_fetch',
  'run_command', 'install_skill'
]);

/**
 * Strips Windows-ignored trailing dots and spaces from path segments
 * (e.g., '.env.' or '.env ' becomes '.env')
 */
export function sanitizePathSegment(segment: string): string {
  if (segment === '.' || segment === '..') return segment;
  return segment.replace(/[. ]+$/, '');
}

/**
 * Validates against Alternate Data Streams (ADS), UNC paths, and Windows reserved device names.
 */
export function validatePathTokens(rawPath: string): { valid: boolean; reason?: string } {
  if (!rawPath || typeof rawPath !== 'string') {
    return { valid: false, reason: 'Empty path' };
  }

  // 1. Prohibit UNC network paths (e.g. \\evil\share\x or //evil/share/x)
  if (rawPath.startsWith('\\\\') || rawPath.startsWith('//')) {
    return { valid: false, reason: 'UNC network paths are prohibited.' };
  }

  // 1.1 Prohibit drive-relative paths like C:foo (must be absolute C:\foo or standard relative foo)
  if (/^[a-zA-Z]:[^\\/]/.test(rawPath)) {
    return { valid: false, reason: 'Drive-relative paths (e.g. C:foo) are prohibited.' };
  }

  // 2. Check for Alternate Data Streams (e.g. file.txt::$DATA or file:stream)
  // Allow single drive letter at start (e.g. C:\)
  const withoutDrive = rawPath.replace(/^[a-zA-Z]:/, '');
  if (withoutDrive.includes(':')) {
    return { valid: false, reason: 'Alternate Data Streams (:) are prohibited.' };
  }

  // 3. Check reserved device names in all segments
  const segments = rawPath.split(/[\\/]+/);
  for (const seg of segments) {
    const clean = sanitizePathSegment(seg);
    const stem = clean.split('.')[0].toUpperCase();
    if (RESERVED_DEVICE_NAMES.has(stem)) {
      return { valid: false, reason: `Path contains Windows reserved device name: ${stem}` };
    }
  }

  return { valid: true };
}

/**
 * Resolves a canonical path using fs.realpathSync.native to defeat:
 * - 8.3 short names (PROGRA~1)
 * - Directory traversal (..)
 * - Symlinks & junction points
 * - Windows case-insensitivity
 * - Trailing dots/spaces
 * - Nonexistent leaf files (resolves nearest existing ancestor)
 * - Dangling symlinks (lstat check)
 */
const PATTERN_CACHE = new Map<string, (str: string) => boolean>();

export function validateGlobPattern(pattern: string): { valid: boolean; error?: string } {
  if (!pattern || typeof pattern !== 'string') {
    return { valid: false, error: 'Glob pattern must be a non-empty string' };
  }
  // Reject unbalanced braces or brackets
  let braceDepth = 0;
  let inBracket = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (!inBracket) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') {
        braceDepth--;
        if (braceDepth < 0) return { valid: false, error: `Unbalanced '}' in glob pattern: ${pattern}` };
      } else if (ch === '[') {
        inBracket = true;
      }
    } else if (ch === ']') {
      inBracket = false;
    }
  }
  if (braceDepth !== 0) {
    return { valid: false, error: `Unbalanced '{' in glob pattern: ${pattern}` };
  }
  if (inBracket) {
    return { valid: false, error: `Unbalanced '[' in glob pattern: ${pattern}` };
  }
  try {
    picomatch(pattern, { dot: true, nocase: true });
    return { valid: true };
  } catch (err: any) {
    return { valid: false, error: `Invalid glob pattern '${pattern}': ${err?.message || String(err)}` };
  }
}

export function getCompiledPattern(pattern: string): (str: string) => boolean {
  const cached = PATTERN_CACHE.get(pattern);
  if (cached) return cached;
  const normPattern = pattern.replace(/\\/g, '/');
  const pm = picomatch(normPattern, { dot: true, nocase: true }) as (str: string) => boolean;
  const compiled = (str: string) => {
    if (typeof str !== 'string') return false;
    const norm = str.replace(/\\/g, '/');
    return pm(norm) || pm(str);
  };
  if (PATTERN_CACHE.size >= 500) {
    const first = PATTERN_CACHE.keys().next().value;
    if (first) PATTERN_CACHE.delete(first);
  }
  PATTERN_CACHE.set(pattern, compiled);
  return compiled;
}

export function canonicalizePath(
  targetPath: string,
  workspaceRoot: string,
  perCallCache?: Map<string, string>
): string {
  const cacheKey = perCallCache ? `${workspaceRoot}\0${targetPath}` : '';
  if (perCallCache) {
    const hit = perCallCache.get(cacheKey);
    if (hit !== undefined) return hit;
  }
  const tokenCheck = validatePathTokens(targetPath);
  if (!tokenCheck.valid) {
    throw new Error(`Invalid path: ${tokenCheck.reason}`);
  }

  // Sanitize path segments to prevent trailing dot/space bypasses
  const isAbs = path.isAbsolute(targetPath);
  const rawSegments = targetPath.split(/[\\/]+/);
  const cleanSegments = rawSegments.map(sanitizePathSegment).filter(Boolean);

  let fullCandidate: string;
  if (isAbs) {
    // Preserve drive root on Windows or / on POSIX
    const rootPrefix = targetPath.match(/^[a-zA-Z]:[\\/]/)?.[0] || '/';
    fullCandidate = path.resolve(rootPrefix, cleanSegments.slice(rootPrefix.includes(':') ? 1 : 0).join(path.sep));
  } else {
    fullCandidate = path.resolve(workspaceRoot, cleanSegments.join(path.sep));
  }

  // Walk up to find nearest existing ancestor
  let cur = fullCandidate;
  const missingSegments: string[] = [];
  while (true) {
    try {
      const lstat = fs.lstatSync(cur);
      if (lstat.isSymbolicLink()) {
        try {
          // If realpath fails on a symlink, it is a dangling symlink -> deny
          fs.realpathSync.native(cur);
        } catch {
          throw new Error(`Dangling or broken symlink encountered at: ${cur}`);
        }
      }
      break;
    } catch (err: any) {
      if (err.message && err.message.includes('Dangling')) {
        throw err;
      }
      // cur does not exist on disk, save missing leaf segment
      missingSegments.unshift(path.basename(cur));
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }

  let realAncestor: string;
  try {
    realAncestor = fs.realpathSync.native(cur);
  } catch {
    realAncestor = cur;
  }

  let resolved = missingSegments.length > 0
    ? path.join(realAncestor, ...missingSegments)
    : realAncestor;

  resolved = resolved.replace(/^\\\\\?\\/, '');

  if (perCallCache) {
    perCallCache.set(cacheKey, resolved);
  }
  return resolved;
}

/**
 * Secure boundary check preventing prefix collisions (C:\ws vs C:\ws-evil).
 */
export function isStrictlyInside(parentDir: string, childPath: string): boolean {
  if (!parentDir || !childPath) return false;

  const normParent = parentDir.startsWith('\\\\?\\') ? parentDir.slice(4) : parentDir;
  const cleanParent = normParent.endsWith('\\') || normParent.endsWith('/') ? normParent.slice(0, -1) : normParent;
  const normChild = childPath.startsWith('\\\\?\\') ? childPath.slice(4) : childPath;

  if (process.platform === 'win32') {
    const pLower = cleanParent.toLowerCase();
    const cLower = normChild.toLowerCase();
    if (pLower === cLower) return true;
    return cLower.startsWith(pLower + '\\') || cLower.startsWith(pLower + '/');
  }

  if (cleanParent === normChild) return true;
  return normChild.startsWith(cleanParent + '/');
}

/**
 * Denylist check for destructive system commands and forced git pushes.
 * Note: Denylists are speed bumps, not sandboxes (e.g. encoded commands, bash -c).
 */
export function isCommandBlockedBySafety(command: string): boolean {
  if (!command || typeof command !== 'string') return false;
  const norm = command
    .toLowerCase()
    .replace(/["'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 0. Semicolon or command chaining with dangerous commands
  const stripped = norm.replace(/["'`]/g, '');
  if (/[;&|]\s*(rm\s+(-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*|-r\s+-f|-f\s+-r)\s+(\/|\/\*|~|~\/\*|\*)|del\b.*(\/s|\/q|\/f).*[a-z]:\\|format\b|shutdown\b|reboot\b)/i.test(stripped)) {
    return true;
  }

  // 1. rm -rf / or rm -fr / or rm -r -f / or rm -rf ~ or rm -rf *
  if (/\brm\s+(-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*|-r\s+-f|-f\s+-r)\s+(\/|\/\*|~|~\/\*|\*)/i.test(norm)) {
    return true;
  }

  // 2. format drive
  if (/\bformat\s+([a-z]:|\/[a-z])/i.test(norm) || /^format(\.com|\.exe)?\s+[a-z]:/i.test(norm)) {
    return true;
  }

  // 3. del /s /q /f on drive root
  if (/\bdel\b.*(\/s|\/q|\/f).*(\/s|\/q|\/f).*[a-z]:\\/i.test(norm) || /\bdel\b.*[a-z]:\\.*(\s\/s|\s\/q|\s\/f)/i.test(norm)) {
    return true;
  }

  // 4. shutdown
  if (/\bshutdown(\.exe)?(\s+|$)/i.test(norm)) {
    return true;
  }

  // 5. reg delete
  if (/\breg(\.exe)?\s+delete\b/i.test(norm)) {
    return true;
  }

  // 6. git push --force / -f
  if (/\bgit\s+push\s+.*(--force\b|-f\b|--force-with-lease\b)/i.test(norm)) {
    return true;
  }

  // 7. Remove-Item -Recurse -Force on drive root
  if (/\bremove-item\b.*[a-z]:\\.*(-recurse.*-force|-force.*-recurse)/i.test(norm) ||
      /\bremove-item\b.*(-recurse.*-force|-force.*-recurse).*[a-z]:\\/i.test(norm)) {
    return true;
  }

  // 8. rmdir /s /q on drive root
  if (/\brmdir\b.*(\/s.*\/q|\/q.*\/s).*[a-z]:\\/i.test(norm) || /\brmdir\b.*[a-z]:\\.*(\s\/s|\s\/q)/i.test(norm)) {
    return true;
  }

  // 9. mkfs
  if (/\bmkfs(\.[a-z0-9]+)?\b/i.test(norm)) {
    return true;
  }

  return false;
}

/**
 * Inspects a shell command for cmd.exe and PowerShell metacharacters.
 *
 * NOTE FOR WINDOWS cmd.exe:
 * - Single quotes (') are NOT quotes in cmd.exe. They are literal characters.
 *   Therefore, any operator like '&' inside single quotes IS ACTIVE in cmd.exe.
 * - %VAR% expansion happens everywhere, even inside double quotes.
 * - !VAR! delayed expansion triggers execution.
 * Any presence of %, !, &, |, ;, >, <, ^, (, ), `, $(), ${}, or newlines
 * outside double quotes forces isCompoundOrUnsafe: true -> requires confirmation ('ask').
 */
export function analyzeCommandSafety(command: string): {
  isCompoundOrUnsafe: boolean;
  reason?: string;
  tokens?: string[];
} {
  if (!command || typeof command !== 'string') {
    return { isCompoundOrUnsafe: true, reason: 'Empty command' };
  }

  const trimmed = command.trim();
  if (!trimmed) {
    return { isCompoundOrUnsafe: true, reason: 'Empty command' };
  }

  // 1. %VAR% expansion in cmd.exe occurs anywhere, even inside double quotes
  if (trimmed.includes('%')) {
    return { isCompoundOrUnsafe: true, reason: 'Command contains % environment variable expansion' };
  }

  // 2. !VAR! delayed expansion in cmd.exe
  if (trimmed.includes('!')) {
    return { isCompoundOrUnsafe: true, reason: 'Command contains ! delayed variable expansion' };
  }

  // 3. Newlines / carriage returns
  if (/[\r\n]/.test(trimmed)) {
    return { isCompoundOrUnsafe: true, reason: 'Command contains multiline separators' };
  }

  // 4. Subshell or parameter expansion: $(), ${}, backticks
  if (/\$\(|\$\{/.test(trimmed)) {
    return { isCompoundOrUnsafe: true, reason: 'Command contains subshell or parameter expansion' };
  }
  if (trimmed.includes('`')) {
    return { isCompoundOrUnsafe: true, reason: 'Command contains backtick character' };
  }

  // 5. Tokenize while tracking double-quotes only (single quote is literal in cmd.exe)
  const tokens: string[] = [];
  let currentToken = '';
  let inDoubleQuote = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];

    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }

    if (!inDoubleQuote) {
      // Allow standalone harmless FD-to-FD redirections (e.g. 2>&1, 1>&2) without chaining or file writes
      if (currentToken === '' && i + 4 <= trimmed.length) {
        const slice4 = trimmed.slice(i, i + 4);
        if ((slice4 === '2>&1' || slice4 === '1>&2') && (i + 4 === trimmed.length || /\s/.test(trimmed[i + 4]))) {
          i += 3;
          continue;
        }
      }

      // Unquoted cmd.exe / shell metacharacters
      // Single quotes (') do NOT protect against cmd.exe operators
      if (ch === '&' || ch === '|' || ch === ';' || ch === '>' || ch === '<' || ch === '^' || ch === '(' || ch === ')') {
        return { isCompoundOrUnsafe: true, reason: `Command contains unquoted shell operator '${ch}'` };
      }

      if (/\s/.test(ch)) {
        if (currentToken.length > 0) {
          tokens.push(currentToken);
          currentToken = '';
        }
        continue;
      }
    }

    currentToken += ch;
  }

  if (inDoubleQuote) {
    return { isCompoundOrUnsafe: true, reason: 'Command contains unclosed quotes' };
  }

  if (currentToken.length > 0) {
    tokens.push(currentToken);
  }

  if (tokens.length === 0) {
    return { isCompoundOrUnsafe: true, reason: 'No command tokens parsed' };
  }

  return { isCompoundOrUnsafe: false, tokens };
}

/**
 * Strict Subcommand + Flag Allowlist
 * Allowlist-only grammar. Trailing wildcards, prefix matching, and arbitrary positional arguments are rejected.
 */
export interface SafeCommandDefinition {
  executable: string;
  subcommand?: string;
  allowedFlags: Set<string>;
  takesPositional?: boolean;
  allowedFlagValues?: Record<string, RegExp>; // flag -> pattern of allowed value
}

export const SAFE_COMMAND_ALLOWLIST: SafeCommandDefinition[] = [
  {
    executable: 'git',
    subcommand: 'status',
    allowedFlags: new Set(['--short', '-s', '--branch', '-b', '--porcelain', '-u', '-uno', '-uall']),
    takesPositional: false,
  },
  {
    executable: 'git',
    subcommand: 'diff',
    allowedFlags: new Set(['--stat', '--name-only', '--name-status', '--cached', '--staged']),
    takesPositional: true,
  },
  {
    executable: 'git',
    subcommand: 'log',
    allowedFlags: new Set(['--oneline', '-n', '--stat', '--graph', '-p', '--name-only']),
    takesPositional: false,
    allowedFlagValues: {
      '-n': /^\d+$/,
    },
  },
  {
    executable: 'git',
    subcommand: 'branch',
    allowedFlags: new Set(['-a', '-r', '-v', '--list']),
    takesPositional: false, // Creating or deleting branches takes positional args -> must ask
  },
];

/**
 * Matches a tokenized command against strict allowlist definitions.
 */
export function isCommandInAllowlist(tokens: string[]): boolean {
  if (!tokens || tokens.length === 0) return false;
  const exec = tokens[0].toLowerCase().replace(/\.exe$/, '');

  for (const def of SAFE_COMMAND_ALLOWLIST) {
    if (def.executable.toLowerCase() === exec) {
      let startIndex = 1;

      if (def.subcommand) {
        if (tokens.length < 2 || tokens[1].toLowerCase() !== def.subcommand.toLowerCase()) {
          continue;
        }
        startIndex = 2;
      }

      // Check remaining tokens
      const remaining = tokens.slice(startIndex);
      let isValid = true;
      let expectValueForFlag: string | null = null;

      for (let i = 0; i < remaining.length; i++) {
        const token = remaining[i];

        if (expectValueForFlag) {
          const pattern = def.allowedFlagValues?.[expectValueForFlag];
          if (!pattern || !pattern.test(token)) {
            isValid = false;
            break;
          }
          expectValueForFlag = null;
          continue;
        }

        if (token.startsWith('-')) {
          // Exact flag match required (no git prefix expansion or bundled flags)
          if (!def.allowedFlags.has(token)) {
            isValid = false;
            break;
          }
          if (def.allowedFlagValues && def.allowedFlagValues[token]) {
            expectValueForFlag = token;
          }
        } else {
          // Positional argument
          if (!def.takesPositional) {
            isValid = false;
            break;
          }

          // Positional argument for diff must be a safe path or ref (no flags or special syntax)
          if (!/^[a-zA-Z0-9_\-./~^]+$/.test(token)) {
            isValid = false;
            break;
          }
        }
      }

      if (expectValueForFlag) {
        isValid = false; // trailing flag without required value, e.g. "git log -n"
      }

      if (isValid) return true;
    }
  }

  return false;
}

const READ_SCAN_TOOLS = new Set(['read_file', 'list_dir', 'grep', 'glob']);
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'multi_edit']);

/**
 * Extracts all file paths touched by a tool invocation.
 */
export function extractToolTargetPaths(tool: string, input: Record<string, any>): string[] {
  if (
    tool === 'write_file' ||
    tool === 'edit_file' ||
    tool === 'read_file' ||
    tool === 'list_dir' ||
    tool === 'grep' ||
    tool === 'glob'
  ) {
    return input?.path ? [input.path] : [];
  }
  if (tool === 'multi_edit' && Array.isArray(input?.edits)) {
    return input.edits.map((e: any) => e?.path).filter(Boolean);
  }
  return [];
}

/**
 * Evaluates permission for a tool call.
 * Precedence: deny > ask > allow.
 */
export function evaluateToolPolicy(params: {
  tool: string;
  input: Record<string, any>;
  mode: PermissionMode;
  workspaceRoot: string;
  userDataPath: string;
  rules?: PermissionRule[];
  isMcp?: boolean;
  mcpToolKey?: string;
  mcpReadOnlyTools?: string[];
  hasDroppedRules?: boolean;
  approvedOutsideReadRoots?: string[];
}): { action: RuleAction; reason?: string; isSecret?: boolean; isOutside?: boolean; isCompound?: boolean } {
  const {
    tool,
    input,
    mode,
    workspaceRoot,
    userDataPath,
    rules = [],
    isMcp = false,
    mcpToolKey,
    mcpReadOnlyTools = [],
    hasDroppedRules = false,
    approvedOutsideReadRoots = [],
  } = params;

  // Canonicalize roots (per-call cache avoids duplicate realpathSync inside a single call, never across calls)
  const perCallCache = new Map<string, string>();
  const canonicalWs = canonicalizePath(workspaceRoot, workspaceRoot, perCallCache);
  const canonicalUser = userDataPath ? canonicalizePath(userDataPath, userDataPath, perCallCache) : '';

  // 1. PLAN MODE: Explicit allowlist only. Mutating tools, MCP tools, and unknown tools are DENIED immediately.
  if (mode === 'plan') {
    const PLAN_ALLOWED = new Set([
      'read_file', 'list_dir', 'grep', 'glob', 'todo_write', 'web_fetch'
    ]);
    if (!PLAN_ALLOWED.has(tool) || isMcp) {
      return { action: 'deny', reason: `Tool '${tool}' is blocked in Plan (read-only) mode.` };
    }
  }

  // 2. TARGET PATH EVALUATION (write_file, edit_file, multi_edit, read_file, list_dir, grep, glob)
  const targetPaths = extractToolTargetPaths(tool, input);
  const targetPathInfo: Array<{ rawPath: string; canonical: string; relCanon: string; normP: string }> = [];
  let secretAskReason: string | null = null;
  let outsideAskReason: string | null = null;
  let hasApprovedOutsideRead = false;
  let isOutsideFlag = false;

  for (const rawPath of targetPaths) {
    try {
      const canonical = canonicalizePath(rawPath, canonicalWs, perCallCache);
      const normP = rawPath.replace(/\\/g, '/');
      let relCanon = normP;
      if (canonical.toLowerCase().startsWith(canonicalWs.toLowerCase() + path.sep)) {
        relCanon = canonical.slice(canonicalWs.length + 1).replace(/\\/g, '/');
      } else {
        try {
          relCanon = path.relative(canonicalWs, canonical).replace(/\\/g, '/');
        } catch {}
      }
      targetPathInfo.push({ rawPath, canonical, relCanon, normP });

      // Config lockdown: reject self-escape attempts targeting app config directory
      if (isStrictlyInside(canonicalUser, canonical)) {
        return { action: 'deny', reason: 'Self-escape blocked: cannot access application configuration directory.' };
      }

      // Workspace boundary check:
      // - Mutating files outside workspace root is strictly DENIED
      // - Read/scan outside workspace root requires interactive approval unless mode is unrestricted (auto-all)
      //   or covered by a previously approved outside root for this task
      if (!isStrictlyInside(canonicalWs, canonical)) {
        isOutsideFlag = true;
        if (WRITE_TOOLS.has(tool)) {
          return {
            action: 'deny',
            reason: `Access denied: target path '${rawPath}' is outside workspace root.`,
            isOutside: true,
            isSecret: Boolean(secretAskReason),
          };
        }
        if (READ_SCAN_TOOLS.has(tool) && mode !== 'auto-all') {
          const isApprovedOutside = approvedOutsideReadRoots.some((root) =>
            isStrictlyInside(root, canonical)
          );
          if (isApprovedOutside) {
            hasApprovedOutsideRead = true;
          } else if (!outsideAskReason) {
            outsideAskReason = `Outside-workspace access to '${rawPath}' requires interactive approval.`;
          }
        }
      }

      // Secret file gate: recorded now, returned after deny rules are checked (SEC 4)
      if (!secretAskReason && (isSecretPath(rawPath) || isSecretPath(canonical))) {
        secretAskReason = `Secret file '${rawPath}' requires interactive approval.`;
      }
    } catch (err: any) {
      return { action: 'deny', reason: `Path validation failed: ${err.message}` };
    }
  }

  let cmdAnalysis: { isCompoundOrUnsafe: boolean; reason?: string; tokens?: string[] } | null = null;
  const withFlags = (res: { action: RuleAction; reason?: string }) => ({
    ...res,
    isSecret: Boolean(secretAskReason),
    isOutside: isOutsideFlag,
    isCompound: Boolean(cmdAnalysis?.isCompoundOrUnsafe),
  });

  // If in plan mode, honor deny/secret/outside gates; otherwise allow read-only tools
  if (mode === 'plan') {
    if (secretAskReason) {
      return withFlags({ action: 'ask', reason: secretAskReason });
    }
    if (outsideAskReason) {
      return withFlags({ action: 'ask', reason: outsideAskReason });
    }
    return withFlags({ action: 'allow' });
  }

  // 3. COMMAND SPECIFIC SECURITY ANALYSIS (for run_command)
  if (tool === 'run_command') {
    if (isCommandBlockedBySafety(input.command || '')) {
      return withFlags({ action: 'deny', reason: 'Command blocked by safety denylist (speed bump: destructive system command or force push).' });
    }
    cmdAnalysis = analyzeCommandSafety(input.command);
  }

  // 4. PRE-EVALUATE RULE MATCHER (Deny rules MUST run BEFORE any early ask return - SEC 4)
  let matchedDeny: { action: 'deny'; reason: string } | null = null;
  let matchedAsk: { action: 'ask'; reason: string } | null = null;
  let matchedAllow: { action: 'allow' } | null = null;

  const cmdStr = tool === 'run_command' ? (input?.command || '').trim() : '';
  const cmdNormalizedSlash = tool === 'run_command' ? cmdStr.replace(/\\/g, '/') : '';
  const firstToken = tool === 'run_command' ? (cmdStr.split(/\s+/)[0] || '') : '';

  for (const rule of rules) {
    if (rule.tool !== '*' && rule.tool !== tool) continue;
    if (!rule.pattern) continue;

    const pm = getCompiledPattern(rule.pattern);
    let isMatch = false;

    if (tool === 'run_command') {
      isMatch = pm(cmdStr) || pm(cmdNormalizedSlash) || pm(firstToken);
    } else {
      for (const { normP, relCanon } of targetPathInfo) {
        if (pm(normP) || pm(relCanon)) {
          isMatch = true;
          break;
        }
      }
    }

    if (isMatch) {
      if (rule.action === 'deny' && !matchedDeny) {
        matchedDeny = { action: 'deny', reason: `Blocked by rule: ${rule.description || rule.id}` };
      } else if (rule.action === 'ask' && !matchedAsk) {
        matchedAsk = { action: 'ask', reason: `Rule requires confirmation: ${rule.description || rule.id}` };
      } else if (rule.action === 'allow' && !matchedAllow) {
        matchedAllow = { action: 'allow' };
      }
    }
  }

  // Deny rules ALWAYS take top priority over any early ask
  if (matchedDeny) return withFlags(matchedDeny);

  // 5. EARLY ASK GATES & HARD TOOL GUARDS (SEC 4, SEC 5, SEC 6)
  if (secretAskReason) {
    return withFlags({ action: 'ask', reason: secretAskReason });
  }

  if (outsideAskReason) {
    return withFlags({ action: 'ask', reason: outsideAskReason });
  }

  // MCP tool isolation: in auto-all, only allow if explicitly configured in config.mcpReadOnlyTools ("server:tool")
  if (isMcp) {
    const isConfiguredReadOnly = Boolean(
      mcpToolKey && Array.isArray(mcpReadOnlyTools) && mcpReadOnlyTools.includes(mcpToolKey)
    );
    return withFlags({
      action: mode === 'auto-all' && isConfiguredReadOnly ? 'allow' : 'ask',
      reason: 'MCP tool invocation requires approval.',
    });
  }

  // install_skill and unknown-tool guards BEFORE matchedAllow / allowlists (SEC 5)
  if (tool === 'install_skill') {
    return withFlags({ action: 'ask', reason: 'Skill installation requires interactive approval.' });
  }
  if (!KNOWN_BUILTIN_TOOLS.has(tool)) {
    return withFlags({ action: 'ask', reason: `Unknown tool '${tool}' requires interactive approval.` });
  }

  // If invalid permission rules were dropped at startup, require confirmation for run_command
  if (hasDroppedRules && tool === 'run_command') {
    return withFlags({ action: 'ask', reason: 'Invalid permission rule was dropped on load; command requires approval.' });
  }

  // Unsafe or compound commands require interactive confirmation ('ask') unless mode is auto-all
  if (tool === 'run_command' && cmdAnalysis && cmdAnalysis.isCompoundOrUnsafe && mode !== 'auto-all') {
    return withFlags({ action: 'ask', reason: cmdAnalysis.reason });
  }

  // Explicit ask rule
  if (matchedAsk) return withFlags(matchedAsk);

  // Explicit allow rule (safe from compound metacharacters)
  if (matchedAllow) return withFlags(matchedAllow);

  // Previously approved outside-workspace read/scan folder or file for the active task
  if (hasApprovedOutsideRead && !outsideAskReason) {
    return withFlags({ action: 'allow' });
  }

  // 6. COMMAND ALLOWLIST / MODE EVALUATION FOR run_command
  if (tool === 'run_command' && cmdAnalysis) {
    if (cmdAnalysis.tokens && isCommandInAllowlist(cmdAnalysis.tokens)) {
      return withFlags({ action: 'allow' });
    }
    return withFlags({ action: mode === 'auto-all' ? 'allow' : 'ask' });
  }

  // 7. DEFAULT PERMISSION MODE FALLBACK
  if (mode === 'auto-all') {
    return withFlags({ action: 'allow' });
  }
  if (mode === 'auto-edit') {
    if (['write_file', 'edit_file', 'multi_edit'].includes(tool)) {
      return withFlags({ action: 'allow' });
    }
    return withFlags({ action: 'ask' });
  }

  return withFlags({ action: 'ask' });
}
