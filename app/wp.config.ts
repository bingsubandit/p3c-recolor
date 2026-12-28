import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({ plugins: [react()], test: { include: ['sims/wp_*.sim.ts'], testTimeout: 3_600_000 } });
