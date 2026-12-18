# Settings Modal Design & Implementation Specification

## 1. Deviations from Reference Images (Approved / Required)
1. **Fixed Modal Size**: Reference `.jpeg` images vary per tab (`665x663` to `937x686` CSS px). Per spec, all tabs share a fixed container size: `width: min(920px, 94vw)`, `height: min(760px, 90vh)` (`max-w-[920px] w-[94vw] h-[min(760px,90vh)]`). Header, tab row, and footer remain fixed; the body scrolls vertically with `.xenide-settings-scrollbar`.
2. **App Token Palette**: Reference images use cool blue-gray (`#16161A`, `#1C1C21`, `#0B0B0D`, `#27272A`, `#94A3B8`) and pure orange (`#EA580C`). Implementation uses ONLY app tokens (`--bg-sidebar`, `--bg-main`, `--bg-app`, `--border-strong`, `--divider`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent`, `--accent-soft`, `--success`, `--danger`, `--bg-overlay`, `--shadow-modal`).
3. **Selected State Rule**: Chips, segmented items, and autonomy cards use `border-accent bg-accent-soft text-accent`. Solid `bg-accent` fill is reserved exclusively for primary action buttons (`Save & Apply`) and active toggle switches.
4. **No Fake UI for Missing Features**: The 7 `MISSING` Storage items (no backend IPC/config) are omitted rather than mocked with dummy numbers or no-op buttons.

---

## 2. Canvas-Measured Reference Dimensions (2000x1500 @ 2x -> CSS px)
| Tab | Image px | Modal CSS px (W x H) | Divider Ys (rel CSS px) |
|---|---|---|---|
| `provider.jpeg` | 2000x1500 | 665 x 663 | 88, 112 (tab line) |
| `model.jpeg` | 2000x1500 | 665 x 663 | 92, 112 (tab line) |
| `agent.jpeg` | 2000x1500 | 750 x 642 | 119 (tab line) |
| `skills.jpeg` | 2000x1500 | 900 x 675 | 112, 129 (tab line) |
| `mcp.jpeg` | 2000x1500 | 937 x 686 | 117, 142 (tab line) |
| `storage.jpeg` | 2000x1500 | 720 x 617 | 110, 125 (tab line) |
| `about.jpeg` | 2000x1500 | 835 x 641 | 136 (tab line) |

---

## 3. Shell & Shared Primitives Spec
- **ModalShell**: `w-[min(920px,94vw)] h-[min(760px,90vh)] rounded-[16px] bg-sidebar border border-border-strong shadow-modal flex flex-col overflow-hidden`
- **Backdrop**: `bg-overlay backdrop-blur-[2px]`
- **Header**: `px-6 pt-6 pb-3`, Title `"Settings"` `20px/600 text-primary`, Subtitle `"Preferences, API credentials & runtime controls"` `14px/400 text-secondary`, Close `X` (`20px` icon, `32px` hit target, `aria-label="Close settings"`).
- **TabList**: `px-6 border-b border-divider flex items-center gap-1`, `role="tablist"`. Each `Tab` (`role="tab"`, `aria-selected`, `aria-controls`): `px-[14px] py-[12px] text-[14px] font-medium`, active `text-primary` + `2px` bottom `bg-accent` bar flush with divider; inactive `text-secondary hover:text-primary`. Keyboard: `ArrowLeft`, `ArrowRight`, `Home`, `End`.
- **Body**: `p-6 flex-1 overflow-y-auto xenide-settings-scrollbar space-y-6`.
- **Footer**: `h-[72px] px-6 border-t border-divider flex items-center justify-between`. Left: `Reset to defaults` (`36px` high, `rounded-[8px]`, secondary style). Right: `Cancel` + `Save & Apply` (`36px` high, `rounded-[8px]`, `gap-3`).

---

## 4. Tab-by-Tab Element Spec & Classification

### Provider Tab
| Element | Spec (size, font, radius, gap) | Delta vs Current | Status |
|---|---|---|---|
| User Profile card | `bg-main border-border-strong rounded-[8px] p-4 flex items-center gap-3`, `52px` circle avatar, `14px/600` name + `13px` subtitle | Currently `36px` avatar & `p-3.5`; resize to `52px` avatar | `EXISTS` |
| Provider Presets | `5` equal segments, `h-[34px]`, shared `1px` `border-border-strong`, `rounded-[8px]` outer | Currently `h-8` + `rounded-md`; align to `h-[34px] rounded-[8px]` | `EXISTS` |
| API Base URL | Label `14px/600`, `10px` gap, input `h-[34px] rounded-[8px]` with `Globe` icon at `12px`, text at `40px` | Currently `h-9` & `13px` label; align to `h-[34px]`, `pl-10` | `EXISTS` |
| API Key | Input `h-[34px] rounded-[8px]` with `Key` icon, below row: `Encrypted & Configured` pill (`--success`) + `Remove key` (`--danger`) | Align height/padding to `h-[34px]`, `pl-10` | `EXISTS` |
| Test Connection | Outlined button `h-[36px] rounded-[8px]` + latency badge | Align height/radius | `EXISTS` |

### Model Tab
| Element | Spec | Delta vs Current | Status |
|---|---|---|---|
| Model Catalog card | `bg-main border-border-strong rounded-[8px] p-4`, count + `Auto-Fetch Models` button | Align radius `8px` and button `34px/36px` | `EXISTS` |
| Selected Model row | `All/Free/Paid` segmented (`h-[34px]`) + model `Select` (`h-[34px] rounded-[8px]`) | Align heights & selected rule | `EXISTS` |
| Temperature slider | Label + value badge (`--accent font-mono`), slider + `Precise (0.0)`, `Balanced (0.7)`, `Creative (1.0)` | Use `Slider` primitive | `EXISTS` |
| Max Tokens | `NumberInput` + `Default`, `4k`, `8k`, `16k` `ChipGroup` (selected = accent border + soft fill) | Align selected chip rule | `EXISTS` |
| 4 Capability Toggles | `Toggle` primitive with title (`14px/500`) + description (`12px` muted) | Unify with `Toggle` primitive | `EXISTS` |
| System Persona | Header with `Reset default` link + textarea `rounded-[8px]` | Align radius & label | `EXISTS` |

### Agent Tab
| Element | Spec | Delta vs Current | Status |
|---|---|---|---|
| 4 Autonomy Cards | `grid-cols-4 gap-3`, `Plan (Read)` (`--success` title), `Ask First`, `Auto-Edit`, `Autonomous` | Align active card to `border-accent bg-accent-soft` | `EXISTS` |
| Context Budget Limit | Label + `Tokens` unit, `NumberInput` + `64k/100k/128k/200k/500k` chips | Align selected chip rule | `EXISTS` |
| Command Timeout | Label + `Seconds` unit, `NumberInput` + `60s/120s/300s/900s` chips | Align selected chip rule | `EXISTS` |
| Maximum Agent Turns | Segmented `25 / 50 / 75 / 100 / No limit (∞)` (`h-[34px]`) + helper text | Align selected rule (no solid fill on chip) | `EXISTS` |

### Skills Tab
| Element | Spec | Delta vs Current | Status |
|---|---|---|---|
| Header + count pill | `Installed AI Skills` + `N active` `Pill` | Align with `Section` + `Pill` | `EXISTS` |
| Install from GitHub | Input (`h-[34px]`, leading icon) + `Install to Workspace` + `Install Global` | Add leading icon, align `34px/36px` | `EXISTS` |
| Empty State / List | `EmptyState` card or list with workspace/global badge + delete icon button | Use `EmptyState` primitive | `EXISTS` |

### MCP Tab
| Element | Spec | Delta vs Current | Status |
|---|---|---|---|
| Header + count pill | `Model Context Protocol (MCP)` + `N servers` `Pill` | Align with `Section` + `Pill` | `EXISTS` |
| Empty InfoBox / List | `InfoBox` when 0 servers, or server cards with `Toggle`, status dot, `stderr`, restart, delete | Use `InfoBox` primitive | `EXISTS` |
| Add MCP Server form | `Card` with 2-col Name/Command + full-width Arguments + `+ Add Server` | Align input `h-[34px] rounded-[8px]` | `EXISTS` |

### Storage Tab
| Element | Spec | Delta vs Current | Status |
|---|---|---|---|
| Usage bar & legend | `StackedBar` + MB breakdown | Omit (no backend IPC) | `MISSING` |
| Local Storage Paths | Chat History Path & IDE History Path (`Browse...`, `Copy`, `Restore Default`) + Recognized Project Folders (`Clear`) | Keep real IPC paths & project list | `EXISTS` |
| Clear Chat History | Bulk clear all chat threads button | Omit (no bulk IPC) | `MISSING` |
| Compact Database | SQLite vacuum button | Omit (JSON storage, no DB) | `MISSING` |
| Clear Cache | Clear cache button | Omit (no cache IPC) | `MISSING` |
| Export Workspace Data | Export zip/archive button | Omit (no export IPC) | `MISSING` |
| Auto-trim toggle | Auto-trim cache > 1 GB switch | Omit (no config field) | `MISSING` |
| Log retention dropdown | Retention days select | Omit (hardcoded in logger) | `MISSING` |

### About Tab
| Element | Spec | Delta vs Current | Status |
|---|---|---|---|
| Identity Card | `X` logo + `XENIDE Desktop` + `v1.0.0` `Pill` + `XENIDE HARNESS • Copyright 2026 Md Rashedul Islam` | Align spacing & `Pill` | `EXISTS` |
| Tech StatStrip | 4-col `StatStrip` (`Runtime`, `UI`, `Language`, `Bundler`) | Use `StatStrip` primitive | `EXISTS` |
| 3 Guarantee Cards | `grid-cols-3 gap-3` (`Local-First`, `OS Credential Encryption`, `Command Safety`) | Use `Card` primitive | `EXISTS` |
| Links Bar | `Repository`, `Apache-2.0 License`, `Third-Party Notices`, `Open logs folder` + `Check for releases` | Align border/padding | `EXISTS` |

**MISSING Count**: `7` (<= 8 threshold -> continuing).
