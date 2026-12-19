import { isQwen4Instance, QWEN4_EFFORTS } from './qwen4.mjs';

// Use the same effort table as the web app. Only advertise levels known for this family.
export function thinking(instance) {
    if (!isQwen4Instance(instance)) return {};
    const levels = QWEN4_EFFORTS.map(e => e.id);
    return {
        reasoning_effort_levels: levels.map(level => level === 'off' ? 'none' : level),
        chat_template_caps: {
            reasoning_effort_levels: levels.filter(level => level !== 'off'),
            can_disable_thinking: levels.includes('off'),
        },
    };
}

export function modelProps(rows, defaultId) {
    const row = rows.find(r => !r.alias_of && r.meta.instanceId === defaultId)
        ?? rows.find(r => !r.alias_of);
    if (!row) return null;
    return {
        model_alias: row.id,
        default_generation_settings: { n_ctx: row.context_length },
        modalities: { vision: row.architecture.input_modalities.includes('image') },
        chat_template_caps: row.chat_template_caps,
    };
}
