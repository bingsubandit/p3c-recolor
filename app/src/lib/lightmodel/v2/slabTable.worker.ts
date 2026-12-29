import { lightRow } from './lightRow';
import type { SlabOptics } from './slabTable';

const scope = self as unknown as {
  onmessage: (
    e: MessageEvent<{ id: number; optics: SlabOptics; wall: number }>,
  ) => void;
  postMessage: (m: unknown, transfer: Transferable[]) => void;
};

scope.onmessage = ({ data }) => {
  const row = lightRow(data.optics, data.wall);
  scope.postMessage({ id: data.id, row }, [
    row.table.r.buffer,
    row.table.t.buffer,
    row.contact!.r0.buffer,
    row.contact!.a.buffer,
    row.contact!.b.buffer,
  ]);
};
