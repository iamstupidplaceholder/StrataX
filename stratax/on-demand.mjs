import { setTimeout as sleep } from 'node:timers/promises';
import { nativeModelEntries } from './native-models.mjs';
import { modelProps, thinking } from './stratax-discovery.mjs';

const ready = state => (state.installed?.models ?? []).filter(m =>
    m.model && m.ready && !m.retired && !m.settings_epoch?.refresh && !m.partsMissing);
const view = row => ({
    ...row, loaded: row.status.value === 'loaded', modalities: row.architecture.input_modalities,
});

// Expose only client metadata. Installed records also contain paths and launch settings.
export function catalog(state, last) {
    const rows = nativeModelEntries(state.instances).map(view);
    const ids = new Set(rows.map(r => r.id));
    const profiles = ready(state);
    const loading = state.jobs.find(j => j.kind === 'load' && j.state === 'running')?.model;
    for (const m of profiles) {
        if (ids.has(m.model)) continue;
        const vision = m.visionEnabled !== false && m.images && m.images !== 'off' && !m.picturesMissing;
        rows.push(view({
            id: m.model, object: 'model', owned_by: 'strata',
            status: { value: loading === m.model ? 'loading' : 'unloaded' },
            architecture: { input_modalities: vision ? ['text','image'] : ['text'], output_modalities: ['text'] },
            ...(m.context > 0 ? {context_length: m.context} : {}),
            meta: {}, ...thinking(m),
        }));
        ids.add(m.model);
    }
    const primary = rows.find(r => !r.alias_of && r.loaded && r.meta.instanceId === state.defaultId)
        ?? rows.find(r => r.loaded) ?? rows.find(r => r.id === last) ?? rows[0];
    if (primary && primary !== rows[0]) rows.unshift(...rows.splice(rows.indexOf(primary), 1));
    return { rows, props: modelProps(rows, state.defaultId) };
}

function failure(status, message) {
    return Object.assign(new Error(message), { status });
}

// A single shared load job per server. Never pass request-supplied options to Control.
export function onDemand(native, serving) {
    let pending;
    async function waitForLoad(job) {
        while (job?.state === 'running') {
            await sleep(200);
            job = native.state().jobs.find(j => j.id === job.id);
        }
        if (job?.state !== 'done') throw failure(503, 'Model load failed. Check the load job in StrataX.');
    }
    async function prepare(body, path) {
        if (typeof body?.model !== 'string' || !body.model.trim()) {
            if (body?.model === undefined && native.state().instances.length) return;
            throw failure(400, 'Specify a model ID from /v1/models.');
        }
        const state = native.state();
        const name = body.model.trim().toLowerCase();
        const entries = ready(state);
        const live = state.instances.filter(i => i.status === 'ready');
        const exact = live.find(i => i.apiModelId.toLowerCase() === name || i.id === body.model);
        if (exact) { body.model = exact.apiModelId; return; }
        const aliases = live.filter(i => i.aliases?.some(a => a.toLowerCase() === name));
        if (aliases.length > 1) throw failure(409, 'Ambiguous model alias. Use a full ID from /v1/models.');
        if (aliases.length) { body.model = aliases[0].apiModelId; return; }
        const matches = entries.filter(m => m.model.toLowerCase().startsWith(name));
        const profile = matches.find(m => m.model.toLowerCase() === name) ?? (matches.length === 1 && matches[0]);
        if (!profile) {
            if (matches.length) throw failure(409, 'Ambiguous model prefix. Use a full ID from /v1/models.');
            throw failure(404, 'Unknown or unprepared model. See /v1/models.');
        }
        const model = profile.model;
        body.model = model;
        const valid = path === '/v1/responses'
            ? typeof body.input === 'string' || Array.isArray(body.input)
            : Array.isArray(body.messages) && body.messages.length;
        if (!valid) throw failure(400, 'Missing input or messages.');
        if (pending && pending.model !== model) throw failure(409, 'Another model is loading.');
        if (!pending) {
            let job = state.jobs.find(j => j.state === 'running');
            if (job && (job.kind !== 'load' || job.model !== model))
                throw failure(409, 'Another engine operation is running.');
            if (!job) {
                const stats = serving.state().stats;
                if (stats.running || stats.waiting || live.length > 1 ||
                    live.some(i => i.phase && i.phase !== 'idle'))
                    throw failure(409, 'Finish active requests or unload extra models before switching.');
                try { job = native.operation('load', {model}); }
                catch { throw failure(503, 'Cannot start this model. Check Models in StrataX.'); }
            }
            pending = { model, done: waitForLoad(job).finally(() => { pending = undefined; }) };
        }
        await pending.done;
        if (!native.state().instances.some(i => i.apiModelId === model && i.status === 'ready'))
            throw failure(503, 'The requested model is no longer ready.');
    }
    return { prepare };
}
