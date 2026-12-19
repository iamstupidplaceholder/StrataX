import { useState } from 'react';
import { localeTag, tr } from '../lib/i18n';
import type { CatalogModel } from '../lib/native-catalog';

const key = 'stratax.installedOnly';

export function useModelFilter(families: CatalogModel[], installed: ReadonlySet<string>) {
    const [enabled, setEnabled] = useState(() => {
        try { return localStorage.getItem(key) !== 'false'; }
        catch { return true; }
    });
    const local = families.map(f => ({ ...f, sizes: f.sizes.filter(v => installed.has(v.id)) }))
        .filter(f => f.sizes.length);
    // Keep an empty library usable for downloading or importing the first model.
    const active = enabled && local.length > 0;
    const label = localeTag() === 'ru' ? 'Только установленные' : tr('Installed only');
    const toggle = local.length > 0 && (
        <label className="native-choice__tools small">
            {label}
            <button type="button" className="st-toggle" role="switch" aria-label={label}
                aria-checked={active} onClick={() => {
                    setEnabled(!active);
                    try { localStorage.setItem(key, String(!active)); }
                    catch { /* The filter still works when browser storage is disabled. */ }
                }} />
        </label>
    );
    // A direct version link or preset may deliberately select an uninstalled build.
    const reveal = (id?: string) => {
        if (active && id && !installed.has(id)) setEnabled(false);
    };
    return { visible: active ? local : families, toggle, reveal, active };
}
