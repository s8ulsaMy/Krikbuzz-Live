import WebSocket from 'ws';

function parseArgs(argv) {
  const args = {
    url: process.env.PUBLIC_WS_URL || '',
    matchId: 'demo',
    clients: 50,
    durationMs: 25000,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const key = argv[i];
    const val = argv[i + 1];
    if (key === '--url' && val) {
      args.url = val;
      i += 1;
    } else if (key === '--match' && val) {
      args.matchId = val;
      i += 1;
    } else if (key === '--clients' && val) {
      args.clients = Number.parseInt(val, 10);
      i += 1;
    } else if (key === '--duration-ms' && val) {
      args.durationMs = Number.parseInt(val, 10);
      i += 1;
    }
  }
  return args;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  const { url, matchId, clients, durationMs } = parseArgs(process.argv);
  if (!url || (!url.startsWith('ws://') && !url.startsWith('wss://'))) {
    console.error('Usage: node scripts/public-ws-benchmark.mjs --url wss://<render-domain>/ws [--match demo] [--clients 50] [--duration-ms 25000]');
    process.exit(1);
  }

  const baseWs = url.replace(/\/$/, '');
  const targetUrl = `${baseWs}?matchId=${encodeURIComponent(matchId)}&since=0`;
  console.log(`Connecting ${clients} WebSocket clients to ${targetUrl} for ${durationMs}ms...`);

  const clientStates = [];
  const firstSeenAtBySeq = new Map();
  const latencies = [];

  const sockets = await Promise.all(
    Array.from({ length: clients }, (_, idx) => {
      return new Promise((resolve) => {
        const state = { idx, connected: false, seqs: [], duplicates: 0, errors: 0 };
        clientStates.push(state);
        const ws = new WebSocket(targetUrl);

        ws.on('open', () => {
          state.connected = true;
          resolve(ws);
        });

        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString());
            if (msg?.type === 'ball' && Number.isInteger(msg.seq)) {
              const now = Date.now();
              if (state.seqs.includes(msg.seq)) {
                state.duplicates += 1;
              } else {
                state.seqs.push(msg.seq);
              }
              if (!firstSeenAtBySeq.has(msg.seq)) {
                firstSeenAtBySeq.set(msg.seq, now);
              } else {
                latencies.push(now - firstSeenAtBySeq.get(msg.seq));
              }
            }
          } catch {
            // ignore non-JSON
          }
        });

        ws.on('error', () => {
          state.errors += 1;
          resolve(ws);
        });
      });
    })
  );

  await new Promise((r) => setTimeout(r, durationMs));

  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.close(1000, 'Benchmark complete');
    }
  }

  const connectedCount = clientStates.filter((c) => c.connected).length;
  const totalDuplicates = clientStates.reduce((acc, c) => acc + c.duplicates, 0);
  const allSeqs = Array.from(firstSeenAtBySeq.keys()).sort((a, b) => a - b);
  const sortedLatencies = [...latencies].sort((a, b) => a - b);

  const summary = {
    clientsRequested: clients,
    clientsConnected: connectedCount,
    uniqueBallsObserved: allSeqs.length,
    totalDuplicates,
    latencyMs: {
      p50: percentile(sortedLatencies, 50),
      p95: percentile(sortedLatencies, 95),
      p99: percentile(sortedLatencies, 99),
      max: sortedLatencies[sortedLatencies.length - 1] ?? 0,
    },
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
