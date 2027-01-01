// A worker thread of fitdetPool.ts: solves row jobs with the app's solver. Node strips the types; the hook adds the
// `.ts` that the app's imports leave out.
import { register } from 'node:module';
import { parentPort } from 'node:worker_threads';

const hooks = `export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (error) {
    if (!specifier.startsWith('.')) throw error;
    return next(specifier + '.ts', context);
  }
}`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);
const { solveRow } = await import('../../src/lib/lightmodel/detfit/rows.ts');

parentPort.on('message', ({ id, job }) => {
  try {
    parentPort.postMessage({ id, result: solveRow(job) });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error?.stack ?? error) });
  }
});
