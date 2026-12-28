import createWhisper from 'whisper-factory';

interface Segment {
  t0: number | bigint;
  t1: number | bigint;
  text: string;
}

self.onmessage = async ({ data: { engine, model, audio, language } }: MessageEvent<{
  engine: ArrayBuffer; model: ArrayBuffer; audio: Float32Array; language: string;
}>) => {
  try {
    // Instantiate the verified bytes directly so Emscripten's loader never tries to fetch an engine.
    const module = await WebAssembly.compile(engine);
    const runtime = await createWhisper({
      instantiateWasm(imports: WebAssembly.Imports, ready: (instance: WebAssembly.Instance) => void) {
        ready(new WebAssembly.Instance(module, imports));
      },
    });
    runtime.FS.writeFile('/model.bin', new Uint8Array(model), { canOwn: true });
    // These bindings are from the pinned whisper.node WASM build.
    const context = await runtime.__wasm_init_whisper('/model.bin', false, false, '', -1);
    if (!context.ok) throw new Error(context.error);
    const result = await runtime.__wasm_transcribe(context.id, audio, {
      language,
      maxThreads: 1,
      onProgress: (progress: number) => self.postMessage({ progress }),
    });
    if (!result.ok) throw new Error(result.error);
    self.postMessage({
      cues: (result.segments as Segment[]).map(({ t0, t1, text }) => ({ start: Number(t0), end: Number(t1), text })),
    });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
