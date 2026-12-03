---
Title: Calling a Custom CUDA Kernel from PyTorch
Date: 2025-07-07
summary: Write a CUDA kernel, build it as a PyTorch extension, and make it differentiable with torch.autograd.Function.
topic: CUDA & PyTorch
Categories:
- Guide
- LLM
- GPU
- CUDA Kernel
Commentable: true
---

A custom CUDA kernel is worth writing when PyTorch has no efficient implementation of an operation, or when a sequence of PyTorch operations makes several passes over memory that a single fused kernel could avoid. This note goes through the full path for a minimal example: writing the kernel, building it as a Python extension, calling it from PyTorch, and supporting autograd.

The example is element-wise multiplication. PyTorch's `a * b` is already a single, well-optimized kernel, so there is nothing to gain here in practice; the example only keeps the kernel short so that the surrounding steps are easy to follow.

## Project layout

```text
project/
├── pyproject.toml
├── setup.py
└── my_kernel/
    ├── __init__.py
    └── kernel/
        └── elementwise_mult.cu
```

The compiled extension will be a submodule, `my_kernel._C`, and `my_kernel/__init__.py` will hold the Python-facing API.

## Step 1: The kernel and its wrapper

`my_kernel/kernel/elementwise_mult.cu` contains three parts: the CUDA kernel, a C++ function that checks its inputs and launches the kernel, and the binding that exposes that function to Python.

```cpp
// my_kernel/kernel/elementwise_mult.cu
#include <torch/extension.h>
#include <ATen/cuda/CUDAContext.h>
#include <c10/cuda/CUDAException.h>
#include <c10/cuda/CUDAGuard.h>

#define CHECK_CUDA(x) TORCH_CHECK(x.is_cuda(), #x " must be a CUDA tensor")
#define CHECK_CONTIGUOUS(x) TORCH_CHECK(x.is_contiguous(), #x " must be contiguous")
#define CHECK_FLOAT(x) TORCH_CHECK(x.scalar_type() == torch::kFloat, #x " must be float32")
#define CHECK_INPUT(x) CHECK_CUDA(x); CHECK_CONTIGUOUS(x); CHECK_FLOAT(x)

__global__ void elementwise_mult_kernel(
    const float* __restrict__ a,
    const float* __restrict__ b,
    float* __restrict__ out,
    int64_t n) {
  const int64_t i = static_cast<int64_t>(blockIdx.x) * blockDim.x + threadIdx.x;
  if (i < n) {
    out[i] = a[i] * b[i];
  }
}

torch::Tensor elementwise_mult(torch::Tensor a, torch::Tensor b) {
  CHECK_INPUT(a);
  CHECK_INPUT(b);
  TORCH_CHECK(a.sizes() == b.sizes(), "a and b must have the same shape");
  TORCH_CHECK(a.device() == b.device(), "a and b must be on the same device");

  // Launch on the inputs' GPU, not whichever device happens to be current.
  const c10::cuda::CUDAGuard device_guard(a.device());

  auto out = torch::empty_like(a);
  const int64_t n = a.numel();
  if (n == 0) {
    return out;  // a launch with zero blocks is an error
  }

  const int threads = 256;
  const auto blocks = static_cast<unsigned int>((n + threads - 1) / threads);
  const auto stream = at::cuda::getCurrentCUDAStream();

  elementwise_mult_kernel<<<blocks, threads, 0, stream>>>(
      a.data_ptr<float>(), b.data_ptr<float>(), out.data_ptr<float>(), n);
  C10_CUDA_KERNEL_LAUNCH_CHECK();
  return out;
}

PYBIND11_MODULE(TORCH_EXTENSION_NAME, m) {
  m.def("elementwise_mult", &elementwise_mult,
        "Element-wise product of two float32 CUDA tensors");
}
```

A few details matter here:

- **Stream.** The kernel is launched on PyTorch's current CUDA stream. Later PyTorch operations on that stream are ordered after it, so no synchronization is needed. Calling `cudaDeviceSynchronize()` after each launch would block the CPU until the GPU finishes and remove the overlap between Python and GPU work.
- **Error checking.** Kernel launches do not return errors directly. `C10_CUDA_KERNEL_LAUNCH_CHECK()` checks for a launch error and raises it as a Python exception.
- **Indexing.** `numel()` is a 64-bit integer, and the index is computed in 64 bits so that tensors with more than $2^{31}$ elements do not overflow.
- **Module name.** `TORCH_EXTENSION_NAME` is set by the build to the last component of the extension's name (`_C` below), so the binding and `setup.py` cannot drift apart.

## Step 2: Building

`pyproject.toml` declares the build requirements:

```toml
[build-system]
requires = ["setuptools>=64", "wheel", "torch"]
build-backend = "setuptools.build_meta"
```

`setup.py` describes the extension using PyTorch's `CUDAExtension`, which supplies the include paths, libraries, and `nvcc` flags:

```python
# setup.py
from setuptools import setup
from torch.utils.cpp_extension import BuildExtension, CUDAExtension

setup(
    name="my_kernel",
    packages=["my_kernel"],
    ext_modules=[
        CUDAExtension(
            name="my_kernel._C",
            sources=["my_kernel/kernel/elementwise_mult.cu"],
            extra_compile_args={"cxx": ["-O3"], "nvcc": ["-O3"]},
        )
    ],
    cmdclass={"build_ext": BuildExtension},
)
```

From the project root, build and install in editable mode:

```bash
pip install --no-build-isolation -e .
```

`--no-build-isolation` matters. Without it, pip builds in a temporary environment and installs a separate copy of `torch` there. The extension is then compiled against that copy, which can differ in version or CUDA build from the `torch` you actually run, and the import fails with undefined symbols. With the flag, the build uses the `torch` already installed in your environment.

In editable mode, changes to Python files under `my_kernel/` take effect immediately. Changes to the `.cu` file do not: re-run the install command to recompile.

By default the extension is compiled for the GPU architectures visible at build time. To build for other GPUs, for example on a login node without a GPU, set the target list explicitly, such as `TORCH_CUDA_ARCH_LIST="8.0;9.0"` for A100 and H100.

To remove build artifacts:

```bash
rm -rf build/ *.egg-info my_kernel/_C*.so
```

## Step 3: Calling the kernel

At this point `my_kernel/__init__.py` can be empty, and the compiled function can be called directly:

```python
import torch  # import torch before the extension, which links against it
from my_kernel import _C

a = torch.randn(1000, device="cuda")
b = torch.randn(1000, device="cuda")

out = _C.elementwise_mult(a, b)
print(torch.allclose(out, a * b))  # True
```

This works for inference, but autograd does not know how to differentiate through `_C.elementwise_mult`, so the output has no gradient history.

## Step 4: Supporting autograd

To use the kernel inside a model that is trained, wrap it in a `torch.autograd.Function` with a `forward` and a `backward`. For $z = a \odot b$ with upstream gradient $g = \partial L / \partial z$, the input gradients are $\partial L / \partial a = g \odot b$ and $\partial L / \partial b = g \odot a$, which are again element-wise products, so the backward pass can use the same kernel.

```python
# my_kernel/__init__.py
import torch

from . import _C


class ElementwiseMult(torch.autograd.Function):
    @staticmethod
    def forward(ctx, a, b):
        a, b = a.contiguous(), b.contiguous()
        ctx.save_for_backward(a, b)
        return _C.elementwise_mult(a, b)

    @staticmethod
    def backward(ctx, grad_out):
        a, b = ctx.saved_tensors
        grad_out = grad_out.contiguous()
        grad_a = _C.elementwise_mult(grad_out, b) if ctx.needs_input_grad[0] else None
        grad_b = _C.elementwise_mult(grad_out, a) if ctx.needs_input_grad[1] else None
        return grad_a, grad_b


def elementwise_mult(a, b):
    return ElementwiseMult.apply(a, b)
```

`forward` saves the inputs that `backward` needs, and `ctx.needs_input_grad` skips gradients that no input requires. Because `backward` calls the custom kernel, which autograd cannot differentiate, second-order gradients are not supported. Writing the backward with PyTorch operations (`grad_out * b`) would allow them.

Check both passes against PyTorch:

```python
import torch
from my_kernel import elementwise_mult

a = torch.randn(10, 100, device="cuda", requires_grad=True)
b = torch.randn(10, 100, device="cuda", requires_grad=True)

out = elementwise_mult(a, b)
out.sum().backward()

print(torch.allclose(out, a * b))  # forward
print(torch.allclose(a.grad, b))   # d(sum(a * b)) / da = b
print(torch.allclose(b.grad, a))   # d(sum(a * b)) / db = a
```

For kernels whose gradients are less obvious, `torch.autograd.gradcheck` compares the backward pass with finite differences. It requires double precision, so the kernel would need a `float64` version for the check.

## Further notes

- **Prototyping.** `torch.utils.cpp_extension.load(name=..., sources=[...])` compiles the extension when it is first imported, without `setup.py`. This is convenient while the kernel is changing often.
- **torch.compile.** `torch.compile` cannot trace into a pybind11 function, so the call above causes a graph break. To make the operation visible to the compiler, register it as a custom operator through `torch.library`; the PyTorch tutorial on custom C++ and CUDA operators describes this.
