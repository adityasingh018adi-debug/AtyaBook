declare global {
  interface Window {
    dragon: {
      call: (method: string, ...args: unknown[]) => Promise<any>;
      on: (channel: 'runs:update' | 'update:status' | 'app:alert', fn: (p: any) => void) => () => void;
      platform: string;
    };
  }
}

export async function call<T = any>(method: string, ...args: unknown[]): Promise<T> {
  try {
    return await window.dragon.call(method, ...args);
  } catch (e: any) {
    // strip Electron's "Error invoking remote method 'api': Error: " prefix
    throw new Error(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}
export const on = (c: 'runs:update' | 'update:status' | 'app:alert', fn: (p: any) => void) => window.dragon.on(c, fn);
