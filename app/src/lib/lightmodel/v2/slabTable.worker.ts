import { computeSlabTable, type SlabOptics } from './slabTable';

const scope = self as unknown as {
  onmessage: (e: MessageEvent<{ id: number; optics: SlabOptics }>) => void;
  postMessage: (m: unknown, transfer: Transferable[]) => void;
};

scope.onmessage = ({ data }) => {
  const table = computeSlabTable(data.optics);
  scope.postMessage({ id: data.id, table }, [table.r.buffer, table.t.buffer]);
};
