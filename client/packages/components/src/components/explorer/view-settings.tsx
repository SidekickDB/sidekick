import React from 'react';
// SidekickDB: controls from ./controls (Base UI shadcn/ui components).
import { Divider } from '@lib/components/ui';
import { Button, Checkbox, Dialog, IconButton, Switch } from './controls';
import { useColumnVisibility } from '@lib/hooks/useColumnVisibility';
import { Cog6ToothIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';

interface ViewSettingsProps {
  visiblity: ReturnType<typeof useColumnVisibility>;
  localDates: boolean;
  setLocalDates: (v: boolean | undefined) => void;
}

export const ViewSettings = ({
  visiblity,
  localDates,
  setLocalDates,
}: ViewSettingsProps) => {
  const [dialogOpen, setDialogOpen] = useState(false);
  return (
    <>
      <IconButton
        icon={<Cog6ToothIcon width={16} />}
        label="View Settings"
        onClick={() => setDialogOpen(true)}
      />
      <Dialog
        title="Explorer View Settings"
        hideCloseButton={true}
        onClose={() => setDialogOpen(false)}
        open={dialogOpen}
      >
        <div className="flex items-center justify-between">
          <div className="text-lg">Explorer View Settings</div>
          <Button
            variant="subtle"
            size="icon-sm"
            aria-label="Close"
            onClick={() => setDialogOpen(false)}
          >
            <XMarkIcon className="h-4 w-4 cursor-pointer" />
          </Button>
        </div>

        <div className="py-2">
          <div>Visible Columns</div>
          <div className="py-1">
            {visiblity.attrs?.map((attr) => (
              <div key={attr.id + attr.name} className="flex gap-2">
                <Checkbox
                  label={attr.name}
                  checked={visiblity.visibility[attr.id + attr.name] !== false}
                  onChange={(checked) =>
                    visiblity.setVisibility((prev) => ({
                      ...prev,
                      [attr.id + attr.name]: checked,
                    }))
                  }
                ></Checkbox>
              </div>
            ))}
          </div>
        </div>
        <Divider className="py-2" />

        <div className="flex items-center gap-2">
          <div>Show Dates in Local Time</div>
          <Switch
            onCheckedChange={(checked) => setLocalDates(checked)}
            checked={localDates}
          ></Switch>
        </div>
        <div className="text-xs opacity-40">
          Copy to clipboard will still use the original value.
        </div>
      </Dialog>
    </>
  );
};
