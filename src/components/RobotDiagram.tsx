export function RobotDiagram({
  running = false,
  angle = 90,
}: {
  running?: boolean;
  angle?: number | null;
}) {
  return (
    <svg
      className={`robot-diagram ${running ? 'working' : ''}`}
      viewBox="0 0 660 390"
      role="img"
      aria-label="CLARA robotic arm illustration (commanded pose, not measured position)"
    >
      <defs>
        <linearGradient id="arm" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#a4b5c0" />
          <stop offset=".5" stopColor="#5b6f7c" />
          <stop offset="1" stopColor="#334754" />
        </linearGradient>
        <linearGradient id="armLight">
          <stop stopColor="#dbe7e9" />
          <stop offset="1" stopColor="#879ba8" />
        </linearGradient>
        <radialGradient id="floor">
          <stop stopColor="#10b981" stopOpacity=".14" />
          <stop offset="1" stopColor="#10b981" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="330" cy="307" rx="260" ry="70" fill="url(#floor)" />
      <g stroke="var(--color-border-strong)" strokeWidth="1" opacity=".55">
        <path
          d="M60 292l270-100 270 100-270 95zM120 314l270-100M180 337l270-100M240 360l270-100M120 270l270 100M180 247l270 100M240 225l270 100"
          fill="none"
        />
        <ellipse
          cx="308"
          cy="304"
          rx="130"
          ry="40"
          fill="none"
          strokeDasharray="5 7"
        />
      </g>
      <g>
        <path d="M227 300l64-24 91 27-65 29z" fill="#253945" stroke="#57777f" />
        <path
          d="M227 300v11l90 30v-9M317 332l65-29v11l-65 27"
          fill="#172832"
          stroke="#46616d"
        />
        <ellipse cx="304" cy="290" rx="42" ry="17" fill="#607684" />
        <path d="M262 268v23c0 21 84 21 84 0v-23" fill="url(#arm)" />
        <ellipse cx="304" cy="268" rx="42" ry="17" fill="#a6b9c2" />
        <ellipse cx="304" cy="268" rx="26" ry="10" fill="#263e48" />
      </g>
      <g
        className="arm-art"
        style={{
          transform: `rotate(${running ? ((angle ?? 90) - 90) / 20 : 0}deg)`,
          transformOrigin: '304px 268px',
        }}
      >
        <path
          d="M288 267l-18-104 34-9 20 107z"
          fill="url(#armLight)"
          stroke="#d0dfe1"
        />
        <path d="M297 260l-14-90 11-3 17 91" fill="#405963" />
        <circle
          cx="286"
          cy="163"
          r="27"
          fill="#314b59"
          stroke="#b5c9d0"
          strokeWidth="5"
        />
        <circle
          cx="286"
          cy="163"
          r="15"
          fill="#1c303b"
          stroke="#799da7"
          strokeWidth="3"
        />
        <circle cx="286" cy="163" r="5" fill="#34d399" />
        <path
          d="M290 144l112-59 17 28-113 65z"
          fill="url(#armLight)"
          stroke="#d5e5e7"
        />
        <path d="M307 150l84-44 6 10-84 46z" fill="#415965" />
        <circle
          cx="412"
          cy="98"
          r="22"
          fill="#395563"
          stroke="#b1c4cd"
          strokeWidth="4"
        />
        <circle
          cx="412"
          cy="98"
          r="12"
          fill="#1e3440"
          stroke="#789ba7"
          strokeWidth="3"
        />
        <path
          d="M429 92l39 22-12 23-40-23z"
          fill="url(#arm)"
          stroke="#a7bec9"
        />
        <path d="M457 110l18 9-10 23-19-9z" fill="#273f4b" stroke="#34d399" />
        <path
          d="M472 123l24 14-4 26-13-3 3-17-17-9M464 139l8 26 25 13 6-11-20-10-6-23"
          fill="none"
          stroke="#b2c9d3"
          strokeWidth="7"
          strokeLinejoin="round"
        />
        <path
          d="M279 250q-28-59-11-87t127-80"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="3"
          opacity=".8"
        />
      </g>
      <g fontFamily="var(--font-mono)" fontSize="10">
        <path d="M263 159h-73l-16-14" fill="none" stroke="var(--color-accent)" opacity=".7" />
        <circle cx="263" cy="159" r="3" fill="var(--color-accent)" />
        <text x="86" y="139" fill="var(--color-text-secondary)">
          06 SERVO / PCA9685
        </text>
        <path d="M477 126h66l18-16" fill="none" stroke="var(--color-accent)" opacity=".7" />
        <text x="495" y="100" fill="var(--color-text-secondary)">
          GRIPPER
        </text>
        <path d="M329 278h90l20 18" fill="none" stroke="var(--color-accent)" opacity=".7" />
        <text x="443" y="302" fill="var(--color-text-secondary)">
          ESP32
        </text>
      </g>
      <g transform="translate(514 265)">
        <path d="M0 0l25-9 25 9-25 10z" fill="#34d399" />
        <path d="M0 0v25l25 11V10z" fill="#059669" />
        <path d="M25 10l25-10v25L25 36z" fill="#047857" />
      </g>
    </svg>
  );
}
