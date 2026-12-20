import { SheetDismissGrip, dismissSlidingPanel } from '@/components/ui/SheetDismissGrip';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { UNIVERSITY_AND_CLASS_GROUPS } from './commonsTheme';

export interface SimplePickerConfig {
  mode: 'simple';
  title: string;
  items: string[];
  selected?: string | null;
  dangerFirst?: boolean;
  onSelect: (value: string) => void;
}

export interface UniversityPickerConfig {
  mode: 'university';
  selected?: string | null;
  includeAllOption?: boolean;
  onSelect: (value: string) => void;
}

export type CommonsPickerConfig = SimplePickerConfig | UniversityPickerConfig;

const CUSTOM_UNIS_KEY = 'boardly_commons_custom_unis_v1';

function loadCustomUniversities(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_UNIS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveCustomUniversities(list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_UNIS_KEY, JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore storage quota
  }
}

interface CommonsPickerSheetProps {
  config: CommonsPickerConfig | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export const CommonsPickerSheet: React.FC<CommonsPickerSheetProps> = ({
  config,
  onClose,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [customUnis, setCustomUnis] = useState<string[]>(() => loadCustomUniversities());

  useEffect(() => {
    if (config) {
      setSearch('');
    }
  }, [config]);

  const uniGroups = useMemo(() => {
    const groups: Record<string, string[]> = {};
    const seen = new Set(['all']);
    const distinct = (items: readonly string[]) => items.map(item => item.trim().replace(/\s+/g, ' ')).filter(item => {
      const key = item.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    for (const [group, options] of Object.entries(UNIVERSITY_AND_CLASS_GROUPS)) {
      groups[group] = distinct(options);
    }
    const custom = distinct(customUnis);
    return custom.length ? { 'Added by you': custom, ...groups } : groups;
  }, [customUnis]);

  const allExistingLower = useMemo(() => {
    const set = new Set<string>();
    Object.values(uniGroups).forEach((arr) =>
      arr.forEach((u) => set.add(u.toLowerCase()))
    );
    return set;
  }, [uniGroups]);

  if (!config || typeof document === 'undefined') return null;

  const trimmed = search.trim();
  const lc = trimmed.replace(/\s+/g, ' ').slice(0, 60).toLowerCase();
  const canAddCustom = Boolean(trimmed && !allExistingLower.has(lc));

  const handleAddCustom = () => {
    const clean = trimmed.replace(/\s+/g, ' ').slice(0, 60);
    if (!clean) return;
    const next = [clean, ...customUnis.filter((u) => u.toLowerCase() !== clean.toLowerCase())];
    setCustomUnis(next);
    saveCustomUniversities(next);
    if (config.mode === 'university') {
      config.onSelect(clean);
    }
    onToast?.(`Added ${clean}`);
    onClose();
  };

  return createPortal(
    <div
      className="cm-portal cm-pk on"
      style={{ '--cm-ac': 'var(--cm-red)' } as React.CSSProperties}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismissSlidingPanel(e.currentTarget.querySelector('[data-boardly-swipe-panel]'), onClose);
      }}
    >
      <div
        className={`cm-pp ${config.mode === 'university' ? 'big' : ''}`}
        data-boardly-swipe-panel="enter"
        role="dialog"
        aria-modal="true"
        aria-label={config.mode === 'simple' ? config.title : 'University or class'}
      >
        <SheetDismissGrip label="Close selection" onDismiss={onClose} />
        {config.mode === 'simple' ? (
          <>
            <h2>{config.title}</h2>
            <div className="cm-ul">
              {config.items.map((item, idx) => (
                <button
                  key={item}
                  type="button"
                  className={`${item === config.selected ? 'sel' : ''} ${
                    config.dangerFirst && idx === 0 ? 'dg' : ''
                  }`.trim()}
                  onClick={() => {
                    onClose();
                    config.onSelect(item);
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2>Class, board or university</h2>
            <input
              className="cm-us"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search or type your class / university"
              aria-label="Search classes or universities"
              autoFocus
            />
            <div className="cm-ul">
              {canAddCustom ? (
                <button type="button" className="cm-add" onClick={handleAddCustom}>
                  + Add “{trimmed.slice(0, 60)}”
                </button>
              ) : !trimmed ? (
                <p className="cm-hn">
                  Can’t find yours? Type its name above, then tap Add.
                </p>
              ) : null}

              {config.includeAllOption && !lc && (
                <button
                  type="button"
                  className={!config.selected || config.selected.toLowerCase() === 'all' ? 'sel' : ''}
                  onClick={() => {
                    onClose();
                    config.onSelect('all');
                  }}
                >
                  All classes & universities
                </button>
              )}

              {Object.entries(uniGroups).map(([groupName, list]) => {
                const filtered = list.filter((u) => !lc || u.toLowerCase().includes(lc));
                if (filtered.length === 0) return null;
                return (
                  <React.Fragment key={groupName}>
                    <h3>{groupName}</h3>
                    {filtered.map((item) => (
                      <button
                        key={`${groupName}-${item}`}
                        type="button"
                        className={item === config.selected ? 'sel' : ''}
                        onClick={() => {
                          onClose();
                          config.onSelect(item);
                        }}
                      >
                        {item}
                      </button>
                    ))}
                  </React.Fragment>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
