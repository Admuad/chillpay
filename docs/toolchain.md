# Toolchain (installed 14 Dec 2026, user-local under ~/workspace)

Persists across VM replacement; nothing relies on system dirs.

| Tool | Version | Location |
|---|---|---|
| rustc / cargo | 1.100.1 (rustc 20ddd0171 2026-11-25) | `~/workspace/toolchains/cargo/bin` |
| Rust target | wasm32v1-none + x86_64-unknown-linux-gnu | `~/workspace/toolchains/rustup` |
| Stellar CLI | 30.0.1 (f2a7b741) | `~/workspace/toolchains/stellar/stellar` |
| soroban-sdk | 30.0.0 | `contracts/chillpay/Cargo.toml` |
| @stellar/stellar-sdk | 14.6.1 | `package.json` |
| Node | v24.22.1 (system) | — |

## Install commands used

```bash
export RUSTUP_HOME=$HOME/workspace/toolchains/rustup
export CARGO_HOME=$HOME/workspace/toolchains/cargo
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | \
  sh -s -- -y --no-modify-path --profile minimal --default-toolchain stable
export PATH=$CARGO_HOME/bin:$PATH
rustup target add wasm32v1-none

mkdir -p ~/workspace/toolchains/stellar
cd ~/workspace/toolchains/stellar
curl -sL -o stellar.tar.gz \
  https://github.com/stellar/stellar-cli/releases/download/v30.0.1/stellar-cli-30.0.1-x86_64-unknown-linux-gnu.tar.gz
tar --no-same-owner -xzf stellar.tar.gz   # --no-same-owner: VM forbids chown
./stellar --version
```

## Known VM quirk: CLI cannot reach RPC, JS SDK can

`stellar contract deploy --network testnet` fails with `client error (Connect)`:
this VM egresses through a TLS-intercepting proxy whose CA is in
`/run/hatch/egress-tls/ca-bundle.pem` (exported as `SSL_CERT_FILE` etc.).
The CLI's rustls stack uses bundled webpki roots and ignores that env, so the
handshake dies. Node honours `NODE_USE_ENV_PROXY=1` + `NODE_EXTRA_CA_CERTS`,
so `scripts/testnet-trip.mjs` deploys and invokes through
`@stellar/stellar-sdk` instead. Friendbot funding also went direct:
`curl "https://friendbot.stellar.org/?addr=<G...>"` (CLI `--fund` failed the
same way). Build and key generation with the CLI work fine locally.

Testnet identities `chillpay-trader` / `chillpay-driver` live in
`~/workspace/toolchains/stellar-config/` (outside this repo, never committed).
Fresh friendbot-funded testnet keys only; no mainnet, no real money.

## Build / test / run

```bash
export RUSTUP_HOME=$HOME/workspace/toolchains/rustup CARGO_HOME=$HOME/workspace/toolchains/cargo
export PATH=$CARGO_HOME/bin:$HOME/workspace/toolchains/stellar:$PATH
cd contracts/chillpay && cargo test && stellar contract build
cd ../.. && npm install && npm test && npm run testnet-trip
```
