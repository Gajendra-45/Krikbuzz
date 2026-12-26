import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LineChart,
  Line,
} from 'recharts';

export function MatchStatsPanel({ match }) {
  if (!match || !match.innings?.length) {
    return (
      <div className="card-surface p-8 text-center text-sm text-slate-400">
        Match statistics will appear once deliveries are recorded.
      </div>
    );
  }

  const innings = match.innings[match.innings.length - 1];
  let cumulative = 0;
  const overData = (innings.overBreakdown || []).map((o) => {
    cumulative += o.runs;
    return {
      over: `Ov ${o.over}`,
      runs: o.runs,
      total: cumulative,
      wickets: o.wickets,
    };
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Fours', value: innings.fours },
          { label: 'Sixes', value: innings.sixes },
          { label: 'Dot Balls', value: innings.dotBalls },
          { label: 'Extras', value: innings.extras?.total ?? 0 },
        ].map((stat) => (
          <div key={stat.label} className="card-surface p-4">
            <p className="text-xs uppercase tracking-wider text-slate-400">{stat.label}</p>
            <p className="mt-1 text-2xl font-bold text-white tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      {overData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card-surface p-4">
            <h3 className="text-sm font-semibold text-white mb-4">Runs per Over ({innings.battingTeam})</h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1D2C49" />
                  <XAxis dataKey="over" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F182A',
                      borderColor: '#2A3D61',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Bar dataKey="runs" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card-surface p-4">
            <h3 className="text-sm font-semibold text-white mb-4">Run Progression</h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={overData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1D2C49" />
                  <XAxis dataKey="over" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F182A',
                      borderColor: '#2A3D61',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Line type="monotone" dataKey="total" stroke="#34D399" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {match.innings.map((inn) => (
        <div key={inn.innings} className="space-y-4">
          <div className="card-surface overflow-hidden">
            <div className="px-4 py-3 bg-navy-850 border-b border-navy-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Innings {inn.innings}: {inn.battingTeam} Batting
              </h3>
              <span className="text-xs font-mono text-pitch-400 tabular-nums">
                {inn.totalRuns}/{inn.totalWickets} ({inn.overs} ov)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-navy-800">
                    <th className="py-2.5 px-4">Batter</th>
                    <th className="py-2.5 px-3 text-right">R</th>
                    <th className="py-2.5 px-3 text-right">B</th>
                    <th className="py-2.5 px-3 text-right">4s</th>
                    <th className="py-2.5 px-3 text-right">6s</th>
                    <th className="py-2.5 px-4 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-800/70">
                  {inn.batters.map((b) => (
                    <tr key={b.name} className="hover:bg-navy-850/60">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-white">{b.name}</div>
                        <div className="text-xs text-slate-400">{b.dismissal}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-white tabular-nums">{b.runs}</td>
                      <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">{b.balls}</td>
                      <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">{b.fours}</td>
                      <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">{b.sixes}</td>
                      <td className="py-2.5 px-4 text-right text-slate-300 tabular-nums">{b.strikeRate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card-surface overflow-hidden">
            <div className="px-4 py-3 bg-navy-850 border-b border-navy-800">
              <h3 className="text-sm font-semibold text-white">{inn.bowlingTeam} Bowling</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-navy-800">
                    <th className="py-2.5 px-4">Bowler</th>
                    <th className="py-2.5 px-3 text-right">O</th>
                    <th className="py-2.5 px-3 text-right">R</th>
                    <th className="py-2.5 px-3 text-right">W</th>
                    <th className="py-2.5 px-4 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-800/70">
                  {inn.bowlers.map((bw) => (
                    <tr key={bw.name} className="hover:bg-navy-850/60">
                      <td className="py-2.5 px-4 font-medium text-white">{bw.name}</td>
                      <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">{bw.overs}</td>
                      <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">{bw.runs}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-pitch-400 tabular-nums">{bw.wickets}</td>
                      <td className="py-2.5 px-4 text-right text-slate-300 tabular-nums">{bw.economy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
