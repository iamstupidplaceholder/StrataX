# StrataX on a headless Linux machine

The `stratax` branch adds this folder to Strata. The web application is the upstream desktop app in `app/host`. Its Node server listens on loopback. Caddy serves the browser over HTTPS with a separate administrator password. The built-in browser token and origin checks still run. The desktop window and native file dialogs are optional. Type a path on the server when prompted.

This is single-user access to a private machine. The panel can manage files and processes as the service user. Restrict its port to your trusted network. The browser password is independent of model API keys. For external clients use Strata's separate sharing listener and set its API key. A separately launched `strata serve` process owns its own model, queue and metrics. Stop it before loading a model on the same GPU in the app.

## Build and update

Use Node 24.12 or later and npm. After cloning the fork, switch to the `stratax` branch. Run from the repository root.

```sh
./stratax/update
./stratax/bundle > /tmp/stratax.tar.gz
```

For an existing OpenRC installation on the default ports, run `./stratax/update && ./stratax/deploy user@host` instead. Deploy runs the build locally and uses SSH. It needs permission to run `sudo -n rc-service stratax restart` on the server. Use it when idle. It checks for loaded models and jobs before switching releases and restores the previous link if verification fails. An init script change requires manual review.

The update command fetches `upstream/main`, checks that fork changes are confined to this folder, and runs Strata's `python3 tools/check` in a temporary worktree before merging a new revision. See the [upstream requirements](../.github/CONTRIBUTING.md). It never pushes or restarts services. The bundle builds the original UI with its lockfile. Control, engine packages and models have their own versions and stay outside releases.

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

## OpenRC

Install `stratax/openrc` as `/etc/init.d/stratax` with mode 0755, owned by root. Put these values for your account in the root-owned `/etc/conf.d/stratax`.

```sh
stratax_user=inference
stratax_home=/home/inference
STRATA_CONTROL_DIR=/home/inference/.local/opt/strata/control
STRATA_MODELS_DIR=/srv/nvme/strata
```

Run `sudo rc-service stratax start`. This does not enable boot startup. An optional `stratax_memory_max` in bytes limits the **entire** service on cgroup v2 for a UI-only test. Remove it before starting inference. The service supervises the pair so losing either process restarts both.

Run `node ~/.local/opt/stratax/current/stratax/check.mjs` as the service user. It checks the certificate, login, browser token, origin, Control and monitor without loading a model. After updating, switch the `current` symlink to the new release, refresh the init script if changed, restart when idle and repeat the check. For rollback point `current` at the previous release and restart. Back up profiles before upgrading Control or changing models.
