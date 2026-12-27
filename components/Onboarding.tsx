'use client';

import { useState } from 'react';
import styles from './Onboarding.module.css';

const STEPS = [
  { icon: '✦', title: 'One shared canvas', body: 'Everyone paints on the same board. Each pixel you place shows up for everyone right away.' },
  { icon: '⊹', title: 'Move and zoom', body: 'Drag to move, use the wheel or the + and − buttons to zoom. You need to be close enough to paint.' },
  { icon: '◆', title: 'Pick a color and place', body: 'Choose a color below, tap the board to preview your pixels, then press Place to send them.' },
  { icon: '◷', title: 'Charges', body: 'Each pixel costs one charge. Charges refill over time, and your limit grows as you level up.' },
];

export function Onboarding({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  return (
    <div className={styles.overlay}>
      <div className={`glass ${styles.card}`}>
        <div className={styles.badge}><span className={styles.glyph}>{s.icon}</span></div>
        <h2 className={styles.title}>{s.title}</h2>
        <p className={styles.body}>{s.body}</p>

        <div className={styles.dots}>
          {STEPS.map((_, i) => (
            <span key={i} className={styles.dot} data-on={i === step} />
          ))}
        </div>

        <div className={styles.actions}>
          <button className="btn-glass" onClick={onClose}>Skip</button>
          <button className="btn-primary" onClick={() => (last ? onClose() : setStep(step + 1))}>
            {last ? 'Start' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
