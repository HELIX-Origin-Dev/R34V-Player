import styles from './BossScreen.module.scss';

/** Deliberately neutral full-screen overlay shown while boss-hidden. */
export default function BossScreen({ onDismiss }: { onDismiss: () => void }) {
  return <div className={styles.screen} role="presentation" onClick={onDismiss} />;
}
