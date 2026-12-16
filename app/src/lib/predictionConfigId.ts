/**
 * Hash of the prediction configuration this build was made under: the sha256 of the committed
 * `config/prediction-config-v0.json`, injected by vite.config.ts (`__PREDICTION_CONFIG_SHA__`). The manifest itself is
 * generated from code (predictionConfig.ts, Node and tests only); the app carries just the hash, and a test and
 * `scripts/check_bundle.mjs` check that it equals the hash the code gives.
 */
declare const __PREDICTION_CONFIG_SHA__: string | undefined;

export const PREDICTION_CONFIG_SHA: string =
  typeof __PREDICTION_CONFIG_SHA__ === 'string'
    ? __PREDICTION_CONFIG_SHA__
    : 'unknown';
