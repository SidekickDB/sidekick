import React from 'react';
// SidekickDB: controls from ./controls (Base UI shadcn/ui components).
import {
  Button,
  Checkbox,
  Dialog,
  Divider,
  IconButton,
  Switch,
} from './controls';
import { useColumnVisibility } from '@lib/hooks/useColumnVisibility';
import { SettingsIcon, XIcon } from 'lucide-react';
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
        icon={<SettingsIcon />}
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
            <XIcon />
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
        <div className="text-muted-foreground text-xs">
          Copy to clipboard will still use the original value.
        </div>
      </Dialog>
    </>
  );
};
