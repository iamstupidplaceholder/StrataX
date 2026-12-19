// Adapt only the disposable build tree. Stop on upstream drift instead of silently
// dropping an option or applying a change to the wrong component.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
function edit(file, changes) {
    const path = join(root, file);
    let source = readFileSync(path, 'utf8');
    for (const [before, after] of changes) {
        if (source.split(before).length !== 2)
            throw Error(`Review StrataX overlay for ${file}: expected one occurrence of ${before}`);
        source = source.replace(before, () => after);
    }
    writeFileSync(path, source);
}

copyFileSync(new URL('./ContextSelect.tsx', import.meta.url), join(root, 'src/components/ContextSelect.tsx'));
edit('src/components/NativeModels.tsx', [
    ["import { tr }", "import { ContextSelect } from './ContextSelect';\nimport { tr }"],
    ['<Select ariaLabel={tr("Conversation context")}', '<ContextSelect key={selectedSize?.id} sizes={contextList} ariaLabel={tr("Conversation context")}'],
]);

// The LAN port is independent of the UI, the per-model ports and the tunnel.
// Persist only a successful bind. Never silently move a saved endpoint to another port.
edit('server/serving.mjs', [
    ['export function rememberSharing(on)', `// An enabled pre-StrataX listener used the next port after the private host.
export const sharePort = () => getStore().serving?.sharePort ?? Number(process.env.STRATA_SHARE_PORT ?? (sharingWasOn() ? port + 1 : 8792));
export function rememberSharing(on, requestedPort)`],
    ['shareOnStart: on === true', 'shareOnStart: on === true, sharePort: on ? requestedPort ?? sharePort() : sharePort()'],
    ['    sharing,\n', '    sharing: { httpPort: !!process.env.STRATAX_HTTP_SOCKET, port: sharePort(), ...sharing },\n'],
]);
edit('server/local-share.mjs', [
    ['import { listenProblem }', 'import { listenProblem, validModelPort }'],
    ['const boundPort = listener.address().port;', 'const boundPort = port === 80 ? 80 : listener.address().port;'],
    ['listener.listen(port,host,resolve)', 'port === 80 ? listener.listen(process.env.STRATAX_HTTP_SOCKET, resolve) : listener.listen(port,host,resolve)'],
    ["if (!isResponsesPost && !['/v1/models'", "if (!(path === '/props' && method === 'GET') && !isResponsesPost && !['/v1/models'"],
    ['return { active, url: interfaces', 'return { active, port: boundPort, url: interfaces'],
    ['async function start() {', `async function start(requested = port) {
    if (!(requested === 80 && process.env.STRATAX_HTTP_SOCKET) && !validModelPort(requested)) throw new Error('Choose a port from 1024 to 65535.');
    if (active && requested !== port) throw new Error('Stop sharing before changing the port.');`],
    ["if (listener) throw new Error('Sharing is already starting.');", "if (listener) throw new Error('Sharing is already starting.');\n    port = requested;"],
]);
edit('server/index.mjs', [
    ["await findFreePort(Number(process.env.STRATA_SHARE_PORT ?? PORT + 1), '127.0.0.1', { skip: [PORT] })", 'serving.sharePort()'],
    ['await localShare.start(); else', 'await localShare.start(body.port ?? serving.sharePort()); else'],
    ['serving.rememberSharing(body.enabled === true)', 'serving.rememberSharing(body.enabled === true, body.port)'],
]);
edit('src/lib/types.ts', [['sharing?: { active: boolean;', 'sharing?: { httpPort?: boolean; port: number; active: boolean;']]);
edit('src/lib/store.ts', [
    ['setLocalSharing(enabled: boolean)', 'setLocalSharing(enabled: boolean, port?: number)'],
    ["'/api/serving/share', { enabled }", "'/api/serving/share', { enabled, port }"],
    ['autoUpdateCheck: prefs.autoUpdateCheck === true', 'autoUpdateCheck: false'],
]);
edit('src/screens/Serving.tsx', [
    ['const [sharingOpen,', "const [portText, setPortText] = useState('');\n    const [sharingOpen,"],
    ['const twoAddresses =', `const port = Number(portText);
    const validPort = /^\\d+$/.test(portText) && ((port === 80 && serving.sharing?.httpPort) || (port >= 1024 && port <= 65535));
    const twoAddresses =`],
    ['setSharingOpen(true);', "setPortText(String(serving.sharing?.port ?? '')); setSharingOpen(true);"],
    ['disabled={pending} onClick={() => void operation(async () => { await setLocalSharing(!serving.sharing?.active);',
     'disabled={pending || (!serving.sharing?.active && !validPort)} onClick={() => void operation(async () => { await setLocalSharing(!serving.sharing?.active, port);'],
    ['{tr(serving.sharing?.active ? shareRows() : null)}', `{serving.sharing?.active ? shareRows() :
        <label className="input-field">
          <span>API · TCP ({serving.sharing?.httpPort ? '80, ' : ''}1024–65535)</span>
          <input type="text" inputMode="numeric" className="st-input" value={portText}
            disabled={pending} aria-invalid={!validPort} onChange={e => setPortText(e.target.value)} />
          {validPort ? <code style={{ overflowWrap: 'anywhere' }}>{'http://' + location.hostname + ':' + port + '/v1'}</code>
                     : <small className="inline-error">{tr('Invalid port')}</small>}
        </label>}`],
]);

// StrataX releases are managed by stratax/deploy. Keep manual engine updates.
edit('src/screens/Settings.tsx', [
    ['AutoStartSetting, AutoUpdateCheckSetting,', 'AutoStartSetting,'],
    ["{ section: 'Update', label: 'Check for updates automatically', hint: 'Quietly checks once per day on startup whether a newer Strata release is available, without downloading anything.', aliases: 'auto update check release background version', control: <AutoUpdateCheckSetting /> }",
     `{ section: 'General', label: 'Local network', hint: 'Server access is managed in Serving', aliases: 'api agent port key server sharing lan порт ключ агент', control: <a className="st-btn st-btn--sm" href="#/serving">{tr('Serving')} · API</a> }`],
]);
edit('src/components/SettingsUpdates.tsx', [
    ["versionRow('Strata', appVersion, result?.strata)", "versionRow('Strata', appVersion)"],
]);
edit('src/components/SidebarUpdateCard.tsx', [
    ['const updateWaiting = useStrataUpdateWaiting();', 'const updateWaiting = false;'],
    [', useStrataUpdateWaiting', ''],
]);
edit('server/native-control.mjs', [
    ['function operation(kind,args={}){', "function operation(kind,args={}){if(kind==='update-strata')throw new Error('Use stratax/update and stratax/deploy to update StrataX.');\n  "],
]);

// Keep all of loadsAsIs's checks, except context equality on prepared custom GGUFs.
// Apply the same change to the launch copy and the upstream post-READY save.
copyFileSync(new URL('./context.mjs', import.meta.url), join(root, 'server/stratax-context.mjs'));
edit('src/lib/native.ts', [['contextChosen?:boolean;', 'contextChosen?:boolean;runtimeContext?:boolean;']]);
edit('src/components/NativeModels.tsx', [
    ['loadsAsIs(installed, { context, vision,', 'loadsAsIs(installed.runtimeContext ? { ...installed, context } : installed, { context, vision,'],
    ['...(contextPicked && !installed.contextChosen ?', '...(installed.runtimeContext && installed.context !== context ? { strataxContext: context, contextChosen: true } : {}), ...(contextPicked && !installed.contextChosen ?'],
]);
edit('server/native-control.mjs', [
    ['function buildConfig(args,config,drafter=null){', 'function buildConfig(args,config,drafter=null){\n  config=withContext(config,args.strataxContext);'],
    ['contextChosen:cfg.ui_context_chosen===true', 'runtimeContext:runtimeContext(cfg),contextChosen:cfg.ui_context_chosen===true'],
    ['context:entry.context??0,aliases:', 'context:args.strataxContext??entry.context??0,aliases:'],
    ['...savedNow(record(args.model).path,config)', '...withContext(savedNow(record(args.model).path,config),args.strataxContext)'],
    ["import { USER_KEY,", "import { runtimeContext, withContext } from './stratax-context.mjs';\nimport { USER_KEY,"],
]);

// Preserve the native gateway's key, origin, pause and tool checks.
copyFileSync(new URL('./on-demand.mjs', import.meta.url), join(root, 'server/stratax-on-demand.mjs'));
copyFileSync(new URL('./discovery.mjs', import.meta.url), join(root, 'server/stratax-discovery.mjs'));
edit('server/native-models.mjs', [
    ['const tokens =', "import { thinking } from './stratax-discovery.mjs';\nconst tokens ="],
    ['id: i.apiModelId,', 'id: i.apiModelId,\n      ...thinking(i),'],
]);
edit('server/index.mjs', [
    ["import { nativeModelEntries } from './native-models.mjs';", "import { catalog, onDemand } from './stratax-on-demand.mjs';"],
    ["if (path.startsWith('/v1/')) {\n      if (storageChanging", "if (path.startsWith('/v1/') || path === '/props') {\n      if (storageChanging"],
    ['async function routeInference(req, res, path, method, via) {\n  if(native.state().instances.length){', `const profileLoader = onDemand(native, serving);
async function routeInference(req, res, path, method, via) {
  const snapshot = native.state();
  const state = snapshot.instances.length ? snapshot : await native.refresh();
  const discovery = method === 'GET' && (path === '/v1/models' || path === '/props');
  const models = discovery ? catalog(state, native.autoLoad().lastLoaded?.model) : null;
  if (discovery && path === '/props')
    return models.props ? json(res,200,models.props) : error(res,503,'No ready model profile');
  if (state.instances.length || (state.available && state.installed?.models?.some(m => m.ready))) {`],
    ['data:nativeModelEntries(native.state().instances)', 'data:models.rows'],
    ['return nativeGateway({req,res,path,body:await readBody(req,12*1024*1024),control:native,', `
      const body = await readBody(req,12*1024*1024);
      if (res.destroyed) return;
      try { await profileLoader.prepare(body, path); }
      catch (err) {
        if (!err.status) throw err;
        return error(res,err.status,err.message);
      }
      if (res.destroyed) return;
      return nativeGateway({req,res,path,body,control:native,`],
]);

// Filter only the selectors. Management, presets and job labels need the full catalog.
copyFileSync(new URL('./ModelFilter.tsx', import.meta.url), join(root, 'src/components/ModelFilter.tsx'));
edit('src/components/NativeModels.tsx', [
    ["import { FamilySwitch }", "import { useModelFilter } from './ModelFilter';\nimport { FamilySwitch }"],
    ['const downloaded = native?.installed?.models ?? [], allSizes =', 'const allSizes ='],
    ['    const readyIds = useMemo(() => new Set(downloaded.filter(m => m.ready).map(m => m.model)), [downloaded]);', ''],
    ['const families = nativeCatalogModels(native?.catalog?.families ?? [], native?.installed?.models);',
     `const families = nativeCatalogModels(native?.catalog?.families ?? [], native?.installed?.models);
    const downloaded = native?.installed?.models ?? [];
    const readyIds = useMemo(() => new Set(downloaded.filter(m => m.ready).map(m => m.model)), [downloaded]);
    const filter = useModelFilter(families, readyIds);`],
    ['openedFor.current = wanted.id;', 'openedFor.current = wanted.id; filter.reveal(wanted.id);'],
    ['const selectedFamily = families.find(', 'const selectedFamily = filter.visible.find('],
    ['?? families[0], selectedSize =', '?? filter.visible[0], selectedSize ='],
    ['const isHy4Selected =', `useEffect(() => {
        if (filter.active && family && selectedFamily && selectedSize && selectedSize.id !== size) {
            setFamily(selectedFamily.family);
            setSize(selectedSize.id);
        }
    }, [filter.active, family, size, selectedFamily?.family, selectedSize?.id]);
    const isHy4Selected =`],
    ['{tr("Model")}</span></div><FamilySwitch families={families}', '{tr("Model")}</span>{filter.toggle}</div><FamilySwitch families={filter.visible}'],
    ["setSize(f.sizes.find(s => s.model === v.model && (s.sourceFamily === v.family || f.family === v.family))?.id ?? '');",
     "const version = f.sizes.find(s => s.model === v.model && (s.sourceFamily === v.family || f.family === v.family)); filter.reveal(version?.id); setSize(version?.id ?? '');"],
]);
