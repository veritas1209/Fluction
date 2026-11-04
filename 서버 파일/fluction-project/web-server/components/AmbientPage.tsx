import type { ReactNode } from 'react';
import GenerationVeilBackground from './GenerationVeilBackground';
import styles from './AmbientPage.module.css';

/** Shared atmosphere for pages without a galaxy or sphere of their own. */
export default function AmbientPage({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page} data-ambient-page>
      <GenerationVeilBackground />
      {children}
    </div>
  );
}
