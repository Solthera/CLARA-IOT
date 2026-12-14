import { useId } from 'react';
import { Activity } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { number, time } from '../lib/api';
import type { Point } from '../lib/types';

export function Chart({
  points,
  unit = 'W',
  color = 'var(--chart-accent)',
  height = 220,
  historical = false,
}: {
  points: Point[];
  unit?: string;
  color?: string;
  height?: number;
  historical?: boolean;
}) {
  const id = useId().replaceAll(':', '');

  if (!points.length) {
    return (
      <div className="empty-chart" style={{ height }}>
        <Activity size={24} aria-hidden="true" />
        <span>No measurements in this period</span>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 10, right: 8, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--color-border)" vertical={false} strokeDasharray="3 4" />
          <XAxis
            dataKey="timestamp"
            tickFormatter={(v) =>
              historical
                ? new Date(v).toLocaleString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : time(v).slice(0, 5)
            }
            minTickGap={55}
            tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={50}
          />
          <Tooltip
            contentStyle={{
              background: 'var(--color-surface)',
              border: '1px solid var(--color-border-strong)',
              borderRadius: 8,
              color: 'var(--color-text)',
              fontSize: 12,
            }}
            labelFormatter={(v) => time(String(v), true)}
            formatter={(v) => [`${number(Number(v), 2)} ${unit}`, 'Reading']}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            fill={`url(#${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
