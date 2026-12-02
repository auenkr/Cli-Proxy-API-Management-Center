import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useTranslation } from 'react-i18next';
import type {
  TimelineAccount,
  TimelineStrategy,
  WeeklyWindow,
} from '@/services/api/routingTimeline';
import { WEEK, validWeekly, weekday } from './weeklyWindow';
import styles from './QuickCreate.module.scss';

export interface QuickBlock {
  weekly: WeeklyWindow;
  accounts: string[];
  strategy: TimelineStrategy;
  max5h: number;
  maxWeekly: number;
}

interface QuickCreateProps {
  initial: QuickBlock;
  accounts: readonly TimelineAccount[];
  conflictKey?: number;
  crossZonePriority: boolean;
  colorOf: (id: string) => string | undefined;
  anchor: { x: number; y: number };
  onChange: (weekly: WeeklyWindow) => void;
  onCancel: () => void;
  restoreFocus: () => void;
  editing?: boolean;
  onDelete?: () => void;
  onSave: (block: QuickBlock, openEditor: boolean, beforeKey?: number) => void;
}

const WIDTH = 340;

// Remaining-% inputs map to usage caps: "stop at 15% left" means max usage 85%.
const leftOf = (max: number) => (max > 0 ? String(100 - max) : '');
const maxOf = (left: string) => {
  const value = Number(left);
  return left.trim() === '' || !Number.isFinite(value) ? 0 : 100 - Math.min(99, Math.max(0, value));
};

export function QuickCreate({
  initial,
  accounts,
  conflictKey,
  crossZonePriority,
  colorOf,
  anchor,
  onChange,
  onCancel,
  restoreFocus,
  editing,
  onDelete,
  onSave,
}: QuickCreateProps) {
  const { t, i18n } = useTranslation();
  const mobile = useMediaQuery('(max-width: 600px)');
  const ref = useRef<HTMLDivElement>(null);
  const [weekly, setWeekly] = useState(initial.weekly);
  const [picked, setPicked] = useState(initial.accounts);
  const [priority, setPriority] = useState<{ key: number; mode: 'first' | 'last' }>();
  const priorityMode = priority?.key === conflictKey ? priority?.mode : undefined;
  const [strategy, setStrategy] = useState<TimelineStrategy>(initial.strategy);
  const [left5h, setLeft5h] = useState(leftOf(initial.max5h));
  const [leftWeekly, setLeftWeekly] = useState(leftOf(initial.maxWeekly));
  const [position, setPosition] = useState({ left: anchor.x, top: anchor.y });

  // Keep the card inside its container, flipping above the anchor when needed.
  useLayoutEffect(() => {
    if (mobile) return;
    const card = ref.current;
    const parent = card?.offsetParent as HTMLElement | null;
    if (!card || !parent) return;
    const place = () => {
      const rect = parent.getBoundingClientRect();
      const width = card.offsetWidth;
      const height = card.offsetHeight;
      const left = Math.max(0, Math.min(anchor.x - width / 2, parent.clientWidth - width));
      const below = rect.top + anchor.y + 12;
      const preferredTop =
        below + height <= window.innerHeight - 8 ? below : rect.top + anchor.y - height - 12;
      const top = Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8)) - rect.top;
      setPosition({ left, top });
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(card);
    resize.observe(parent);
    return () => resize.disconnect();
  }, [anchor, mobile]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input[type="time"]')?.focus({ preventScroll: true });
    const away = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onCancel();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
        restoreFocus();
      }
    };
    // Defer so the pointerup that opened the card does not close it.
    const timer = window.setTimeout(() => window.addEventListener('pointerdown', away), 0);
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [onCancel, restoreFocus]);

  const update = (next: WeeklyWindow) => {
    setWeekly(next);
    onChange(next);
  };

  const toggleDay = (day: number) => {
    const days = weekly.days.includes(day)
      ? weekly.days.filter((item) => item !== day)
      : [...weekly.days, day].sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b));
    update({ ...weekly, days });
  };

  const toggleAccount = (id: string) =>
    setPicked((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));

  const valid =
    picked.length > 0 &&
    picked.every((id) => accounts.some((account) => account.id === id && !account.disabled)) &&
    validWeekly(weekly) &&
    (conflictKey === undefined || !!priorityMode);
  const submit = (openEditor: boolean) => {
    if (!valid) return;
    onSave(
      {
        weekly,
        accounts: picked,
        strategy: picked.length > 1 ? strategy : '',
        max5h: maxOf(left5h),
        maxWeekly: maxOf(leftWeekly),
      },
      openEditor,
      priorityMode === 'first' ? conflictKey : undefined
    );
  };

  const card = (
    <div
      ref={ref}
      className={styles.card}
      style={mobile ? undefined : { left: position.left, top: position.top, width: WIDTH }}
      role="dialog"
      aria-label={t(editing ? 'timeline.quick_edit_title' : 'timeline.quick_title')}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          submit(false);
        }
      }}
    >
      <div className={styles.header}>
        <strong>{t(editing ? 'timeline.quick_edit_title' : 'timeline.quick_title')}</strong>
        <button
          type="button"
          className={styles.close}
          onClick={() => {
            onCancel();
            restoreFocus();
          }}
          aria-label={t('common.cancel')}
        >
          ×
        </button>
      </div>

      <div className={styles.days} role="group" aria-label={t('timeline.repeat_days')}>
        {WEEK.map((day) => (
          <button
            key={day}
            type="button"
            className={`${styles.day} ${weekly.days.includes(day) ? styles.on : ''}`}
            aria-pressed={weekly.days.includes(day)}
            onClick={() => toggleDay(day)}
          >
            {weekday(day, i18n.language).slice(0, 2)}
          </button>
        ))}
      </div>

      <div className={styles.times}>
        <input
          type="time"
          step={60}
          value={weekly.start}
          aria-label={t('timeline.weekly_start')}
          onChange={(event) => update({ ...weekly, start: event.target.value })}
        />
        <span>–</span>
        <input
          type="time"
          step={60}
          value={weekly.end}
          aria-label={t('timeline.weekly_end')}
          onChange={(event) => update({ ...weekly, end: event.target.value })}
        />
        {weekly.end && weekly.end <= weekly.start && <small className={styles.muted}>+1</small>}
      </div>
      <small className={styles.muted}>{weekly.timeZone}</small>

      <div className={styles.label}>{t('timeline.use_accounts')}</div>
      <div className={styles.accounts}>
        {accounts.map((account) => {
          const on = picked.includes(account.id);
          return (
            <button
              key={account.id}
              type="button"
              disabled={account.disabled}
              className={`${styles.account} ${on ? styles.on : ''}`}
              aria-pressed={on}
              title={account.disabled ? t('timeline.disabled') : account.id}
              onClick={() => toggleAccount(account.id)}
            >
              <i style={{ background: colorOf(account.id) }} />
              <span>{account.name}</span>
              {on && picked.length > 1 && <b>{picked.indexOf(account.id) + 1}</b>}
            </button>
          );
        })}
      </div>

      {picked.length > 1 && (
        <label className={styles.row}>
          <span>{t('timeline.routing_mode')}</span>
          <select
            value={strategy}
            onChange={(event) => {
              const value = event.target.value;
              setStrategy(value === 'round-robin' || value === 'fill-first' ? value : '');
            }}
          >
            <option value="">{t('timeline.mode_default')}</option>
            <option value="round-robin">{t('timeline.mode_round_robin')}</option>
            <option value="fill-first">{t('timeline.mode_fill_first')}</option>
          </select>
        </label>
      )}

      <div className={styles.label}>{t('timeline.or_when_usage')}</div>
      <div className={styles.caps}>
        <label>
          5h ≤
          <input
            inputMode="numeric"
            value={left5h}
            placeholder={t('timeline.off')}
            onChange={(event) => setLeft5h(event.target.value.replace(/\D/g, '').slice(0, 3))}
          />
          %
        </label>
        <label>
          {t('timeline.weekly')} ≤
          <input
            inputMode="numeric"
            value={leftWeekly}
            placeholder={t('timeline.off')}
            onChange={(event) => setLeftWeekly(event.target.value.replace(/\D/g, '').slice(0, 3))}
          />
          %
        </label>
      </div>

      {conflictKey !== undefined && (
        <div className={styles.conflict}>
          <p>
            {t(crossZonePriority ? 'timeline.quick_conflict_zones' : 'timeline.quick_conflict')}
          </p>
          <label>
            <span>{t('timeline.block_order')}</span>
            <select
              value={priorityMode ?? ''}
              onChange={(event) => {
                const mode = event.target.value;
                setPriority(
                  mode === 'first' || mode === 'last' ? { key: conflictKey, mode } : undefined
                );
              }}
            >
              <option value="" disabled>
                {t('timeline.quick_priority_pick')}
              </option>
              <option value="first">{t('timeline.quick_priority_first')}</option>
              <option value="last">{t('timeline.quick_priority_last')}</option>
            </select>
          </label>
        </div>
      )}

      <div className={styles.actions}>
        {onDelete && (
          <button type="button" className={styles.danger} onClick={onDelete}>
            {t('common.delete')}
          </button>
        )}
        <button
          type="button"
          className={styles.link}
          disabled={!valid}
          onClick={() => submit(true)}
        >
          {t('timeline.quick_more')}
        </button>
        <button
          type="button"
          className={styles.primary}
          disabled={!valid}
          onClick={() => submit(false)}
        >
          {t(editing ? 'common.save' : 'timeline.quick_add')}
        </button>
      </div>
    </div>
  );
  return mobile ? createPortal(card, document.body) : card;
}
