/**
 * WebGPU in Node through the `webgpu` package (Dawn: Metal on macOS, Vulkan or D3D12 elsewhere). Tests and benchmarks
 * only; the browser uses `navigator.gpu`. Resolves to null when the package or an adapter is missing.
 */
export async function nodeGpu(): Promise<GPU | null> {
  try {
    const dawn = await import('webgpu');
    Object.assign(globalThis, dawn.globals);
    const gpu = dawn.create([]) as unknown as GPU;
    return (await gpu.requestAdapter()) ? gpu : null;
  } catch {
    return null;
  }
}
