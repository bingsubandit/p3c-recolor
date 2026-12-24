import { Icon } from '../components/Icon';

/** Numbered steps with a connecting rule (the export dialog's `xd-steps` styling); finished steps show a check. */
export function Stepper({
  steps,
  step,
  label,
  onStep,
}: {
  steps: readonly string[];
  step: number;
  label: string;
  /** go to a finished step (clicking its name); absent: the steps are not clickable */
  onStep?: (i: number) => void;
}) {
  return (
    <ol className="xd-steps" aria-label={label}>
      {steps.map((name, i) => (
        <li
          key={name}
          className={i < step ? 'done' : i === step ? 'now' : ''}
          aria-current={i === step ? 'step' : undefined}
        >
          <span className="xd-no">
            {i < step ? <Icon name="check" size={14} /> : i + 1}
          </span>
          {onStep && i < step ? (
            <button
              type="button"
              className="xd-step-link"
              onClick={() => onStep(i)}
            >
              {name}
            </button>
          ) : (
            name
          )}
        </li>
      ))}
    </ol>
  );
}
