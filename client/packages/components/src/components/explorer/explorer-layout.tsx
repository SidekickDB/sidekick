import React, { useEffect, useRef, useState } from 'react';
import { useExplorerDialog, useExplorerProps } from '.';
import { SchemaNamespace } from '@lib/types';
// SidekickDB: controls from ./controls (Base UI shadcn/ui components).
import { cn } from '../ui';
import { Button, Dialog, ToggleCollection } from './controls';
import {
  RecentlyDeletedNamespaces,
  useRecentlyDeletedNamespaces,
} from './recently-deleted';
import { useStableDB } from '@lib/hooks/useStableDB';
import { ChevronLeftIcon, MenuIcon, PlusIcon } from 'lucide-react';
import { NewNamespaceDialog } from './new-namespace-dialog';
import { InnerExplorer } from './inner-explorer';
import { useClickOutside } from '@lib/hooks/useClickOutside';
import { useLocalStorage } from '@lib/hooks/useLocalStorage';

// Holds the explorer table itself and also the sidebar to select / create namespaces
export const ExplorerLayout = ({
  namespaces,
  db,
  appId,
}: {
  namespaces: SchemaNamespace[];
  db: ReturnType<typeof useStableDB>;
  appId: string;
}) => {
  const props = useExplorerProps();
  const { dialog, setDialog } = useExplorerDialog();

  const recentlyDeletedNsDialog = {
    open: dialog?.type === 'recently-deleted-ns',
    onOpen: () => setDialog({ type: 'recently-deleted-ns' }),
    onClose: () => setDialog(null),
  };

  const newNsDialog = {
    open: dialog?.type === 'new-namespace',
    onOpen: () => setDialog({ type: 'new-namespace' }),
    onClose: () => setDialog(null),
  };

  const selectedNamespace = namespaces.find(
    (ns) => ns.id === props.explorerState?.namespace,
  );
  const [isNsOpen, setIsNsOpen] = useState(false);
  const nsRef = useRef<HTMLDivElement>(null);

  const [recentExplorerNamespaceId, setRecentExplorerNamespaceId] =
    useLocalStorage<string | null>(
      `${appId}:recentExplorerNamespace`,
      selectedNamespace?.id || '',
    );

  useClickOutside(nsRef, () => {
    setIsNsOpen(false);
  });

  useEffect(
    function saveRecentNamespace() {
      if (selectedNamespace) {
        setRecentExplorerNamespaceId(selectedNamespace.id);
      }
    },
    [selectedNamespace, appId, namespaces],
  );

  // Auto-select first namespace if none selected
  const { setExplorerState } = props;
  useEffect(() => {
    if (!selectedNamespace && namespaces.length > 0) {
      const savedNamespace = recentExplorerNamespaceId
        ? namespaces.find((ns) => ns.id === recentExplorerNamespaceId)
        : undefined;
      const namespaceId = savedNamespace?.id ?? namespaces[0].id;
      setExplorerState((prev) => ({
        ...(prev ?? {}),
        namespace: namespaceId,
      }));
    }
  }, [
    selectedNamespace,
    namespaces,
    recentExplorerNamespaceId,
    setExplorerState,
  ]);

  const deletedNamespaces = useRecentlyDeletedNamespaces(props.appId);

  return (
    <div
      className={cn(
        'relative flex w-full flex-1 overflow-hidden',
        props.className,
      )}
    >
      <Dialog title="Recently Deleted Namespaces" {...recentlyDeletedNsDialog}>
        <RecentlyDeletedNamespaces appId={props.appId} db={db} />
      </Dialog>
      <Dialog title="New Namespace" {...newNsDialog}>
        <NewNamespaceDialog
          db={db}
          onClose={(p) => {
            newNsDialog.onClose();
            if (p?.name) {
              props.setExplorerState({ namespace: p.name });
            }
          }}
        />
      </Dialog>

      <div
        ref={nsRef}
        className={cn(
          // SidekickDB: a Solid Glass panel (it draws its own edge).
          'glass-panel absolute top-0 bottom-0 left-0 z-40 flex min-w-[200px] flex-col gap-1 p-2 md:static md:flex',
          {
            hidden: !isNsOpen,
          },
        )}
      >
        <div className="flex items-center gap-1 text-sm font-semibold">
          <ChevronLeftIcon
            className="size-4 cursor-pointer md:hidden"
            onClick={() => setIsNsOpen(false)}
          />
          Namespaces
        </div>
        {namespaces ? (
          <>
            <div className="overflow-x-hidden overflow-y-auto">
              {namespaces.length ? (
                <ToggleCollection
                  className="text-sm"
                  selectedId={props.explorerState?.namespace}
                  items={namespaces.map((ns) => ({
                    id: ns.id,
                    label: ns.name,
                  }))}
                  onChange={(ns) => {
                    props.setExplorerState({ namespace: ns.id });
                  }}
                />
              ) : null}
            </div>
            <Button
              variant="secondary"
              size="mini"
              className="justify-center"
              onClick={newNsDialog.onOpen}
            >
              <PlusIcon /> Create
            </Button>
            {deletedNamespaces.length ? (
              <Button
                className="justify-start gap-2 rounded-sm p-2"
                variant="subtle"
                size="nano"
                onClick={recentlyDeletedNsDialog.onOpen}
              >
                <span className="bg-muted text-foreground rounded-sm px-1">
                  {deletedNamespaces.length}
                </span>
                <span>Recently Deleted</span>
              </Button>
            ) : null}
          </>
        ) : (
          <div className="animate-slow-pulse flex w-full flex-col gap-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="bg-muted h-4 w-full rounded-md"></div>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 border-r p-1 md:hidden">
        <Button
          variant="subtle"
          size="icon-sm"
          aria-label="Namespaces"
          onClick={(e) => {
            e.stopPropagation();
            setIsNsOpen(true);
          }}
        >
          <MenuIcon />
        </Button>
      </div>

      {props.explorerState && <InnerExplorer namespaces={namespaces} db={db} />}
    </div>
  );
};
