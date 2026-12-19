import { useId, useState } from 'react';
import { tr } from '../lib/i18n';
import { Btn, Dialog, Select } from './ui';

const K = 1024;
const CUSTOM = 'custom';
type Props = {
    value: string;
    options: { value: string; label: string }[];
    ariaLabel: string;
    onChange: (value: string) => void;
    sizes: number[];
};

export function ContextSelect({ value, options, sizes, onChange, ariaLabel }: Props) {
    // Don't publish intermediate values to the planner or change the selection on Cancel.
    const [draft, setDraft] = useState<string | null>(null);
    const hint = useId();
    const maximum = Math.max(...sizes);
    const match = draft?.trim().match(/^(\d+)\s*([kк])?$/i);
    const tokens = match ? Number(match[1]) * (match[2] ? K : 1) : NaN;
    const valid = Number.isSafeInteger(tokens) && tokens >= K && tokens <= maximum;
    const close = () => setDraft(null);
    const apply = () => {
        if (!valid) return;
        onChange(String(tokens));
        close();
    };
    return <>
        <Select ariaLabel={ariaLabel} value={value}
            options={maximum >= K ? [...options, { value: CUSTOM, label: tr('Custom') + '…' }] : options}
            onChange={choice => choice === CUSTOM ? setDraft(value) : onChange(choice)} />
        <Dialog compact open={draft !== null} title={ariaLabel} onClose={close}
            actions={<>
                <Btn variant="ghost" onClick={close}>{tr('Cancel')}</Btn>
                <Btn variant="primary" disabled={!valid} onClick={apply}>{tr('Apply')}</Btn>
            </>}>
            <div className="stack">
                <label className="input-field">
                    <span>{tr('Custom')} · {tr('tokens')}</span>
                    <input className="st-input" type="text" autoComplete="off" autoFocus
                        onFocus={e => e.currentTarget.select()} value={draft ?? ''}
                        onChange={e => setDraft(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) apply(); }}
                        aria-invalid={!valid} aria-describedby={hint} />
                </label>
                <div id={hint} className={valid ? 'small muted' : 'inline-error small'}>
                    {valid ? (tokens % K === 0 ? tokens / K + 'K' : '≈ ' + (tokens / K).toFixed(2) + 'K')
                           + ' · ' + tokens.toLocaleString() + ' ' + tr('tokens')
                           : K.toLocaleString() + ' – ' + maximum.toLocaleString()}
                </div>
                <div>
                    <input type="range" className="st-slider" aria-label={tr('Custom context in K tokens')}
                        min={1} max={Math.floor(maximum / K)} step={1}
                        value={Math.round((valid ? tokens : Number(value)) / K)}
                        onChange={e => setDraft(String(e.target.valueAsNumber * K))} />
                    <div className="context-scale" aria-hidden="true">
                        <span>1K</span><span>{Math.floor(maximum / K)}K</span>
                    </div>
                </div>
                <p className="xs muted">{tr('More conversation history uses more memory.')}</p>
            </div>
        </Dialog>
    </>;
}
