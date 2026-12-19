// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef } from 'react';
import {
  Folder,
  FolderOpen,
  FileCode,
  FileText,
  FileJson,
  File,
  ChevronRight,
  ChevronDown,
  Plus,
  Trash2,
  Edit2,
  ExternalLink,
  FolderPlus,
} from 'lucide-react';
import { FileItem } from '../../types';

interface FileTreeProps {
  workspacePath: string;
  selectedFilePath: string | null;
  onSelectFile: (filePath: string) => void;
  refreshTrigger?: number;
}

interface TreeNode {
  name: string;
  path: string;
  isDirectory: boolean;
  isLoaded: boolean;
  isExpanded: boolean;
  children?: TreeNode[];
}

function getTreeParentPath(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx === -1 ? filePath : filePath.slice(0, idx);
}

function joinTreePath(parentPath: string, name: string): string {
  const sep = parentPath.includes('\\') && !parentPath.includes('/') ? '\\' : '/';
  return `${parentPath.replace(/[\\/]+$/, '')}${sep}${name}`;
}
export const FileTree: React.FC<FileTreeProps> = ({
  workspacePath,
  selectedFilePath,
  onSelectFile,
  refreshTrigger,
}) => {
  const [rootNodes, setRootNodes] = useState<TreeNode[]>([]);
  const rootNodesRef = useRef<TreeNode[]>([]);
  rootNodesRef.current = rootNodes;
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    targetNode?: TreeNode;
  } | null>(null);

  // Modals for actions
  const [modalAction, setModalAction] = useState<
    | { type: 'new_file'; parentPath: string }
    | { type: 'new_folder'; parentPath: string }
    | { type: 'rename'; node: TreeNode }
    | { type: 'delete'; node: TreeNode }
    | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inputVal, setInputVal] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  const collectExpandedPaths = (nodes: TreeNode[]): Set<string> => {
    const expanded = new Set<string>();
    const walk = (list: TreeNode[]) => {
      for (const n of list) {
        if (n.isExpanded) {
          expanded.add(n.path);
          if (n.children) walk(n.children);
        }
      }
    };
    walk(nodes);
    return expanded;
  };

  const refreshTreeWithState = async () => {
    const expanded = collectExpandedPaths(rootNodesRef.current);
    const loadWithExpanded = async (dirPath: string): Promise<TreeNode[]> => {
      const nodes = await loadDirectory(dirPath);
      return Promise.all(
        nodes.map(async (n) => {
          if (n.isDirectory && expanded.has(n.path)) {
            const children = await loadWithExpanded(n.path);
            return { ...n, isLoaded: true, isExpanded: true, children };
          }
          return n;
        })
      );
    };
    return loadWithExpanded(workspacePath);
  };

  useEffect(() => {
    let cancelled = false;
    const expanded = collectExpandedPaths(rootNodesRef.current);
    const loadWithExpanded = async (dirPath: string): Promise<TreeNode[]> => {
      const nodes = await loadDirectory(dirPath);
      return Promise.all(
        nodes.map(async (n) => {
          if (n.isDirectory && expanded.has(n.path)) {
            const children = await loadWithExpanded(n.path);
            return { ...n, isLoaded: true, isExpanded: true, children };
          }
          return n;
        })
      );
    };
    const timer = setTimeout(() => {
      loadWithExpanded(workspacePath).then((nodes) => {
        if (!cancelled) setRootNodes(nodes);
      });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspacePath, refreshTrigger]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setModalAction(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  const loadDirectory = async (dirPath: string): Promise<TreeNode[]> => {
    try {
      const items: FileItem[] = await window.xlaude.listDirectory(dirPath);
      // Filter out ignored build/git dirs for IDE tree
      const ignored = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', '.next', '.cache']);
      return items
        .filter((it) => !ignored.has(it.name))
        .map((it) => ({
          name: it.name,
          path: it.path,
          isDirectory: it.isDirectory,
          isLoaded: false,
          isExpanded: false,
        }));
    } catch {
      return [];
    }
  };

  const toggleFolder = async (node: TreeNode) => {
    if (!node.isDirectory) return;

    const updateInTree = (nodes: TreeNode[]): TreeNode[] => {
      return nodes.map((n) => {
        if (n.path === node.path) {
          return {
            ...n,
            isExpanded: !n.isExpanded,
          };
        }
        if (n.children) {
          return { ...n, children: updateInTree(n.children) };
        }
        return n;
      });
    };

    if (!node.isLoaded) {
      const children = await loadDirectory(node.path);
      const updateLoaded = (nodes: TreeNode[]): TreeNode[] => {
        return nodes.map((n) => {
          if (n.path === node.path) {
            return {
              ...n,
              isLoaded: true,
              isExpanded: true,
              children,
            };
          }
          if (n.children) {
            return { ...n, children: updateLoaded(n.children) };
          }
          return n;
        });
      };
      setRootNodes((prev) => updateLoaded(prev));
    } else {
      setRootNodes((prev) => updateInTree(prev));
    }
  };

  const refreshTree = async () => {
    const nodes = await refreshTreeWithState();
    setRootNodes(nodes);
  };

  const getFileIcon = (name: string, isDirectory: boolean, isExpanded: boolean) => {
    if (isDirectory) {
      return isExpanded ? (
        <FolderOpen className="w-4 h-4 text-accent shrink-0" />
      ) : (
        <Folder className="w-4 h-4 text-accent/80 shrink-0" />
      );
    }
    const ext = name.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'ts':
      case 'tsx':
      case 'js':
      case 'jsx':
        return <FileCode className="w-4 h-4 text-blue-400 shrink-0" />;
      case 'json':
        return <FileJson className="w-4 h-4 text-yellow-400 shrink-0" />;
      case 'md':
      case 'txt':
        return <FileText className="w-4 h-4 text-emerald-400 shrink-0" />;
      default:
        return <File className="w-4 h-4 text-secondary shrink-0" />;
    }
  };

  const handleContextMenu = (e: React.MouseEvent, node?: TreeNode) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      targetNode: node,
    });
  };

  const executeModalAction = async () => {
    if (!modalAction) return;
    try {
      if (modalAction.type === 'new_file') {
        const full = joinTreePath(modalAction.parentPath, inputVal.trim());
        await window.xlaude.createFile(full, '');
      } else if (modalAction.type === 'new_folder') {
        const full = joinTreePath(modalAction.parentPath, inputVal.trim());
        await window.xlaude.createDirectory(full);
      } else if (modalAction.type === 'rename') {
        const parent = getTreeParentPath(modalAction.node.path);
        const newPath = joinTreePath(parent, inputVal.trim());
        await window.xlaude.renamePath(modalAction.node.path, newPath);
      } else if (modalAction.type === 'delete') {
        await window.xlaude.deletePath(modalAction.node.path);
      }
      setModalAction(null);
      setInputVal('');
      refreshTree();
    } catch (err: any) {
      setErrorMessage(`Action failed: ${err.message}`);
    }
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isSelected = selectedFilePath === node.path;
    return (
      <div key={node.path}>
        <div
          draggable={!node.isDirectory}
          onDragStart={(e) => {
            if (!node.isDirectory) {
              e.dataTransfer.setData('application/x-xenide-file', node.path);
              e.dataTransfer.setData('text/plain', node.path);
              e.dataTransfer.effectAllowed = 'copy';
            }
          }}
          onClick={() => {
            if (node.isDirectory) {
              toggleFolder(node);
            } else {
              onSelectFile(node.path);
            }
          }}
          onContextMenu={(e) => handleContextMenu(e, node)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className={`h-[26px] flex items-center gap-1.5 pr-2 text-[13px] cursor-pointer select-none transition-colors group ${
            isSelected
              ? 'bg-active text-primary font-medium border-l-2 border-accent'
              : 'text-secondary hover:text-primary hover:bg-hover'
          }`}
        >
          {node.isDirectory ? (
            <span className="w-3.5 h-3.5 flex items-center justify-center text-muted">
              {node.isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </span>
          ) : (
            <span className="w-3.5" />
          )}
          {getFileIcon(node.name, node.isDirectory, node.isExpanded)}
          <span className="truncate">{node.name}</span>
        </div>
        {node.isDirectory && node.isExpanded && node.children && (
          <div>{node.children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div
      className="h-full flex flex-col bg-sidebar text-[13px] select-none"
      onContextMenu={(e) => handleContextMenu(e)}
    >
      <div className="group/hdr flex items-center justify-between px-3 py-2 border-b border-divider text-muted font-medium uppercase tracking-[0.06em] text-[11px]">
        <span>Explorer</span>
        <div className="flex items-center gap-1 opacity-0 group-hover/hdr:opacity-100 transition-opacity">
          <button
            title="New File in Root"
            onClick={() => {
              setInputVal('');
              setModalAction({ type: 'new_file', parentPath: workspacePath });
            }}
            className="p-1 hover:text-primary hover:bg-hover rounded-[6px] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            title="New Folder in Root"
            onClick={() => {
              setInputVal('');
              setModalAction({ type: 'new_folder', parentPath: workspacePath });
            }}
            className="p-1 hover:text-primary hover:bg-hover rounded-[6px] transition-colors cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {rootNodes.length === 0 ? (
          <div className="p-3 text-muted text-center text-[12px]">Empty workspace</div>
        ) : (
          rootNodes.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 min-w-40 bg-elevated border border-divider rounded-[8px] shadow-md p-1 text-[12px] text-primary"
        >
          <button
            onClick={() => {
              const target = contextMenu.targetNode;
              const parent = target
                ? target.isDirectory
                  ? target.path
                  : getTreeParentPath(target.path)
                : workspacePath;
              setModalAction({ type: 'new_file', parentPath: parent });
              setInputVal('');
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-hover rounded-[6px] text-left cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-muted" /> New File
          </button>
          <button
            onClick={() => {
              const target = contextMenu.targetNode;
              const parent = target
                ? target.isDirectory
                  ? target.path
                  : getTreeParentPath(target.path)
                : workspacePath;
              setModalAction({ type: 'new_folder', parentPath: parent });
              setInputVal('');
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-hover rounded-[6px] text-left cursor-pointer transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5 text-muted" /> New Folder
          </button>

          {contextMenu.targetNode && (
            <>
              <div className="h-px bg-divider my-1" />
              <button
                onClick={() => {
                  setModalAction({ type: 'rename', node: contextMenu.targetNode! });
                  setInputVal(contextMenu.targetNode!.name);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-hover rounded-[6px] text-left cursor-pointer transition-colors"
              >
                <Edit2 className="w-3.5 h-3.5 text-muted" /> Rename
              </button>
              <button
                onClick={() => {
                  window.xlaude.revealInExplorer(contextMenu.targetNode!.path);
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-hover rounded-[6px] text-left cursor-pointer transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-muted" /> Reveal in Explorer
              </button>
              <button
                onClick={() => {
                  setModalAction({ type: 'delete', node: contextMenu.targetNode! });
                  setContextMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-danger/10 text-danger rounded-[6px] text-left cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            </>
          )}
        </div>
      )}

      {/* Action Dialog Modal */}
      {modalAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[4px] p-4">
          <div className="bg-elevated border border-divider rounded-[16px] w-full max-w-sm p-5 shadow-md">
            <h3 className="text-[14px] font-semibold text-primary mb-3">
              {modalAction.type === 'new_file' && 'Create New File'}
              {modalAction.type === 'new_folder' && 'Create New Folder'}
              {modalAction.type === 'rename' && 'Rename'}
              {modalAction.type === 'delete' && 'Confirm Delete'}
            </h3>

            {modalAction.type === 'delete' ? (
              <p className="text-[13px] text-muted mb-4 leading-relaxed">
                Are you sure you want to delete <span className="font-semibold text-primary">{modalAction.node.name}</span>? This action cannot be undone.
              </p>
            ) : (
              <input
                type="text"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                autoFocus
                placeholder="Name"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') executeModalAction();
                  if (e.key === 'Escape') setModalAction(null);
                }}
                className="w-full h-8 px-3 bg-input rounded-[8px] text-[13px] text-primary placeholder-muted focus:ring-2 focus:ring-accent/50 focus:outline-none mb-4"
              />
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModalAction(null)}
                className="px-3 py-1.5 rounded-[8px] border border-divider hover:bg-hover text-[12px] text-primary transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={executeModalAction}
                className={`px-3 py-1.5 rounded-[8px] font-medium text-[12px] transition-colors cursor-pointer ${
                  modalAction.type === 'delete'
                    ? 'bg-danger hover:opacity-90 text-primary'
                    : 'bg-accent hover:bg-accent-hover text-primary'
                }`}
              >
                {modalAction.type === 'delete' ? 'Delete' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[4px] p-4">
          <div className="bg-elevated border border-danger/30 rounded-[16px] p-5 max-w-sm w-full shadow-md">
            <h3 className="text-[14px] font-semibold text-danger mb-2">Action Failed</h3>
            <p className="text-[13px] text-primary mb-4 leading-relaxed">{errorMessage}</p>
            <div className="flex justify-end">
              <button
                onClick={() => setErrorMessage(null)}
                className="px-3 py-1.5 rounded-[8px] bg-accent hover:bg-accent-hover text-[12px] font-medium text-primary transition-colors cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
