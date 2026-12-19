// Run in the disposable host directory after the overlay, without any real profiles.
import './tests/helpers/isolate-profile.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { finishJob, nativeFixture } from './tests/helpers/native-fixture.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { test } from 'node:test';
import { runtimeContext, withContext } from './server/stratax-context.mjs';
import { createLocalShare } from './server/local-share.mjs';

test('Changing context preserves the prepared model and leaves the input profile intact', () => {
    const args = ['--native-dense-gguf', 'trunk.gguf', '--pack', 'pack', '--max-context', '65536'];
    const config = { custom: true, args, vision: {gpu: true} };
    assert.ok(runtimeContext(config));
    assert.equal(withContext(config), config);
    const changed = withContext(config, 81920);
    assert.deepEqual(changed.args, [...args.slice(0, -1), '81920']);
    assert.equal(changed.ui_context_chosen, true);
    assert.equal(config.args.at(-1), '65536');
    assert.equal(changed.vision, config.vision);
    for (const n of [0, 1023, 1040.5, '81920', 2097153]) assert.throws(() => withContext(config, n));
    for (const patch of [{custom:false}, {args:[]}, {args:args.concat(args)}, {user_args:['--max-context', '65536']}])
        assert.equal(runtimeContext({...config, ...patch}), false);
});

test('The LAN endpoint remembers a successful bind and refuses a busy or invalid port', async t => {
    process.env.STRATA_HOME = process.cwd() + '/test-home';
    process.env.STRATA_MODELS_DIR = process.env.STRATA_HOME + '/models';
    const serving = await import('./server/serving.mjs');
    const store = await import('./server/store.mjs');
    delete process.env.STRATA_SHARE_PORT;
    serving.init(null, {port: 18791});
    assert.equal(serving.sharePort(), 8792);
    store.update({serving: {shareOnStart: true}});
    assert.equal(serving.sharePort(), 18792);
    serving.rememberSharing(false);
    assert.equal(serving.sharePort(), 18792);
    const host = '127.0.0.1';
    const blocker = createServer().listen(0, host);
    await once(blocker, 'listening');
    const port = blocker.address().port;
    t.after(() => blocker.close());
    const share = createLocalShare({host, hasKey: () => true, changed: () => serving.setSharing(share.state()),
        handle: (_req, res) => res.end('models')});
    t.after(() => share.stop());
    for (const n of [0, 1023, '8792', 65536, 5000.5, port]) await assert.rejects(share.start(n));
    assert.equal(share.state().active, false);
    await new Promise(resolve => blocker.close(resolve));
    await share.start(port);
    serving.rememberSharing(true, port);
    assert.equal(serving.state().sharing.port, port);
    assert.equal(serving.sharingWasOn(), true);
    await assert.rejects(share.start(port - 1));
    assert.equal(await (await fetch(share.state().url + '/models')).text(), 'models');
    assert.equal((await fetch('http://' + host + ':' + port + '/api/health')).status, 404);
    await share.stop();
    serving.rememberSharing(false);
    assert.equal(serving.sharingWasOn(), false);
    assert.equal(serving.state().sharing.port, port);
});

test('Native Control saves context only after readiness and refuses app replacement', async t => {
    const f = nativeFixture();
    t.after(() => f.cleanup());
    const path = f.repo + '/strata-iq2_xs.json';
    const read = () => JSON.parse(readFileSync(path, 'utf8'));
    const args = ['--native-dense-gguf', f.repo + '/trunk.gguf', '--pack', 'pack', '--max-context', '32768'];
    writeFileSync(args[1], 'fixture');
    writeFileSync(path, JSON.stringify({ ...read(), custom: true, args, args_written: args }));
    const state = await f.control.refresh(true);
    assert.equal(state.installed.models[0].runtimeContext, true);
    assert.throws(() => f.control.operation('update-strata'), /stratax\/update/);
    f.setHealthWait(true);
    const job = f.control.operation('load', { model: 'iq2_xs', contextChosen: true, strataxContext: 81920 });
    try {
        for (let n = 0; n < 200 && !f.hasPendingHealth(); ++n) await new Promise(resolve => setTimeout(resolve, 10));
        assert.ok(f.hasPendingHealth(), f.control.state().jobs.find(j => j.id === job.id)?.error);
        assert.deepEqual(read().args, args);
    } finally { f.releaseHealth(); }
    const result = await finishJob(f.control, job.id);
    assert.equal(result.state, 'done', result.error);
    const saved = read();
    assert.equal(saved.args[saved.args.indexOf('--max-context') + 1], '81920');
    assert.equal(saved.ui_context_chosen, true);
    assert.equal(f.control.state().instances[0].context, 81920);
});

test('Qwen4 advertises only the supported efforts, including alias rows and default props', async () => {
    const { nativeModelEntries } = await import('./server/native-models.mjs');
    const { modelProps } = await import('./server/stratax-discovery.mjs');
    const rows = nativeModelEntries([
        { id: 'a', status: 'ready', apiModelId: 'other' },
        { id: 'b', status: 'ready', model: 'qwen4-35b-a3b-custom', apiModelId: 'demo', aliases: ['alias'],
            context: 65536, vision: true, metrics: {engine: {max_context: 81920}} },
        { id: 'c', status: 'starting', apiModelId: 'loading' },
    ]);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].chat_template_caps, undefined);
    for (const row of rows.slice(1)) assert.deepEqual(row.reasoning_effort_levels, ['none', 'low', 'high', 'xhigh']);
    assert.deepEqual(modelProps(rows, 'b'), {
        model_alias: 'demo', default_generation_settings: {n_ctx: 81920}, modalities: {vision: true},
        chat_template_caps: {reasoning_effort_levels: ['low','high','xhigh'], can_disable_thinking: true},
    });
    assert.equal(modelProps([], 'b'), null);
});

test('The HTTP proxy socket answers inference requests only and stops with sharing', async t => {
    const { request } = await import('node:http');
    const socketPath = process.cwd() + '/test.sock';
    const share = createLocalShare({hasKey: () => false, handle: (_req, res, path) => res.end(path)});
    t.after(async () => { await share.stop(); delete process.env.STRATAX_HTTP_SOCKET; });
    delete process.env.STRATAX_HTTP_SOCKET;
    await assert.rejects(share.start(80));
    process.env.STRATAX_HTTP_SOCKET = socketPath;
    const get = (path, method = 'GET') => new Promise((resolve, reject) => {
        request({socketPath, path, method, agent:false}, res => { res.resume(); resolve(res.statusCode); })
            .on('error', reject).end();
    });
    assert.equal((await share.start(80)).port, 80);
    for (const path of ['/v1/models', '/props']) assert.equal(await get(path), 200);
    for (const path of ['/api/native', '/api/health', '/']) assert.equal(await get(path), 404);
    assert.equal(await get('/props', 'POST'), 404);
    await share.stop();
    await assert.rejects(get('/v1/models'));
});

test('Discovery is read-only and concurrent requests share one native load', async t => {
    const {catalog,onDemand} = await import('./server/stratax-on-demand.mjs');
    const f = nativeFixture();
    t.after(() => f.cleanup());
    const before = await f.control.refresh(true);
    const {rows,props} = catalog(before,'iq3_s');
    assert.equal(props.model_alias,'iq3_s');
    assert.equal(rows.length,2);
    assert.ok(rows.every(r => !r.loaded && r.context_length === 32768 && r.modalities.includes('image')));
    assert.equal(f.control.state().jobs.length,0);
    const load = onDemand(f.control, {state:()=>({stats:{}})});
    const request = model => load.prepare({model,messages:[{role:'user',content:'hi'}]},'/v1/chat/completions');
    await assert.rejects(request('iq'), {status:409});
    await assert.rejects(request('not-a-model'), {status:404});
    await assert.rejects(load.prepare({model:'iq3_s'},'/v1/chat/completions'), {status:400});
    assert.equal(f.control.state().jobs.length,0);
    const first = request('IQ3');
    const second = load.prepare({model:'iq3_s',input:'hi'},'/v1/responses');
    await assert.rejects(request('iq2_xs'),{status:409});
    await Promise.all([first,second]);
    await request('iq3_s');
    const after = f.control.state();
    assert.equal(after.jobs.length,1);
    assert.equal(after.instances.length,1);
    const active = catalog(after);
    assert.equal(active.rows.filter(r=>r.id==='iq3_s').length,1);
    assert.ok(active.rows[0].loaded);
    assert.equal(active.props.model_alias,'iq3_s');
});

test('Do not publish incomplete profiles, interrupt generation or expose a failed job log', async () => {
    const {catalog,onDemand} = await import('./server/stratax-on-demand.mjs');
    const model = 'qwen4-35b-a3b-custom';
    const state = {jobs:[],instances:[],installed:{models:[
        {model,ready:true,context:131072,images:'yes',configPath:'/secret'},
        {model:'partial',ready:true,partsMissing:1},
        {model:'old',ready:true,settings_epoch:{refresh:true}},
        {model:'missing',ready:false},
    ]}};
    const {rows,props} = catalog(state);
    assert.equal(rows.length,1);
    assert.equal(JSON.stringify(rows).includes('/secret'),false);
    assert.deepEqual(rows[0].reasoning_effort_levels,['none','low','high','xhigh']);
    assert.equal(props.default_generation_settings.n_ctx,131072);
    assert.equal(props.modalities.vision,true);
    let count = 0;
    const native = {state:()=>state,operation:(kind,args)=>{
        count++;
        assert.equal(kind,'load');
        assert.deepEqual(args,{model});
        return {state:'error',error:'/secret'};
    }};
    const stats = {running:1};
    const load = onDemand(native,{state:()=>({stats})});
    const request = () => load.prepare({model,port:1234,messages:[{role:'user',content:'hi'}]},'/v1/messages');
    await assert.rejects(request(),{status:409});
    assert.equal(count,0);
    stats.running=0;
    for (let n=0;n<2;n++) await assert.rejects(request(), e => e.status===503 && !e.message.includes('/secret'));
    assert.equal(count,2);
});
