// A prepared custom GGUF already has its dense weights and expert pack. Changing
// the runtime token budget does not change either file. Leave other formats to setup.
export function runtimeContext(config) {
    const words = config?.args;
    if (config?.custom !== true || !Array.isArray(words) ||
        !words.includes('--native-dense-gguf') || !words.includes('--pack') ||
        config.user_args?.includes('--max-context')) return false;
    const at = words.indexOf('--max-context');
    return at >= 0 && at === words.lastIndexOf('--max-context') && /^\d+$/.test(words[at + 1]);
}

export function withContext(config, tokens) {
    if (tokens === undefined) return config;
    if (!runtimeContext(config)) throw Error('The model profile changed. Refresh Models before loading.');
    // Same envelope as the Strata install API. The picker also observes the model's limit.
    if (!Number.isInteger(tokens) || tokens < 1024 || tokens > 2097152)
        throw Error('Invalid context length in tokens.');
    const args = [...config.args];
    args[args.indexOf('--max-context') + 1] = String(tokens);
    return { ...config, args, ui_context_chosen: true };
}
