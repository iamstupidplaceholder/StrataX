# Optional Pascal kernels for Strata engine 0.1.84

This optional Linux CUDA build targets one sm_61 GPU and Qwen4 q4_lite.
It adapts the dense, hyper-connection, QSA, wait and GDN kernels from
[7mz4-dev's Pascal port and Myrinia's Turbo work](https://github.com/7mz4-dev/sm_61-Strata-Special-Kernels/tree/9a058c8169302f7e9220653a047bab41fb2c3598/sm61/patches).
The donor was based on Niko1221/Strata at 781d7d55a. This patch is against the
StrataX engine at 434b01d4d. It retains the current IQ expert, router, KV and
speculative decoding implementations. It does not import the old server or UI.

Run from the repo root on Linux with CUDA 12.9, a supported host compiler
(tested with GCC 14), CMake, Ninja, Git and patchelf.

```sh
stratax/pascal/build --check
mkdir -p "$HOME/.local/opt/stratax/pascal-0.1.84"
stratax/pascal/build "$HOME/.local/opt/stratax/pascal-0.1.84/strata"
```

The script patches a temporary copy. After updating upstream run the check again,
rebuild and revalidate on hardware. The regular component and builds are unchanged.
The executable needs the normal CUDA 12 runtime and cuBLAS libraries.

## Opt in per model

Unload the model and back up its run profile outside the install directory.
Set `exe` to the absolute path of the new binary and merge [turbo.json](turbo.json)
into the existing `env` object. Keep the model paths, library paths, memory
policy and sampling settings. Leave the packaged engine in place. Reload the
profile and check the engine log for `STRATA_DENSE_MMQ=1`, `STRATA_QSA_INT8_DP4A=1`
and `STRATA_MMQ_SWPIPE=1`. To roll back, unload the model, restore the saved
profile and reload. Recheck the executable and flags after regenerating a profile.

## Long requests on a 6 GiB Pascal GPU

- `STRATA_SELECT_LONG=0` keeps a single set of CUDA window graphs. With the
  original Turbo preset, a request crossing 65,536 tokens ran out of VRAM
  while creating another graph on a P106-100 with zero VRAM reserve.
  Forcing long selection at position zero also captured the first one-token
  graph twice during warm-up on this engine.
- `STRATA_GDN_SPLIT=0` keeps the 12-token lookup window available. The split
  kernel limits the tested build to eight rows.

Tested on Unbound v2 IQ3_XXS with head 9 disabled, prefill 2048, growing int8 KV,
mmap, CPU Vision and MTP off. The preset completed a 65,284-token prompt and a
72,503-token follow-up with 49,152 reused tokens. Larger contexts and concurrent
requests can still exhaust VRAM. Size the reserve for your workload.
DP4A quantizes intermediate activations. Check output quality on your own tasks.
