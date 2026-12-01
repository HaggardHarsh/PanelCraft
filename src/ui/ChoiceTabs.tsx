import type { KeyboardEvent } from 'react';

export function ChoiceTabs<T extends string>({
  label,
  panelId,
  choices,
  selected,
  onSelect,
}: {
  label: string;
  panelId: string;
  choices: ReadonlyArray<{ value: T; label: string }>;
  selected: T;
  onSelect: (value: T) => void;
}) {
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = choices.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = index === 0 ? last : index - 1;
        break;
      case 'ArrowRight':
        next = index === last ? 0 : index + 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
    if (choices[next].value !== selected) onSelect(choices[next].value);
  }

  return (
    <div className="art-tabs" role="tablist" aria-label={label}>
      {choices.map((choice, index) => (
        <button
          key={choice.value}
          role="tab"
          aria-selected={selected === choice.value}
          aria-controls={panelId}
          tabIndex={selected === choice.value ? 0 : -1}
          className={`btn sm ${selected === choice.value ? 'primary' : ''}`}
          onKeyDown={(event) => move(event, index)}
          onClick={() => onSelect(choice.value)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}
