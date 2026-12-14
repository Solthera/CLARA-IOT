export type User = { id: number; username: string; role: 'admin' | 'viewer' };
export type Source = 'simulator' | 'device' | 'import';
export type Point = { timestamp: string; value: number };
export type Metric = { label: string; unit: string; sensor: string };
export type Stats = {
  count: number;
  average: number | null;
  minimum: number | null;
  maximum: number | null;
  first: string | null;
  last: string | null;
};
export type History = {
  metric: string;
  metricInfo: Metric;
  source: Source;
  days: number;
  since: string;
  until: string;
  stats: Stats;
  points: Point[];
  aggregation: string;
};
export type Command = {
  id: number;
  timestamp: string;
  type: string;
  payload: string;
  username: string;
  status: string;
  message: string;
  transport?: 'mqtt' | 'http' | null;
};
export type SortingPlan = {
  blue: string;
  red: string;
  yellow: string;
  unknownPolicy: 'hold' | 'reject';
};
export type Dashboard = {
  source: 'simulator' | 'device';
  online: boolean;
  stationOnline?: boolean;
  serverTime: string;
  state: {
    mode: 'manual' | 'auto' | 'gamepad';
    running: boolean;
    phase: string;
    category: string | null;
    angles: (number | null)[];
    lastSeen: string | null;
  };
  sortingPlan: SortingPlan;
  nextBox: string | null;
  links: {
    sensorStation: boolean | null;
    espNow: boolean | null;
    ps4: boolean | null;
    gamepadSupported: boolean;
    updatedAt: string | null;
  };
  latest: Record<string, { value: number; timestamp: string; unit: string } | null>;
  cycles: { category: string; count: number }[];
  totals: { total: number; avgDuration: number | null };
  failures: number;
  events: { id: number; timestamp: string; level: string; title: string; detail: string }[];
  recentCycles: {
    id: number;
    timestamp: string;
    category: string;
    duration: number;
    status: string;
    disposition: 'sorted' | 'rejected';
  }[];
  commands: Command[];
  power: Point[];
  metrics: Record<string, Metric>;
};

export type PageProps = {
  data: Dashboard;
  user: User;
  send: (type: string, payload?: object) => Promise<void>;
  busy: boolean;
  notify: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
};
