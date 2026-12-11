import React, { useEffect, useState } from 'react';
import { api, API_BASE_URL } from '../api';

type Event = {
  service: string;
  timestamp: number;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
};

type Snapshot = {
  metrics: {
    service: string; requests: number; errors: number; p95Ms: number | null;
    lastSeen: number | null; sampleLimitReached: boolean;
  }[];
  logs: Event[];
};

async function readTelemetry<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(API_BASE_URL + '/observability' + path, {
    headers: { Authorization: 'Bearer ' + api.getToken() },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    cache: 'no-store',
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Sesi admin diperlukan untuk melihat telemetri.');
  }
  if (!response.ok) throw new Error('Telemetri gagal dimuat.');
  return response.json();
}

const displayTime = (timestamp: number) => new Date(timestamp).toLocaleTimeString('id-ID');
const count = new Intl.NumberFormat('id-ID');

export default function ObservabilityView() {
  const [service, setService] = useState('');
  const [level, setLevel] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  const [traceId, setTraceId] = useState('');
  const [spans, setSpans] = useState<Event[]>();
  const [traceError, setTraceError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const query = new URLSearchParams({ service, level });
        const result = await readTelemetry<Snapshot>('?' + query, controller.signal);
        if (controller.signal.aborted) return;
        setSnapshot(result);
        setError('');
      } catch (err) {
        if (controller.signal.aborted) return;
        setSnapshot(undefined);
        setError((err as Error).message);
      }
      timer = setTimeout(poll, 15_000);
    };
    setSnapshot(undefined);
    setError('');
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [service, level, refresh]);

  useEffect(() => {
    setSpans(undefined);
    setTraceError('');
    if (!traceId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await readTelemetry<{ spans: Event[] }>('/traces/' + traceId, controller.signal);
        if (controller.signal.aborted) return;
        setTraceError('');
        setSpans(result.spans);
      } catch (err) {
        if (controller.signal.aborted) return;
        setSpans(undefined);
        setTraceError((err as Error).message);
      }
      timer = setTimeout(poll, 15_000);
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [traceId, refresh]);

  return (
    <section className="space-y-6 text-slate-900">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Observability</h1>
          <p className="text-sm text-slate-600">Telemetri HTTP dalam 1 jam terakhir, hingga 2.000 request per aplikasi.</p>
        </div>
        <button type="button" onClick={() => setRefresh(value => value + 1)}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">Muat ulang</button>
      </header>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!snapshot && !error && <p role="status">Memuat telemetri…</p>}
      {snapshot && (
        <div className="grid gap-3 md:grid-cols-3">
          {snapshot.metrics.map(metric => (
            <article key={metric.service} className="rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="font-bold">{metric.service}</h2>
              <p className="mt-1 text-xs text-slate-600">
                {metric.lastSeen ? 'Data terakhir ' + displayTime(metric.lastSeen) : 'Belum menerima telemetri dalam periode ini'}
              </p>
              <dl className="mt-4 grid grid-cols-3 gap-1 text-sm">
                <div><dt>Request</dt><dd className="font-bold">{count.format(metric.requests)}</dd></div>
                <div><dt>Error 5xx</dt><dd className="font-bold">{metric.requests ? (metric.errors / metric.requests * 100).toFixed(1) + '%' : '—'}</dd></div>
                <div><dt>Latensi p95</dt><dd className="font-bold">{metric.p95Ms === null ? '—' : count.format(metric.p95Ms) + ' ms'}</dd></div>
              </dl>
              {metric.sampleLimitReached && <p className="mt-3 text-xs text-amber-800">Batas 2.000 request tercapai.</p>}
            </article>
          ))}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <h2 className="mr-auto font-bold">Log request</h2>
          <label className="text-sm">Aplikasi
            <select value={service} onChange={event => setService(event.target.value)} className="ml-2 rounded-lg border border-slate-300 p-1">
              <option value="">Semua</option>
              <option value="portal_kolab">portal_kolab</option>
              <option value="presencekolab">presencekolab</option>
              <option value="socialcreditkolab">socialcreditkolab</option>
            </select>
          </label>
          <label className="text-sm">Status
            <select value={level} onChange={event => setLevel(event.target.value)} className="ml-2 rounded-lg border border-slate-300 p-1">
              <option value="">Semua</option>
              <option value="warn">4xx</option>
              <option value="error">5xx</option>
            </select>
          </label>
        </div>
        {snapshot && (snapshot.logs.length === 0
          ? <p className="text-sm text-slate-600">Belum ada log untuk filter ini.</p>
          : <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="[&>th]:p-2"><th>Waktu</th><th>Aplikasi</th><th>Endpoint</th><th>Status</th><th>Durasi</th><th>Trace</th></tr></thead>
                <tbody>{snapshot.logs.map(log => (
                  <tr key={log.spanId} className="border-t border-slate-100 [&>td]:p-2">
                    <td>{displayTime(log.timestamp)}</td><td>{log.service}</td><td className="font-mono text-xs">{log.method} {log.route}</td>
                    <td className={log.status >= 400 ? 'font-semibold text-red-700' : ''}>{log.status}</td>
                    <td className="whitespace-nowrap">{count.format(log.durationMs)} ms</td>
                    <td><button type="button" onClick={() => setTraceId(log.traceId)}
                      aria-pressed={traceId === log.traceId}
                      className="whitespace-nowrap font-semibold text-orange-800 underline">Lihat trace</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>)}
      </section>

      {traceId && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">Detail trace</h2>
            <button type="button" onClick={() => setTraceId('')} className="text-sm font-semibold text-orange-800">Tutup trace</button>
          </div>
          <p className="break-all font-mono text-xs text-slate-600">{traceId}</p>
          {traceError && <p role="alert" className="text-sm text-red-700">{traceError}</p>}
          {!spans && !traceError && <p role="status">Memuat span…</p>}
          {spans?.length === 0 && <p className="text-sm text-slate-600">Span sudah di luar periode atau belum diterima.</p>}
          {spans && spans.length > 0 && <ol className="mt-3 divide-y divide-slate-100">
            {spans.map(span => (
              <li key={span.spanId} className="py-2 text-sm">
                <p className="break-all"><strong>{span.service}</strong> · {span.method} {span.route} · HTTP {span.status} · {count.format(span.durationMs)} ms</p>
                <p className="break-all font-mono text-xs text-slate-600">Span {span.spanId}{span.parentSpanId && ' · Induk ' + span.parentSpanId}</p>
              </li>
            ))}
          </ol>}
        </section>
      )}
    </section>
  );
}
