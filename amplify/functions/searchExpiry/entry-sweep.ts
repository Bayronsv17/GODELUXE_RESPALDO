import { createSweepHandler, sweepSearchExpiries } from './sweep';

export async function handler(...args: unknown[]) {
  return createSweepHandler(sweepSearchExpiries, async (...original) => {
    // Preserve the deployed completed-trip capture/settlement path byte for byte.
    // @ts-expect-error legacy.mjs is supplied by the packaging step.
    const legacy = await import('./legacy.mjs');
    return legacy.handler(...original);
  })(...args);
}
