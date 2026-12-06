import { derived, get, type Readable, writable } from "svelte/store";
import type { SectionId } from "$lib/types";

export type SectionGroup = "Workspace" | "Configuration" | "Advanced";

export interface SectionMeta {
  id: SectionId;
  label: string;
  group: SectionGroup;
  icon: string;
  description: string;
  keywords?: string[];
}

export const SECTIONS: SectionMeta[] = [
  {
    id: "dashboard",
    label: "Overview",
    group: "Workspace",
    icon: "LayoutDashboard",
    description: "Config status, presets and quick actions",
  },
  {
    id: "core",
    label: "Core",
    group: "Configuration",
    icon: "Settings",
    description: "Global model, agent/tool toggles, schema",
  },
  {
    id: "models",
    label: "Models & Presets",
    group: "Configuration",
    icon: "Layers",
    description: "Model presets and default models",
  },
  {
    id: "agents",
    label: "Agents",
    group: "Configuration",
    icon: "Bot",
    description: "Per-agent overrides",
  },
  {
    id: "categories",
    label: "Categories",
    group: "Configuration",
    icon: "Tags",
    description: "Task delegation categories",
  },
  {
    id: "tasks",
    label: "Tasks",
    group: "Configuration",
    icon: "ListChecks",
    description: "Task system storage and scope",
  },
  {
    id: "features",
    label: "Features",
    group: "Configuration",
    icon: "ToggleRight",
    description: "Experimental features and loop limits",
  },
  {
    id: "background",
    label: "Background",
    group: "Configuration",
    icon: "Activity",
    description: "Concurrency, schedulers, fallbacks",
  },
  {
    id: "security",
    label: "Security",
    group: "Configuration",
    icon: "Shield",
    description: "Secret scanning and input guards",
  },
  {
    id: "dcp",
    label: "DCP",
    group: "Configuration",
    icon: "Zap",
    description: "Context pruning profiles (DCP)",
  },
  {
    id: "context-mode",
    label: "Context Mode",
    group: "Configuration",
    icon: "Filter",
    description: "Retrieval tool gating (context-mode)",
    keywords: ["context", "gating", "blocked tools", "retrieval"],
  },
  {
    id: "knowledge",
    label: "Knowledge",
    group: "Configuration",
    icon: "BookOpen",
    description: "Knowledge hub registry",
  },
  {
    id: "skills",
    label: "Skills",
    group: "Configuration",
    icon: "Wrench",
    description: "Skill sources, enable/disable and custom skills",
  },
  {
    id: "advanced",
    label: "Advanced",
    group: "Advanced",
    icon: "SlidersHorizontal",
    description: "RTK, headroom, self-config, migrations",
  },
];

export const SECTION_GROUPS: SectionGroup[] = [
  "Workspace",
  "Configuration",
  "Advanced",
];

export type Theme = "light" | "dark";

const THEME_KEY = "matrixx-config-theme";

// Node/Vite SSR can expose a `localStorage` global without a working API
// (e.g. --localstorage-file). Feature-detect through `window` instead.
function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    return typeof storage?.getItem === "function" ? storage : null;
  } catch {
    return null;
  }
}

function readInitialTheme(): Theme {
  const stored = browserStorage()?.getItem(THEME_KEY);
  if (stored === "light" || stored === "dark") return stored;
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

function applyTheme(theme: Theme): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  browserStorage()?.setItem(THEME_KEY, theme);
}

function createUiStore() {
  const _activeSection = writable<SectionId>("dashboard");
  const _searchQuery = writable("");
  const _inspectorOpen = writable(true);
  const _theme = writable<Theme>(readInitialTheme());

  if (typeof document !== "undefined") applyTheme(get(_theme));
  _theme.subscribe(applyTheme);

  const filteredSections: Readable<SectionMeta[]> = derived(
    _searchQuery,
    ($query) => {
      const q = $query.trim().toLowerCase();
      if (!q) return SECTIONS;
      return SECTIONS.filter(
        (s) =>
          s.label.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          (s.keywords ?? []).some((k) => k.toLowerCase().includes(q)),
      );
    },
  );

  function navigate(section: SectionId): void {
    _activeSection.set(section);
    _searchQuery.set("");
  }

  function search(query: string): void {
    _searchQuery.set(query);
  }

  return {
    activeSection: _activeSection,
    searchQuery: _searchQuery,
    inspectorOpen: _inspectorOpen,
    theme: _theme,
    filteredSections,
    navigate,
    search,
    toggleInspector: () => _inspectorOpen.update((v) => !v),
    toggleTheme: () => _theme.update((t) => (t === "dark" ? "light" : "dark")),
    subscribe: _activeSection.subscribe,
  };
}

export const uiStore = createUiStore();
