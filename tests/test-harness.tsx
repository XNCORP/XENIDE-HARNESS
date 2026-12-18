import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { ChatMessageRow } from '../src/components/chat/ChatMessageRow';
import { Header } from '../src/components/layout/Header';
import { IdeMode } from '../src/components/ide/IdeMode';
import { TerminalView } from '../src/components/ide/TerminalView';
import { ChatMessage, WorkspaceValidationStatus } from '../src/types';

const LONG_30_LINES = Array.from(
  { length: 30 },
  (_, i) => `Line ${i + 1}: Detailed project requirement specification item for layout clamping test.`
).join('\n');

const ASSISTANT_RICH_MD = `Here is a structured overview of the changes applied to the module:

- Verify boundary checks across all path helpers
- Ensure clean formatting for nested code blocks
- Preserve text selection across streaming updates

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\``;

const testMessages: ChatMessage[] = [
  { id: 'hello', role: 'user', content: 'hello' },
  { id: 'ji', role: 'user', content: 'ji' },
  {
    id: 'long',
    role: 'user',
    content:
      'This is a longer user message that tests how the message bubble wraps and sizes itself within the chat interface while preserving clean margins.',
  },
  { id: 'long30', role: 'user', content: LONG_30_LINES },
  {
    id: 'multi',
    role: 'user',
    content: 'Line 1: first message line\nLine 2: second message line\nLine 3: third message line',
  },
  {
    id: 'array-zero-img',
    role: 'user',
    content: [{ type: 'text', text: 'hello from array content with 0 images' }],
  },
  {
    id: 'assistant-rich',
    role: 'assistant',
    reasoning:
      'Analyzing layout requirements:\n1. Strip user bubble avatar icon.\n2. Flatten assistant message onto page canvas.\n3. Add 6-line clamp with smooth fade gradient.',
    content: ASSISTANT_RICH_MD,
  },
  {
    id: 'assistant-streaming',
    role: 'assistant',
    reasoning: 'Inspecting workspace symbols...',
    content: '',
    isStreaming: true,
  },
];

function TestApp() {
  const [editing1, setEditing1] = useState('Single line edit');
  const [editing5, setEditing5] = useState(
    Array.from({ length: 5 }, (_, i) => `Edit line ${i + 1}: intermediate content`).join('\n')
  );
  const [editing12, setEditing12] = useState(
    Array.from({ length: 12 }, (_, i) => `Row ${i + 1}: Testing textarea scroll behavior when exceeding 10 rows`).join('\n')
  );

  // Interactive edit/save test state
  const [interactiveText, setInteractiveText] = useState('Click edit to change me');
  const [isInteractiveEditing, setIsInteractiveEditing] = useState(false);
  const [interactiveDraft, setInteractiveDraft] = useState(interactiveText);
  const [savedPayload, setSavedPayload] = useState('');

  return (
    <div className="w-full min-h-screen bg-[#1b1b1b] text-white overflow-y-auto" style={{ height: 'auto', minHeight: '100vh' }}>
      <div id="titlebar-header-container">
        <Header
          mode="chat"
          onModeChange={() => {}}
          config={null}
          onOpenSettings={() => {}}
          workspacePath={null}
        />
      </div>
      <div id="chat-column" className="w-full max-w-[760px] mx-auto px-4 py-6">
        <div id="standard-rows-container">
          {testMessages.map((msg) => (
            <ChatMessageRow
              key={msg.id}
              msg={msg}
              reasoningElapsed={msg.id === 'assistant-rich' ? 4 : undefined}
              onCopy={() => {}}
              onEditStart={msg.role === 'user' ? () => {} : undefined}
              onRegenerate={msg.role === 'assistant' ? () => {} : undefined}
            />
          ))}
        </div>

        <div id="interactive-edit-container">
          <ChatMessageRow
            msg={{ id: 'interactive-user', role: 'user', content: interactiveText }}
            isEditing={isInteractiveEditing}
            editingContent={interactiveDraft}
            onEditChange={setInteractiveDraft}
            onEditStart={() => {
              setInteractiveDraft(interactiveText);
              setIsInteractiveEditing(true);
            }}
            onEditCancel={() => setIsInteractiveEditing(false)}
            onEditSave={() => {
              setInteractiveText(interactiveDraft);
              setSavedPayload(interactiveDraft);
              setIsInteractiveEditing(false);
            }}
            onCopy={() => {}}
          />
          <div id="saved-payload-output" className="text-xs text-muted">{savedPayload}</div>
        </div>

        <div id="edit-1-container">
          <ChatMessageRow
            msg={{ id: 'edit-user-1', role: 'user', content: 'Original text' }}
            isEditing={true}
            editingContent={editing1}
            onEditChange={setEditing1}
            onEditCancel={() => {}}
            onEditSave={() => {}}
          />
        </div>

        <div id="edit-5-container">
          <ChatMessageRow
            msg={{ id: 'edit-user-5', role: 'user', content: 'Original text' }}
            isEditing={true}
            editingContent={editing5}
            onEditChange={setEditing5}
            onEditCancel={() => {}}
            onEditSave={() => {}}
          />
        </div>

        <div id="edit-12-container">
          <ChatMessageRow
            msg={{ id: 'edit-user-12', role: 'user', content: 'Original text' }}
            isEditing={true}
            editingContent={editing12}
            onEditChange={setEditing12}
            onEditCancel={() => {}}
            onEditSave={() => {}}
          />
        </div>

        <div id="hover-gap-container">
          <ChatMessageRow
            msg={{ id: 'user-with-hover-actions', role: 'user', content: 'Please think through this complex question carefully.' }}
            onCopy={() => {}}
            onEditStart={() => {}}
          />
          <ChatMessageRow
            msg={{
              id: 'assistant-with-thinking',
              role: 'assistant',
              content: 'Here is my reasoned response.',
              reasoning: 'I need to analyze the constraints and verify the spacing between blocks.',
            }}
            onCopy={() => {}}
            onRegenerate={() => {}}
          />
        </div>
      </div>

      <div id="ide-compact-panel" className="w-[420px] mx-auto px-3 mt-8 border border-divider bg-[#171717] py-4">
        <ChatMessageRow
          msg={{ id: 'ide-user-compact', role: 'user', content: 'Compact IDE user message check' }}
          onCopy={() => {}}
          onEditStart={() => {}}
        />
        <ChatMessageRow
          msg={{ id: 'ide-assistant-compact', role: 'assistant', content: 'Compact IDE assistant answer.' }}
          onCopy={() => {}}
        />
      </div>
    </div>
  );
}

function IdeValidationHarness() {
  const [workspacePath, setWorkspacePath] = useState<string | null>('/mock/missing-project');
  const [validation, setValidation] = useState<{ status: WorkspaceValidationStatus; message?: string }>({
    status: 'missing',
    message: 'Project folder missing — Possibly moved to a new location or deleted.',
  });

  const handleSelectWorkspace = async () => {
    const picked = window.xlaude?.selectDirectory ? await window.xlaude.selectDirectory() : '/mock/valid-project';
    if (picked) {
      setWorkspacePath(picked);
      const res = window.xlaude?.validateWorkspace
        ? await window.xlaude.validateWorkspace(picked)
        : { valid: true, status: 'ok' as const, resolvedPath: picked };
      setValidation({ status: res.status, message: res.message });
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-app text-primary font-sans antialiased overflow-hidden rounded-none">
      <IdeMode
        config={{
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'test',
          selectedModel: 'Nemotron 3.5',
          availableModels: ['Nemotron 3.5'],
          permissionMode: 'ask',
        }}
        workspacePath={workspacePath}
        workspaceValidation={validation}
        onSelectWorkspace={handleSelectWorkspace}
        onOpenSettings={() => {}}
        mode="ide"
        onModeChange={() => {}}
      />
    </div>
  );
}

const BATCH9_SEED_A = `First paragraph explaining the architecture of the module cleanly.

Second paragraph following after a standard 12px paragraph gap.

Third paragraph concluding the summary.`;

const BATCH9_SEED_B = `# Heading One Title

Intro paragraph before section two.

## Heading Two Section

### Heading Three Subsection

- Top bullet one
  - Nested bullet A
  - Nested bullet B
- Top bullet two

1. Ordered first
2. Ordered second

- Loose item one first paragraph.

  Loose item one second paragraph.

> Blockquote note with normal non-italic font style.

---

Inline \`const x = 42\` chip inside text, plus [Example Link](https://example.com).

\`\`\`ts
export function add(a: number, b: number): number {
  return a + b;
}
\`\`\`

| Key | Value |
| --- | --- |
| Mode | Strict |
| Target | Windows |`;

function Batch9Harness() {
  const [streamingMode, setStreamingMode] = useState(true);
  const seedAMsg: ChatMessage = { id: 'b9-seed-a', role: 'assistant', content: BATCH9_SEED_A };
  const seedBMsg: ChatMessage = { id: 'b9-seed-b', role: 'assistant', content: BATCH9_SEED_B };
  const seedDMsg: ChatMessage = {
    id: 'b9-seed-d',
    role: 'assistant',
    reasoning: 'Inspecting workspace files and checking policy.',
    content: 'Final response text before stopped and cut-off badges.',
    isStopped: true,
    cutOff: true,
  };
  const seedStreamMsg: ChatMessage = {
    id: 'b9-stream',
    role: 'assistant',
    content: BATCH9_SEED_B,
    isStreaming: streamingMode,
  };

  return (
    <div className="min-h-screen bg-app text-primary font-sans antialiased">
      <div className="max-w-[760px] mx-auto px-4 py-6 chat-msg-list" id="batch9-chat-col">
        <ChatMessageRow msg={seedAMsg} onCopy={() => {}} onRegenerate={() => {}} />
        <ChatMessageRow msg={seedBMsg} onCopy={() => {}} onRegenerate={() => {}} />
        <ChatMessageRow msg={seedDMsg} onCopy={() => {}} onRegenerate={() => {}} />
        <ChatMessageRow msg={{ id: 'b9-next', role: 'user', content: 'Next user message' }} onCopy={() => {}} />
        <div id="batch9-stream-wrap">
          <button
            id="toggle-stream-btn"
            type="button"
            onClick={() => setStreamingMode((s) => !s)}
            className="mb-2 px-2 py-1 text-xs bg-elevated rounded"
          >
            {streamingMode ? 'End Stream' : 'Start Stream'}
          </button>
          <ChatMessageRow msg={seedStreamMsg} onCopy={() => {}} onRegenerate={() => {}} />
        </div>
      </div>

      <div className="h-[700px] border-t border-divider" id="batch9-ide-wrap">
        <IdeMode
          config={{
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'test',
            selectedModel: 'Nemotron 3.5',
            availableModels: ['Nemotron 3.5'],
            permissionMode: 'ask',
          }}
          workspacePath="/mock/b9-ws"
          workspaceValidation={{ status: 'ok' }}
          onSelectWorkspace={async () => {}}
          onOpenSettings={() => {}}
          mode="ide"
          onModeChange={() => {}}
        />
      </div>
    </div>
  );
}

const rootEl = document.getElementById('test-root');
if (rootEl) {
  const h = window.location.hash;
  if (h === '#ide-validation') {
    createRoot(rootEl).render(<IdeValidationHarness />);
  } else if (h === '#batch9') {
    createRoot(rootEl).render(<Batch9Harness />);
  } else if (h === '#terminal-tabs') {
    createRoot(rootEl).render(
      <div className="h-screen w-screen bg-app text-primary">
        <TerminalView workspacePath="/mock/ws" />
      </div>
    );
  } else {
    createRoot(rootEl).render(<TestApp />);
  }
}
