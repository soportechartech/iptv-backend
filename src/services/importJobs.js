// Administrador de trabajos en segundo plano para importaciones grandes con verificación online.
// Evita cortes por timeout de Cloudflare (~100 s) y mantiene liviano el consumo de memoria/DB en la netbook.
import { HttpError } from '../errors.js';
import { randomToken } from '../util.js';

const jobs = new Map(); // id -> job interno
let currentRunningId = null;
let lastVisibleId = null;

function trimHistory() {
  if (jobs.size <= 12) return;
  for (const [id, j] of jobs.entries()) {
    if (j.status !== 'running' && id !== lastVisibleId) {
      jobs.delete(id);
      if (jobs.size <= 10) break;
    }
  }
}

export function jobView(j) {
  if (!j) return null;
  const elapsedMs = (j.finishedAt ? new Date(j.finishedAt).getTime() : Date.now()) - new Date(j.startedAt).getTime();
  const pct = j.toCheck > 0
    ? Math.min(100, Math.round((j.checked / j.toCheck) * 100))
    : (j.entries > 0 ? Math.min(100, Math.round((j.processed / j.entries) * 100)) : (j.status === 'done' ? 100 : 0));
  return {
    id: j.id,
    source: j.source,
    defaultType: j.defaultType,
    status: j.status,
    phase: j.phase,
    entries: j.entries,
    toCheck: j.toCheck,
    checked: j.checked,
    processed: j.processed,
    percent: j.status === 'done' ? 100 : pct,
    inserted: j.inserted,
    updated: j.updated,
    skipped: j.skipped,
    offline: j.offline,
    onlineChecked: j.checked,
    hidden: j.hidden,
    categories: j.categories,
    offlineSamples: j.offlineSamples,
    offlineReasons: j.offlineReasons,
    error: j.error,
    elapsedSeconds: Math.max(0, Math.round(elapsedMs / 1000)),
    startedAt: j.startedAt,
    updatedAt: j.updatedAt,
    finishedAt: j.finishedAt,
  };
}

export function getActiveImportJob() {
  if (currentRunningId && jobs.has(currentRunningId)) {
    const r = jobs.get(currentRunningId);
    if (r.status === 'running') return jobView(r);
  }
  if (lastVisibleId && jobs.has(lastVisibleId)) {
    return jobView(jobs.get(lastVisibleId));
  }
  return null;
}

export function getImportJob(id) {
  const j = jobs.get(String(id ?? ''));
  if (!j) throw new HttpError(404, 'import_job_not_found', 'Importación no encontrada');
  return jobView(j);
}

export function cancelImportJob(id) {
  const j = jobs.get(String(id ?? ''));
  if (!j) throw new HttpError(404, 'import_job_not_found', 'Importación no encontrada');
  if (j.status === 'running') {
    j.cancelRequested = true;
    j.phase = 'cancelling';
    j.updatedAt = new Date().toISOString();
  }
  return jobView(j);
}

export function dismissImportJob(id) {
  const sid = String(id ?? '');
  if (!sid || lastVisibleId === sid) lastVisibleId = null;
  return { ok: true };
}

export function startImportJob({ source = 'm3u', defaultType = 'live', entries = 0, toCheck = 0, runner }) {
  if (currentRunningId) {
    const cur = jobs.get(currentRunningId);
    if (cur && cur.status === 'running') {
      throw new HttpError(
        409,
        'import_job_running',
        `Ya hay una importación verificando online en curso (${cur.checked}/${cur.toCheck}). Esperá a que termine o cancelala primero.`,
        { job: jobView(cur) },
      );
    }
  }
  const now = new Date().toISOString();
  const job = {
    id: randomToken(10),
    source,
    defaultType,
    status: 'running',
    phase: 'checking',
    entries,
    toCheck,
    checked: 0,
    processed: 0,
    inserted: 0,
    updated: 0,
    skipped: 0,
    offline: 0,
    hidden: 0,
    categories: 0,
    offlineSamples: [],
    offlineReasons: {},
    error: null,
    cancelRequested: false,
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
  };
  jobs.set(job.id, job);
  currentRunningId = job.id;
  lastVisibleId = job.id;
  trimHistory();

  Promise.resolve()
    .then(() => runner(job))
    .then(() => {
      if (job.status === 'running') job.status = job.cancelRequested ? 'cancelled' : 'done';
      job.phase = 'done';
      job.finishedAt = new Date().toISOString();
      job.updatedAt = job.finishedAt;
    })
    .catch((err) => {
      job.status = 'error';
      job.phase = 'error';
      job.error = err?.message || 'Error inesperado durante la importación';
      job.finishedAt = new Date().toISOString();
      job.updatedAt = job.finishedAt;
    })
    .finally(() => {
      if (currentRunningId === job.id) currentRunningId = null;
    });

  return jobView(job);
}
