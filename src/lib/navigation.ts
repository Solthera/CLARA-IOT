import {
  Activity,
  Bell,
  Bot,
  Cpu,
  CreditCard,
  Database,
  FileBarChart2,
  FileSpreadsheet,
  Fingerprint,
  Home,
  LayoutDashboard,
  Palette,
  ScanLine,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';

export type NavIcon = typeof Activity;

export type NavItem = {
  to: string;
  title: string;
  icon: NavIcon;
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

export type WorkspaceModule = {
  id: string;
  name: string;
  label: string;
  icon: NavIcon;
  accent: string;
  description: string;
  to: string;
};

export const workspaceModules: WorkspaceModule[] = [
  {
    id: 'operations',
    name: 'Robot operations',
    label: 'Robot operations',
    icon: Bot,
    accent: 'var(--color-accent)',
    description: 'Manual joints, PS4 controller preview, autonomous sorting, and diagnostics.',
    to: '/operations',
  },
  {
    id: 'monitoring',
    name: 'Sensor monitoring',
    label: 'Sensor monitoring',
    icon: Activity,
    accent: 'var(--color-info)',
    description: 'Color classification, IR output lanes, grip force, and INA226 power readings.',
    to: '/monitoring',
  },
  {
    id: 'analytics',
    name: 'Data & reports',
    label: 'Data & reports',
    icon: FileBarChart2,
    accent: 'var(--color-violet)',
    description: 'Measurement history, sorting results, CSV/XLSX import-export, and PDF reports.',
    to: '/history',
  },
  {
    id: 'system',
    name: 'System settings',
    label: 'System settings',
    icon: Settings2,
    accent: 'var(--color-warning)',
    description: 'Data sources, RFID whitelist, system alerts, and account settings.',
    to: '/settings',
  },
];

export const navGroups: NavGroup[] = [
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      { to: '/dashboard', title: 'Workspace', icon: Home },
    ],
  },
  {
    id: 'operations',
    label: 'Robot operations',
    items: [
      { to: '/operations', title: 'Overview', icon: LayoutDashboard },
      { to: '/control', title: 'Robot controls', icon: SlidersHorizontal },
      { to: '/diagnostics', title: 'Diagnostics', icon: Cpu },
    ],
  },
  {
    id: 'monitoring',
    label: 'Sensor monitoring',
    items: [
      { to: '/monitoring', title: 'All sensors', icon: Activity },
      { to: '/monitoring/color', title: 'Color sensor', icon: Palette },
      { to: '/monitoring/ir', title: 'IR lanes', icon: ScanLine },
      { to: '/monitoring/gripper', title: 'Grip force', icon: Fingerprint },
      { to: '/monitoring/power', title: 'Power & energy', icon: Zap },
    ],
  },
  {
    id: 'analytics',
    label: 'Data & reports',
    items: [
      { to: '/history', title: 'History', icon: FileBarChart2 },
      { to: '/cycles', title: 'Sorting results', icon: Palette },
      { to: '/data', title: 'Import & export', icon: Database },
      { to: '/reports', title: 'Reports', icon: FileSpreadsheet },
    ],
  },
  {
    id: 'system',
    label: 'System settings',
    items: [
      { to: '/settings', title: 'Configuration', icon: Settings2 },
      { to: '/rfid', title: 'RFID cards', icon: CreditCard },
      { to: '/notifications', title: 'Notifications', icon: Bell },
      { to: '/account', title: 'Account', icon: ShieldCheck },
    ],
  },
];

export function resolveBreadcrumb(pathname: string): { group: string; page: string } {
  for (const group of navGroups) {
    const match = group.items.find((item) => item.to === pathname);
    if (match) return { group: group.label, page: match.title };
  }
  return { group: 'Workspace', page: 'CLARA' };
}
