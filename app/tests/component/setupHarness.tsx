import { useState, useSyncExternalStore } from 'react';
import { useMySetup } from '../../src/components/MySetup';
import { SetupPanel } from '../../src/components/SetupPanel';
import * as Cal from '../../src/lib/calibration/store';
import { filamentCalStates } from '../../src/lib/filamentStatus';
import * as Sets from '../../src/lib/sets';
import { setupStatus } from '../../src/lib/setupStatus';
import { trustState } from '../../src/lib/trust';
import {
  filamentKey,
  identityOfLegacy,
} from '../../src/lib/userState/identity';

/** The Setup panel over the real stores, with the setup file wired as the app does it. */
export function Panel({
  onCalibrate = () => undefined,
}: {
  onCalibrate?: () => void;
}) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const estimate = useSyncExternalStore(
    Sets.subscribeEstimate,
    Sets.getEstimateState,
  );
  const [said, say] = useState('');
  const file = useMySetup(say);
  const set = Sets.activeSet();
  const cal = filamentCalStates(Sets.shownStatus());
  const status = setupStatus({
    setName: set.name,
    cal,
    keys: set.filaments.map((f) => filamentKey(identityOfLegacy(f))),
    notSaved: false,
    updating: null,
    notInUse: false,
    rough: estimate === 'simplified',
    apart: !Sets.measuredTogether(),
  });
  return (
    <>
      <SetupPanel
        cal={cal}
        status={status}
        trust={trustState(Sets.shownStatus())}
        onClose={() => undefined}
        onCalibrate={onCalibrate}
        onAction={(kind) => {
          if (kind === 'retry') Sets.retryEstimate();
        }}
        onSave={() => void file.save()}
        onLoad={file.choose}
        onClear={() => undefined}
        onRestore={() => undefined}
        onMessage={say}
      />
      {file.input}
      {file.prompt}
      <p data-testid="said">{said}</p>
    </>
  );
}
