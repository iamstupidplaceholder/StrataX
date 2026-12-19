# StrataX on a headless Linux machine

The `stratax` branch adds this folder to Strata. The web application is the upstream desktop app in `app/host`. Its Node server listens on loopback. Caddy serves the browser over HTTPS with a separate administrator password by default. The built-in browser token and origin checks still run. The desktop window and native file dialogs are optional. Type a path on the server when prompted.

This is single-user access to a private machine. The panel can manage files and processes as the service user. Restrict its port to your trusted network. The browser password is independent of model API keys. For external clients use Strata's separate sharing listener and set its API key. A separately launched `strata serve` process owns its own model, queue and metrics. Stop it before loading a model on the same GPU in the app.

## Context and remote clients

Models shows installed families and versions first. Turn off **Installed only** beside Model to browse the full catalog. The browser remembers the switch. With no ready local files the complete catalog stays visible.

In Models, open Conversation context → Custom. Enter a token count or a multiple of 1024 such as `80K` (81920), or move the slider in 1K steps. Apply changes the selection. Load starts the model with the selected context. For a prepared custom GGUF with a dense file, expert pack and one generated `--max-context` argument, a context-only change can use the existing files directly. The profile is saved once the model is ready. Other formats and changes that require setup still use the standard preparation checks.

To connect an agent, open Settings → General → Local network → Serving, or go straight to `#/serving`. Set an API key, then choose Share on local network, enter a free TCP port (default 8792) and start sharing. Configure the client with the key and a base URL such as `http://inference.lan:8792/v1`. Only use this HTTP listener on a trusted network. Sharing binds all IPv4 interfaces. Stop sharing to change ports. An existing installation with sharing already enabled keeps the original default (the private host port plus one) until a port is chosen. The service remembers the port after a successful bind and resumes sharing at startup if left enabled. The panel and the private model listeners have separate ports.

The API lists loaded instances and prepared local profiles in `GET /v1/models`. Each row includes `loaded`, the context length when known and supported modalities. Profiles needing setup or missing shards stay out of the list. `GET /props` describes the default loaded instance or, when idle, the last used ready profile or the first available one. Qwen4 advertises `none`, `low`, `high` and `xhigh`. Both endpoints follow the inference API key policy. They do not request a model load.

A request to `/v1/chat/completions`, `/v1/messages` or `/v1/responses` naming a ready profile starts it through the same load operation as Models. Use the full ID or a unique case-insensitive prefix. Concurrent requests for the same profile wait for that load. An idle single model may be replaced. Active requests, conflicting loads, multiple live instances or ambiguous prefixes block an automatic switch (409). Check the load job in the panel if startup fails (503). Allow time for startup in the client's first request timeout.

## Build and update

Use Node 24.12 or later and npm. After cloning the fork, switch to the `stratax` branch. Run from the repository root.

```sh
./stratax/update
./stratax/bundle > /tmp/stratax.tar.gz
```

For an existing OpenRC installation with the default private host port, run `./stratax/update && ./stratax/deploy user@host` instead. Deploy runs the build locally and uses SSH. It needs permission to run `sudo -n rc-service stratax restart` on the server. Use it when idle. It checks for loaded models and jobs before switching releases and restores the previous link if verification fails. An init script change requires manual review.

The update command fetches `upstream/main`, checks that fork changes are confined to this folder, and runs Strata's `python3 tools/check` in a temporary worktree before merging a new revision. See the [upstream requirements](../.github/CONTRIBUTING.md). It never pushes or restarts services. The bundle copies the host into a temporary directory, applies `overlay.mjs`, runs tests and builds with the upstream lockfile. Both update and bundle stop if a patch no longer matches exactly once. Automatic app update checks are off and the host rejects upstream app replacement. Manual engine updates remain available. Control, engine packages and models have their own versions and stay outside releases.

## Install

Use a regular Linux account with Bash, Node, Caddy 2.8+ and OpenSSL. Install Strata Control using the [Terminal setup](../docs/AI_SETUP.md). Set the absolute path of the folder containing `strata.py` and `python/bin/python3`. Node and Caddy may be installed under `~/.local/opt/stratax/bin`.

Extract the archive into a new release folder. Replace the example hostname and paths. Keep user data outside the checkout.

```sh
umask 077
root="$HOME/.local/opt/stratax"
release="$root/releases/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$release"
tar -xzf /tmp/stratax.tar.gz -C "$release"
"$release/stratax/configure" inference.lan
ln -sfn "$release" "$root/current"
export STRATA_CONTROL_DIR="$HOME/.local/opt/strata/control"
export STRATA_MODELS_DIR="/srv/nvme/strata"
"$root/current/stratax/serve"
```

Open `https://inference.lan:8791/#/models`. Verify the self-signed certificate fingerprint printed during configuration before trusting it. Log in as `strata` with the password in `~/.config/stratax/password`. Keep that file private. The certificate and its private key are `cert.pem` and `key.pem` in the same folder. Replace them together before the certificate expires in a year. Configuration preserves existing credentials on rerun.

The app keeps state in `~/.local/state/stratax`, including `install/strata-*.json` run profiles and `components/` engine packages. Install models through the app or import copies of compatible local profiles. Check paths to weights and companion files first. The shell's bundled agent and desktop updates require separate components.

To serve HTTPS on the standard port, put `443` in `~/.config/stratax/port` and restart the service. On Linux systems that reserve low ports, grant the private Caddy binary permission to bind them with `sudo setcap cap_net_bind_service=ep "$HOME/.local/opt/stratax/bin/caddy"`. Repeat this after replacing that binary. Open `https://inference.lan/`. Both the launcher and the deployment check read the port file. The model API port stays independent.

## Optional LAN access

To allow passwordless administration, write a single space-separated list of trusted network CIDRs to `~/.config/stratax/passwordless-lan` and restart. Include only private subnets whose devices may manage files and processes as the service user. Loopback is included automatically. Caddy limits both the HTTPS panel and the optional port 80 listener to these source addresses. Keep the existing password file. Removing the network file and restarting restores the login prompt. The panel still requires its configured hostname, HTTPS and the browser token for changes.

For the standard HTTP inference endpoint, create an empty `~/.config/stratax/http-api` file, grant Caddy permission to bind low ports as above, and restart. In Serving, stop any previous share, choose port 80 and start sharing. Use `http://inference.lan/v1`. Only the inference listener receives these requests through a private Unix socket. Stopping sharing disconnects the socket. Caddy keeps port 80 reserved until the marker is removed and the service is restarted. Other selectable ports are direct Strata listeners outside Caddy’s subnet filter.

## OpenRC

Install `stratax/openrc` as `/etc/init.d/stratax` with mode 0755, owned by root. Put these values for your account in the root-owned `/etc/conf.d/stratax`.

```sh
stratax_user=inference
stratax_home=/home/inference
STRATA_CONTROL_DIR=/home/inference/.local/opt/strata/control
STRATA_MODELS_DIR=/srv/nvme/strata
```

Run `sudo rc-service stratax start`. For boot startup, also run `sudo rc-update add stratax default`. Caddy allows open browser connections five seconds to drain during shutdown. The supervisor waits five seconds before restarting a failed service and limits retries to four per two minutes. An optional `stratax_memory_max` in bytes limits the **entire** service on cgroup v2 for a UI-only test. Remove it before starting inference. OpenRC permits the service user to traverse its own cgroup directory to read the memory counters even under a restrictive umask. The service supervises the pair so losing either process restarts both.

Run `node ~/.local/opt/stratax/current/stratax/check.mjs` as the service user. It checks the certificate, login, browser token, origin, Control and monitor without loading a model. After updating, switch the `current` symlink to the new release, refresh the init script if changed, restart when idle and repeat the check. For rollback point `current` at the previous release and restart. Back up profiles before upgrading Control or changing models.
