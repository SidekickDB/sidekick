'use client';

import * as React from 'react';
import Link from 'next/link';
import { Tabs, TabsList, TabsTrigger } from '@/components/shadcn/ui/tabs';
import {
  ToggleGroup as StockToggleGroup,
  ToggleGroupItem,
} from '@/components/shadcn/ui/toggle-group';

export type TabItem = {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  link?: { href: string; target?: '_blank' };
};

export type TabButton = Omit<TabItem, 'link'>;

// The tab bar on the stock line tabs. A tab with a link renders a Next.js
// link, so it navigates and still takes part in the arrow-key focus.
export function TabBar({
  className,
  selectedId,
  tabs,
  disabled,
  onSelect,
}: {
  className?: string;
  tabs: TabItem[];
  selectedId: string;
  disabled?: boolean;
  onSelect: (tab: TabButton) => void;
}) {
  return (
    <Tabs
      value={selectedId}
      onValueChange={(id) => {
        const tab = tabs.find((t) => t.id === id);
        if (tab && !tab.link) onSelect(tab);
      }}
      className={className}
    >
      {/* Start-aligned: a centred list that overflows cannot scroll back to
          its first tabs. */}
      <TabsList
        variant="line"
        className="no-scrollbar max-w-full justify-start overflow-x-auto"
      >
        {tabs.map((t) => (
          <TabsTrigger
            key={t.id}
            value={t.id}
            // As before, `disabled` leaves link tabs alone.
            disabled={disabled && !t.link}
            nativeButton={!t.link}
            render={t.link ? <Link {...t.link} /> : undefined}
          >
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function ToggleGroup({
  items,
  onChange,
  selectedId,
  ariaLabel,
}: {
  items: { id: string; label: string }[];
  selectedId?: string;
  ariaLabel?: string;
  onChange: (tab: { id: string; label: string }) => void;
}) {
  return (
    <StockToggleGroup
      aria-label={ariaLabel}
      variant="outline"
      size="sm"
      spacing={0}
      value={selectedId ? [selectedId] : []}
      onValueChange={(ids) => {
        // Pressing the selected item again empties the value: keep it.
        const item = items.find((i) => i.id === ids[0]);
        if (item) onChange(item);
      }}
    >
      {items.map((item) => (
        <ToggleGroupItem key={item.id} value={item.id} aria-label={item.label}>
          {item.label}
        </ToggleGroupItem>
      ))}
    </StockToggleGroup>
  );
}
