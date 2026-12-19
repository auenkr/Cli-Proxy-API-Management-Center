import { getAuthFileIcon } from '@/features/authFiles/constants';
import { useThemeStore } from '@/stores';
import styles from './QuotaCost.module.scss';

export function ProviderIcon({ provider }: { provider: string }) {
  const theme = useThemeStore((s) => s.resolvedTheme);
  const src = getAuthFileIcon(provider, theme);
  return src ? <img className={styles.icon} src={src} alt="" /> : null;
}
