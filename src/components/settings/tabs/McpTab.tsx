// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { AlertCircle, Info, Plus, RotateCcw, Terminal, Trash2 } from 'lucide-react';
import { McpServerConfig, McpServerStatus } from '../../../types';
import {
  Badge,
  Button,
  Card,
  Field,
  InfoBox,
  Pill,
  Section,
  TextInput,
  Toggle,
} from '../SettingsPrimitives';

interface McpTabProps {
  mcpServers: Record<string, McpServerConfig>;
  setMcpServers: (servers: Record<string, McpServerConfig>) => void;
  mcpStatuses: Record<string, McpServerStatus>;
  setMcpStatuses: (statuses: Record<string, McpServerStatus>) => void;
  restartingServer: string | null;
  setRestartingServer: (name: string | null) => void;
  setViewingStderrServer: (name: string | null) => void;
  setCopiedStderr: (copied: boolean) => void;
  setFetchError: (err: string | null) => void;
  newMcpName: string;
  setNewMcpName: (val: string) => void;
  newMcpCommand: string;
  setNewMcpCommand: (val: string) => void;
  newMcpArgs: string;
  setNewMcpArgs: (val: string) => void;
}

export const McpTab: React.FC<McpTabProps> = ({
  mcpServers,
  setMcpServers,
  mcpStatuses,
  setMcpStatuses,
  restartingServer,
  setRestartingServer,
  setViewingStderrServer,
  setCopiedStderr,
  setFetchError,
  newMcpName,
  setNewMcpName,
  newMcpCommand,
  setNewMcpCommand,
  newMcpArgs,
  setNewMcpArgs,
}) => {
  const serverEntries = Object.entries(mcpServers);

  return (
    <div className="space-y-6">
      <Section
        title="Model Context Protocol (MCP)"
        description="Stdio-based tool and context provider integrations"
        right={
          <Pill>
            {serverEntries.length} {serverEntries.length === 1 ? 'server' : 'servers'}
          </Pill>
        }
      />

      {/* Server list */}
      <div className="space-y-2.5">
        {serverEntries.length === 0 ? (
          <InfoBox icon={<Info className="w-4 h-4" />} className="justify-center">
            No MCP servers configured. Add an stdio server below to expose custom tools.
          </InfoBox>
        ) : (
          serverEntries.map(([sName, sCfg]) => {
            const statusInfo = mcpStatuses[sName] || {
              status: sCfg.disabled ? 'disabled' : 'ready',
              toolCount: 0,
              stderr: [],
            };
            const dotColor =
              statusInfo.status === 'ready'
                ? 'bg-success'
                : statusInfo.status === 'connecting'
                  ? 'bg-warning animate-pulse'
                  : statusInfo.status === 'error'
                    ? 'bg-danger'
                    : 'bg-muted';

            return (
              <Card key={sName} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Toggle
                      checked={!sCfg.disabled}
                      onChange={(checked) => {
                        setMcpServers({
                          ...mcpServers,
                          [sName]: { ...sCfg, disabled: !checked },
                        });
                      }}
                      ariaLabel={sCfg.disabled ? `Enable ${sName} server` : `Disable ${sName} server`}
                    />
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`}
                      title={`Status: ${statusInfo.status}`}
                    />
                    <span className="font-semibold text-[14px] text-primary truncate">{sName}</span>
                    <Badge tone="accent" className="font-mono shrink-0">
                      {sCfg.command}
                    </Badge>
                    <Pill className="shrink-0">{statusInfo.toolCount} tools</Pill>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      className="h-7 px-2.5 text-[12px]"
                      onClick={() => {
                        setViewingStderrServer(sName);
                        setCopiedStderr(false);
                      }}
                      title="View stderr output"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>stderr</span>
                    </Button>

                    <Button
                      variant="icon"
                      disabled={restartingServer === sName || sCfg.disabled}
                      onClick={async () => {
                        setRestartingServer(sName);
                        try {
                          if (window.xlaude?.restartMcpServer) {
                            await window.xlaude.restartMcpServer(sName);
                            const st = await window.xlaude.getMcpStatus();
                            setMcpStatuses(st);
                          }
                        } catch (err: any) {
                          setFetchError(err.message || 'Failed to restart server');
                        } finally {
                          setRestartingServer(null);
                        }
                      }}
                      title="Restart server"
                      aria-label={`Restart ${sName} server`}
                    >
                      <RotateCcw
                        className={`w-3.5 h-3.5 ${
                          restartingServer === sName ? 'animate-spin text-accent' : ''
                        }`}
                      />
                    </Button>

                    <Button
                      variant="icon"
                      onClick={() => {
                        const updated = { ...mcpServers };
                        delete updated[sName];
                        setMcpServers(updated);
                      }}
                      title="Remove server"
                      aria-label={`Remove ${sName} server`}
                      className="text-muted hover:text-danger hover:bg-danger-soft"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {sCfg.args && sCfg.args.length > 0 && (
                  <div className="text-[12px] font-mono text-muted truncate pl-12" title={sCfg.args.join(' ')}>
                    {sCfg.args.join(' ')}
                  </div>
                )}

                {statusInfo.status === 'error' && statusInfo.error && (
                  <InfoBox tone="danger" icon={<AlertCircle className="w-3.5 h-3.5" />}>
                    {statusInfo.error}
                  </InfoBox>
                )}
              </Card>
            );
          })
        )}
      </div>

      {/* Add server card */}
      <Card className="space-y-4">
        <div className="flex items-center gap-1.5 text-[14px] font-semibold text-primary">
          <Plus className="w-4 h-4 text-accent" />
          <span>Add MCP Server</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Server Name" htmlFor="mcp-server-name">
            <TextInput
              id="mcp-server-name"
              type="text"
              mono
              placeholder="e.g. filesystem"
              value={newMcpName}
              onChange={(e) => setNewMcpName(e.target.value)}
            />
          </Field>
          <Field label="Command" htmlFor="mcp-server-command">
            <TextInput
              id="mcp-server-command"
              type="text"
              mono
              placeholder="e.g. npx or node"
              value={newMcpCommand}
              onChange={(e) => setNewMcpCommand(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Arguments" htmlFor="mcp-server-args">
          <TextInput
            id="mcp-server-args"
            type="text"
            mono
            placeholder="e.g. -y @modelcontextprotocol/server-filesystem C:\Path"
            value={newMcpArgs}
            onChange={(e) => setNewMcpArgs(e.target.value)}
          />
        </Field>

        <div className="flex items-center justify-between gap-3 pt-1">
          <Button
            variant="secondary"
            disabled={!newMcpName.trim() || !newMcpCommand.trim()}
            onClick={() => {
              const name = newMcpName.trim();
              const cmd = newMcpCommand.trim();
              const args = newMcpArgs.trim() ? newMcpArgs.trim().split(/\s+/) : [];
              setMcpServers({
                ...mcpServers,
                [name]: { command: cmd, args },
              });
              setNewMcpName('');
              setNewMcpCommand('');
              setNewMcpArgs('');
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Server</span>
          </Button>
          <span className="text-[12px] text-muted">Changes take effect after Save &amp; Apply</span>
        </div>
      </Card>
    </div>
  );
};
