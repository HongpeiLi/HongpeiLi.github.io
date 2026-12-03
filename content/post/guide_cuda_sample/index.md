---
Title: Measuring GPU Bandwidth and Topology with the CUDA Samples
Date: 2025-06-17
summary: Build NVIDIA's CUDA samples and use them, together with nvidia-smi, to check transfer bandwidth and the interconnect between GPUs.
topic: GPU computing
Categories:
- Guide
- LLM
- GPU
Commentable: true
---

Before running multi-GPU jobs on a new machine, it helps to know how fast data moves between the host and each GPU, and between the GPUs themselves. NVIDIA's [CUDA samples](https://github.com/NVIDIA/cuda-samples) include two small programs for this, and `nvidia-smi` shows how the GPUs are connected. This note covers building the samples and reading the results.

## Prerequisites

- An NVIDIA driver and the CUDA Toolkit, with `nvcc` on your `PATH` (typically `export PATH=/usr/local/cuda/bin:$PATH`).
- Git, CMake, and a C++ compiler. On Ubuntu: `sudo apt install git cmake build-essential`.

## Building the samples

Clone the repository and check out the tag that matches your CUDA Toolkit version (see `nvcc --version`). The default branch may require a newer toolkit than the one installed.

```bash
git clone https://github.com/NVIDIA/cuda-samples.git
cd cuda-samples
git checkout v12.8   # replace with your toolkit version
```

Recent versions of the repository build with CMake. Build out of source:

```bash
mkdir build && cd build
cmake ..
make -j$(nproc)
```

If CMake cannot find CUDA, check that `nvcc` is on your `PATH`. Building every sample takes a while. Older tags use a Makefile in each sample's directory instead of CMake; in that case run `make` in the two directories used below.

## Host–device bandwidth: `bandwidthTest`

```bash
cd ~/cuda-samples/build/Samples/1_Utilities/bandwidthTest
./bandwidthTest
```

Adjust the path if you cloned the repository elsewhere. The program reports three numbers for the selected GPU:

- **Host to device** and **device to host**: copies between pinned host memory and GPU memory. These are limited by the PCIe link. A result well below the link's rated bandwidth can mean that the GPU sits in a slot with fewer lanes or a lower PCIe generation than expected; `nvidia-smi -q` shows the current link width and generation.
- **Device to device**: copies within GPU memory, limited by the GPU's memory bandwidth.

## Bandwidth and latency between GPUs: `p2pBandwidthLatencyTest`

```bash
cd ~/cuda-samples/build/Samples/5_Domain_Specific/p2pBandwidthLatencyTest
./p2pBandwidthLatencyTest
```

The program first reports which GPU pairs support peer-to-peer (P2P) access. It then prints matrices of unidirectional and bidirectional bandwidth, and of latency, for every pair, once with P2P disabled (copies staged through host memory) and once with P2P enabled. Pairs connected by NVLink show much higher bandwidth with P2P enabled. If P2P is unsupported for a pair, the enabled and disabled matrices are similar.

NVIDIA's [nvbandwidth](https://github.com/NVIDIA/nvbandwidth) tool covers the same measurements in more detail and is worth using for a more thorough check.

## Interconnect topology: `nvidia-smi topo -m`

```bash
nvidia-smi topo -m
```

This prints a matrix showing how each pair of GPUs (and NICs) is connected, along with each GPU's CPU and NUMA affinity. The entries, roughly from fastest to slowest:

| Entry  | Path between the two devices                                              |
| ------ | ------------------------------------------------------------------------- |
| `NV#`  | A bonded set of `#` NVLinks                                               |
| `PIX`  | At most one PCIe bridge                                                   |
| `PXB`  | Multiple PCIe bridges, without passing through the host bridge            |
| `PHB`  | A PCIe host bridge (typically the CPU)                                    |
| `NODE` | PCIe and the interconnect between host bridges within one NUMA node       |
| `SYS`  | PCIe and the interconnect between NUMA nodes (e.g. QPI/UPI between sockets) |

The matrix explains the numbers from `p2pBandwidthLatencyTest`: `NV#` pairs should be fastest, and `SYS` pairs slowest, since their traffic crosses CPU sockets. When a job uses only some of the GPUs, choosing GPUs that are connected by NVLink, or at least within the same NUMA node, avoids the slowest paths. The CPU affinity column shows which cores to pin data-loading processes to for each GPU.
