import { getTypeColor } from '@/features/authFiles/constants';
import { useThemeStore } from '@/stores';

export function useProviderColor() {
  const theme = useThemeStore((s) => s.resolvedTheme);
  return (provider: string) => getTypeColor(provider, theme).text;
}
