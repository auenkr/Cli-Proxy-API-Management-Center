import {
  useCallback,
  useEffect,
  useImperativeHandle,
  type Ref,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Button } from '@/components/ui/Button';
import { useTranslation } from 'react-i18next';
import type { TimelineAccount, TimelineBlock, WeeklyWindow } from '@/services/api/routingTimeline';
import { WEEK, validWeekly, weekday } from './weeklyWindow';
import {
  SLOTS,
  SLOT_MINUTES,
  slotBlocks,
  slotCoverage,
  slotTime,
  windowFromSelection,
  possibleRoutingConflict,
  zonedPosition,
} from './weekGrid';
import { QuickCreate, type QuickBlock } from './QuickCreate';
import styles from './WeekMap.module.scss';

const PALETTE = ['#4f7be8', '#e08a2f', '#2fa37a', '#c2549a', '#8a6be0', '#c9a227', '#3aa6c4'];
const ACCOUNT_DRAG = 'application/x-cliproxy-timeline-account';

type MapBlock = TimelineBlock & { key: number };
type Cell = { row: number; slot: number };

export interface WeekMapHandle {
  openCreate: (weekly: WeeklyWindow, origin: HTMLElement, accounts: string[]) => void;
}

interface WeekMapProps {
  ref?: Ref<WeekMapHandle>;
  planBlocks: readonly MapBlock[];
  accounts: readonly TimelineAccount[];
  timeZone: string;
  suggestedWindow: WeeklyWindow;
  now: number;
  selectedKey: number | null;
  disabled: boolean;
  canCreate: boolean;
  onSelect: (key: number) => void;
  onUpdate: (key: number, block: QuickBlock) => void;
  onDelete: (key: number) => void;
  defaults: Omit<QuickBlock, 'weekly'>;
  onCreate: (block: QuickBlock, openEditor: boolean, beforeKey?: number) => void;
  onShare: (key: number, accountId: string) => void;
}

const cellAt = (x: number, y: number): Cell | null => {
  const element = document.elementFromPoint(x, y);
  const cell = element instanceof HTMLElement ? element.closest<HTMLElement>('[data-slot]') : null;
  if (!cell) return null;
  return { row: Number(cell.dataset.row), slot: Number(cell.dataset.slot) };
};

export function WeekMap({
  ref,
  planBlocks,
  accounts,
  timeZone,
  suggestedWindow,
  now,
  selectedKey,
  disabled,
  canCreate,
  onSelect,
  onUpdate,
  onDelete,
  defaults,
  onCreate,
  onShare,
}: WeekMapProps) {
  const { t, i18n } = useTranslation();
  const blocks = planBlocks.filter((block) => block.weekly?.timeZone === timeZone);
  const [focusedCell, setFocusedCell] = useState<Cell>({ row: 0, slot: 18 });
  const originRef = useRef<HTMLElement | null>(null);
  const [anchor, setAnchor] = useState<Cell | null>(null);
  const [cursor, setCursor] = useState<Cell | null>(null);
  const [dropCell, setDropCell] = useState<Cell | null>(null);
  const [choice, setChoice] = useState<{
    cell: Cell;
    accountId?: string;
    point: { x: number; y: number };
  } | null>(null);
  const choiceRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{
    weekly: WeeklyWindow;
    accounts: string[];
    anchor: { x: number; y: number };
    edit?: MapBlock;
  } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closePending = useCallback(() => setPending(null), [setPending]);
  const restoreFocus = useCallback(() => originRef.current?.focus({ preventScroll: true }), []);
  // Open the quick-create card next to the pointer, relative to the map container.
  const openPending = (
    weekly: WeeklyWindow,
    x: number,
    y: number,
    accounts = defaults.accounts
  ) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    setChoice(null);
    setPending({
      weekly,
      accounts,
      anchor: { x: x - (rect?.left ?? 0), y: y - (rect?.top ?? 0) },
    });
  };

  const openEdit = (block: MapBlock, x: number, y: number) => {
    if (!block.weekly) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    setChoice(null);
    setPending({
      weekly: block.weekly,
      accounts: block.accounts,
      anchor: { x: x - (rect?.left ?? 0), y: y - (rect?.top ?? 0) },
      edit: block,
    });
  };

  const openAt = (weekly: WeeklyWindow, element: HTMLElement, picked?: string[]) => {
    originRef.current = element;
    const rect = element.getBoundingClientRect();
    openPending(weekly, rect.left + rect.width / 2, rect.bottom, picked);
  };

  useImperativeHandle(ref, () => ({ openCreate: openAt }));

  useEffect(() => {
    if (choice) choiceRef.current?.querySelector('button')?.focus();
  }, [choice]);

  // Cancel a selection when the pointer is released outside the map.
  useEffect(() => {
    if (!anchor) return;
    const cancel = () => {
      setAnchor(null);
      setCursor(null);
    };
    window.addEventListener('pointercancel', cancel);
    return () => window.removeEventListener('pointercancel', cancel);
  }, [anchor]);

  const colorOf = new Map(
    accounts.map((account, index) => [account.id, PALETTE[index % PALETTE.length]])
  );
  const nameOf = (id: string) => accounts.find((account) => account.id === id)?.name ?? id;

  const fill = (block: MapBlock): CSSProperties => {
    const colors = block.accounts.map((id) => colorOf.get(id) ?? 'var(--text-tertiary)');
    if (colors.length < 2 || block.strategy === 'fill-first') return { background: colors[0] };
    // With the proxy default, the map shows the configured group without predicting its traffic split.
    const stops = colors.flatMap((color, index) => [
      `${color} ${(index * 100) / colors.length}%`,
      `${color} ${((index + 1) * 100) / colors.length}%`,
    ]);
    return { background: `linear-gradient(to bottom, ${stops.join(', ')})` };
  };

  const chooseBlock = (cell: Cell, point: { x: number; y: number }, accountId?: string) => {
    const chain = slotBlocks(blocks, WEEK[cell.row], cell.slot);
    if (chain.length > 1) {
      setChoice({ cell, accountId, point });
    } else if (chain[0]) {
      if (accountId) onShare(chain[0].key, accountId);
      else openEdit(chain[0], point.x, point.y);
    }
    return chain.length > 0;
  };

  const describe = (block: MapBlock) => {
    const limits = [
      block.max5h ? `5h ≤${100 - block.max5h}% ${t('timeline.map_left')}` : '',
      block.maxWeekly
        ? `${t('timeline.weekly')} ≤${100 - block.maxWeekly}% ${t('timeline.map_left')}`
        : '',
    ].filter(Boolean);
    return `${block.accounts.map(nameOf).join(' + ')}${limits.length ? ` (${t('timeline.map_stop_at')} ${limits.join(', ')})` : ''}`;
  };

  const position = zonedPosition(now, timeZone);
  const nowRow = WEEK.indexOf(position.day);

  const resetTime = new Intl.DateTimeFormat(i18n.language, {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const resets = accounts
    .flatMap((account) => {
      const at = account.resets.weekly ? Date.parse(account.resets.weekly) : NaN;
      if (account.disabled || !Number.isFinite(at) || at <= now) return [];
      const { day, minute } = zonedPosition(at, timeZone);
      return [{ account, at, row: WEEK.indexOf(day), minute }];
    })
    .sort((a, b) => a.at - b.at);

  const inSelection = (row: number, slot: number) =>
    !!anchor &&
    !!cursor &&
    row >= Math.min(anchor.row, cursor.row) &&
    row <= Math.max(anchor.row, cursor.row) &&
    slot >= Math.min(anchor.slot, cursor.slot) &&
    slot <= Math.max(anchor.slot, cursor.slot);

  const pointerDown = (event: PointerEvent) => {
    if (disabled || event.button !== 0) return;
    const cell = cellAt(event.clientX, event.clientY);
    if (!cell) return;
    event.preventDefault();
    setChoice(null);
    if (event.pointerType !== 'touch') event.currentTarget.setPointerCapture(event.pointerId);
    setFocusedCell(cell);
    originRef.current = event.target instanceof HTMLElement ? event.target : null;
    setAnchor(cell);
    setCursor(cell);
  };

  const pointerMove = (event: PointerEvent) => {
    if (!anchor) return;
    const cell = cellAt(event.clientX, event.clientY);
    if (cell && (cell.row !== cursor?.row || cell.slot !== cursor?.slot)) setCursor(cell);
  };

  const pointerUp = (event: PointerEvent) => {
    if (!anchor || !cursor) return;
    const start = anchor;
    const end = cellAt(event.clientX, event.clientY);
    setAnchor(null);
    setCursor(null);
    if (!end) return;
    if (
      start.row === end.row &&
      start.slot === end.slot &&
      chooseBlock(start, { x: event.clientX, y: event.clientY })
    )
      return;
    if (!canCreate) return;
    // A single click on an empty slot creates a one-hour window.
    const last =
      start.row === end.row && start.slot === end.slot
        ? Math.min(start.slot + 1, SLOTS - 1)
        : end.slot;
    openPending(
      windowFromSelection(start.row, end.row, start.slot, last, timeZone),
      event.clientX,
      event.clientY
    );
  };

  const cellKeyDown = (event: KeyboardEvent<HTMLDivElement>, cell: Cell) => {
    const offsets: Record<string, Cell> = {
      ArrowLeft: { row: 0, slot: -1 },
      ArrowRight: { row: 0, slot: 1 },
      ArrowUp: { row: -1, slot: 0 },
      ArrowDown: { row: 1, slot: 0 },
    };
    const offset = offsets[event.key];
    if (offset) {
      event.preventDefault();
      const row = Math.max(0, Math.min(WEEK.length - 1, cell.row + offset.row));
      const slot = Math.max(0, Math.min(SLOTS - 1, cell.slot + offset.slot));
      setFocusedCell({ row, slot });
      wrapRef.current
        ?.querySelector<HTMLElement>(`[data-row="${row}"][data-slot="${slot}"]`)
        ?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      originRef.current = event.currentTarget;
      const rect = event.currentTarget.getBoundingClientRect();
      const point = { x: rect.left + rect.width / 2, y: rect.bottom };
      if (!chooseBlock(cell, point) && canCreate)
        openAt(
          windowFromSelection(
            cell.row,
            cell.row,
            cell.slot,
            Math.min(cell.slot + 1, SLOTS - 1),
            timeZone
          ),
          event.currentTarget
        );
    }
  };

  const dragOver = (event: DragEvent) => {
    if (disabled || !event.dataTransfer.types.includes(ACCOUNT_DRAG)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    const cell = cellAt(event.clientX, event.clientY);
    if (cell?.row !== dropCell?.row || cell?.slot !== dropCell?.slot) setDropCell(cell);
  };

  const drop = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(ACCOUNT_DRAG)) return;
    event.preventDefault();
    setDropCell(null);
    if (disabled) return;
    const id = event.dataTransfer.getData(ACCOUNT_DRAG);
    const cell = cellAt(event.clientX, event.clientY);
    if (!cell || !accounts.some((account) => account.id === id && !account.disabled)) return;
    originRef.current = event.target instanceof HTMLElement ? event.target : null;
    if (!chooseBlock(cell, { x: event.clientX, y: event.clientY }, id))
      openPending(
        windowFromSelection(
          cell.row,
          cell.row,
          cell.slot,
          Math.min(cell.slot + 1, SLOTS - 1),
          timeZone
        ),
        event.clientX,
        event.clientY,
        [id]
      );
  };

  const conflicts =
    pending && !pending.edit
      ? planBlocks.filter((block) => {
          const weekly = block.weekly;
          return weekly && validWeekly(weekly) && possibleRoutingConflict(pending.weekly, weekly);
        })
      : [];
  const firstConflict = conflicts[0];
  const hasCrossZoneConflict = conflicts.some((block) => block.weekly?.timeZone !== timeZone);
  const selection =
    anchor && cursor
      ? windowFromSelection(
          anchor.row,
          cursor.row,
          anchor.slot,
          anchor.row === cursor.row && anchor.slot === cursor.slot ? anchor.slot + 1 : cursor.slot,
          timeZone
        )
      : null;

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <div className={styles.toolbar}>
        <h3>{t('timeline.map_title')}</h3>
        <Button
          size="sm"
          disabled={disabled || !canCreate}
          onClick={(event) => openAt(suggestedWindow, event.currentTarget)}
        >
          + {t('timeline.quick_title')}
        </Button>
      </div>
      <div className={styles.legend}>
        {accounts.map((account) => (
          <span key={account.id} className={styles.legendItem}>
            <i className={styles.swatch} style={{ background: colorOf.get(account.id) }} />
            {account.name}
          </span>
        ))}
        <span className={styles.legendItem}>
          <i className={`${styles.swatch} ${styles.swatchEmpty}`} />
          {t('timeline.map_empty_slot')}
        </span>
        <span className={styles.hint} aria-live="polite">
          {selection ? (
            `${selection.days.map((day) => weekday(day, i18n.language)).join(', ')} · ${selection.start}–${selection.end}`
          ) : (
            <>
              <span className={styles.pointerHint}>{t('timeline.map_hint')}</span>
              <span className={styles.touchHint}>{t('timeline.map_hint_touch')}</span>
            </>
          )}
        </span>
      </div>
      <section className={styles.resetStrip} aria-label={t('timeline.map_reset')}>
        <strong>{t('timeline.map_reset')}</strong>
        {resets.length ? (
          <ul>
            {resets.map(({ account, at }) => (
              <li key={account.id}>
                <i className={styles.resetSwatch} style={{ background: colorOf.get(account.id) }} />
                <span>{account.name}</span>
                <time dateTime={new Date(at).toISOString()}>{resetTime.format(at)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <span>{t('timeline.map_no_resets')}</span>
        )}
      </section>
      <div className={styles.scroller}>
        <div
          className={`${styles.grid} ${disabled ? styles.disabled : ''}`}
          role="grid"
          aria-label={t('timeline.map_title')}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onDragOver={dragOver}
          onDragLeave={() => setDropCell(null)}
          onDrop={drop}
        >
          <div />
          {Array.from({ length: SLOTS / 2 }, (_, hour) => (
            <div key={hour} className={styles.hour} aria-hidden="true">
              {hour % 3 === 0 ? String(hour).padStart(2, '0') : ''}
            </div>
          ))}
          {WEEK.map((day, row) => {
            const dayName = weekday(day, i18n.language);
            return (
              <div key={day} className={styles.row} role="row">
                <div
                  role="rowheader"
                  className={`${styles.dayLabel} ${row === nowRow ? styles.today : ''}`}
                >
                  {dayName}
                </div>
                <div className={styles.cells} role="presentation">
                  {Array.from({ length: SLOTS }, (_, slot) => {
                    const chain = slotBlocks(blocks, day, slot);
                    const resetLabels = resets
                      .filter(
                        (reset) =>
                          reset.row === row && Math.floor(reset.minute / SLOT_MINUTES) === slot
                      )
                      .map(
                        ({ account, at }) =>
                          `${t('timeline.map_reset')} · ${account.name} · ${resetTime.format(at)}`
                      );
                    const title = `${dayName} ${slotTime(slot)}–${slotTime(slot + 1)}\n${
                      chain.length
                        ? chain.map((block, index) => `${index + 1}. ${describe(block)}`).join('\n')
                        : t('timeline.map_empty_slot')
                    }${resetLabels.length ? '\n' + resetLabels.join('\n') : ''}`;
                    const classes = [
                      styles.cell,
                      styles.empty,
                      chain.some((block) => block.key === selectedKey) ? styles.selected : '',
                      inSelection(row, slot) ||
                      (pending && slotCoverage(pending.weekly, day, slot).length > 0)
                        ? styles.selecting
                        : '',
                      dropCell?.row === row && dropCell.slot === slot ? styles.dropping : '',
                      slot % 2 === 0 ? styles.hourStart : '',
                    ];
                    return (
                      <div
                        key={slot}
                        role="gridcell"
                        tabIndex={
                          !disabled && focusedCell.row === row && focusedCell.slot === slot ? 0 : -1
                        }
                        aria-label={title.replace(/\n/g, ' · ')}
                        onKeyDown={(event) => cellKeyDown(event, { row, slot })}
                        data-row={row}
                        data-slot={slot}
                        className={classes.join(' ')}
                        title={title}
                      >
                        {chain
                          .slice()
                          .reverse()
                          .map(
                            (block) =>
                              block.weekly &&
                              slotCoverage(block.weekly, day, slot).map(({ from, to }) => (
                                <span
                                  key={`${block.key}:${from}`}
                                  className={styles.coverage}
                                  style={{
                                    ...fill(block),
                                    left: `${(from / SLOT_MINUTES) * 100}%`,
                                    width: `${((to - from) / SLOT_MINUTES) * 100}%`,
                                  }}
                                />
                              ))
                          )}
                      </div>
                    );
                  })}
                  {resets
                    .filter((reset) => reset.row === row)
                    .map((reset) => (
                      <i
                        key={reset.account.id}
                        className={styles.reset}
                        style={{
                          left: `${(reset.minute / 1440) * 100}%`,
                          color: colorOf.get(reset.account.id),
                        }}
                        aria-hidden="true"
                      />
                    ))}
                  {row === nowRow && (
                    <i
                      className={styles.now}
                      style={{ left: `${(position.minute / 1440) * 100}%` }}
                      title={t('timeline.now')}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {choice && (
        <div
          ref={choiceRef}
          className={styles.choices}
          role="group"
          aria-label={t('timeline.choose_block')}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setChoice(null);
              restoreFocus();
            }
          }}
        >
          <strong>{t('timeline.choose_block')}</strong>
          {slotBlocks(blocks, WEEK[choice.cell.row], choice.cell.slot).map((block) => (
            <Button
              key={block.key}
              variant="secondary"
              size="sm"
              onClick={() => {
                setChoice(null);
                if (choice.accountId) onShare(block.key, choice.accountId);
                else openEdit(block, choice.point.x, choice.point.y);
              }}
            >
              {block.weekly?.start}–{block.weekly?.end} · {describe(block)}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setChoice(null);
              restoreFocus();
            }}
          >
            {t('common.cancel')}
          </Button>
        </div>
      )}
      {pending && (
        <QuickCreate
          key={`${pending.anchor.x}:${pending.anchor.y}:${pending.edit?.key ?? ''}`}
          initial={
            pending.edit
              ? {
                  weekly: pending.weekly,
                  accounts: pending.accounts,
                  strategy: pending.edit.strategy,
                  max5h: pending.edit.max5h,
                  maxWeekly: pending.edit.maxWeekly,
                }
              : { ...defaults, weekly: pending.weekly, accounts: pending.accounts }
          }
          editing={!!pending.edit}
          onDelete={
            pending.edit
              ? () => {
                  const key = pending.edit?.key;
                  setPending(null);
                  restoreFocus();
                  if (key !== undefined) onDelete(key);
                }
              : undefined
          }
          accounts={accounts}
          conflictKey={firstConflict?.key}
          crossZonePriority={hasCrossZoneConflict}
          colorOf={(id) => colorOf.get(id)}
          anchor={pending.anchor}
          onChange={(weekly) => setPending((value) => value && { ...value, weekly })}
          onCancel={closePending}
          restoreFocus={restoreFocus}
          onSave={(block, openEditor, beforeKey) => {
            const edit = pending.edit;
            setPending(null);
            if (!openEditor) restoreFocus();
            if (edit) {
              onUpdate(edit.key, block);
              if (openEditor) onSelect(edit.key);
            } else onCreate(block, openEditor, beforeKey);
          }}
        />
      )}
      <p className={styles.footnote}>
        {t('timeline.map_footnote', { minutes: SLOT_MINUTES, zone: timeZone })}
      </p>
    </div>
  );
}
