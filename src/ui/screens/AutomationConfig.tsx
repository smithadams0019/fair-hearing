import { useEffect, useRef, useState } from 'react';
import Select from '@atlaskit/select';
import Textfield from '@atlaskit/textfield';
import styles from './AutomationConfig.module.css';

interface Inputs {
  issueKey: string;
  step: string;
}

const steps = [
  { value: 'outcome', label: 'Moving to an outcome' },
  { value: 'dismissal', label: 'A dismissal' },
  { value: 'appeal_decided', label: 'Deciding an appeal' },
  { value: 'grievance_outcome', label: 'A grievance outcome' },
  { value: 'close', label: 'Closing the case' },
];

/** The form Jira Automation shows when someone adds "Check a case step" to a rule. */
export function AutomationConfig() {
  const [inputs, setInputs] = useState<Inputs>({ issueKey: '{{issue.key}}', step: 'outcome' });
  const latest = useRef(inputs);
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    void import('@forge/bridge').then(async ({ view, events }) => {
      const ctx = (await view.getContext()) as { extension?: { data?: { inputs?: Partial<Inputs> } } };
      const saved = ctx.extension?.data?.inputs;
      if (saved) {
        latest.current = { ...latest.current, ...saved } as Inputs;
        setInputs(latest.current);
      }
      await view.submit(latest.current);
      const sub = await events.on('AUTOMATION_ACTION_SUBMIT', () => view.submit(latest.current));
      unsubscribe = () => void sub.unsubscribe();
    });
    return () => unsubscribe?.();
  }, []);

  const change = async (patch: Partial<Inputs>) => {
    latest.current = { ...latest.current, ...patch };
    setInputs(latest.current);
    const { view } = await import('@forge/bridge');
    await view.submit(latest.current);
  };

  return (
    <form className={styles.form} onSubmit={(e) => e.preventDefault()}>
      <div className={styles.field}>
        <label htmlFor="fh-auto-step">Check before</label>
        <Select inputId="fh-auto-step" options={steps} value={steps.find((s) => s.value === inputs.step)} onChange={(o) => o && void change({ step: o.value })} />
      </div>
      <div className={styles.field}>
        <label htmlFor="fh-auto-key">Work item</label>
        <Textfield id="fh-auto-key" value={inputs.issueKey} onChange={(e) => void change({ issueKey: e.currentTarget.value })} />
        <p className={styles.hint}>The work item that started the rule. Change it only to check a different one.</p>
      </div>
      <p className={styles.hint}>Fair Hearing answers with the same words as Jira's own check: either that the step can go ahead, or which step is missing and why.</p>
    </form>
  );
}
