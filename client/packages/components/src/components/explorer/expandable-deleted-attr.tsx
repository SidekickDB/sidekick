import { ChevronDownIcon, ChevronRightIcon, Undo2Icon } from 'lucide-react';
// SidekickDB: controls from ./controls (Base UI shadcn/ui components).
import { Button } from './controls';
import {
  DBAttr,
  relationshipConstraintsInverse,
  RelationshipKinds,
} from '@lib/types';
import { add, formatDistanceToNow } from 'date-fns';
import React, { ReactNode } from 'react';

type SoftDeletedAttr = DBAttr & {
  'deletion-marked-at': string;
};

interface ExpandableDeletedAttrProps {
  attr: SoftDeletedAttr;
  gracePeriodDays: number;
  onRestore: (attrId: string) => void;
  isExpanded: boolean;
  setIsExpanded: (state: boolean) => void;
}

export const ExpandableDeletedAttr: React.FC<ExpandableDeletedAttrProps> = ({
  attr,
  gracePeriodDays,
  isExpanded,
  setIsExpanded,
  onRestore,
}) => {
  const date = add(new Date(attr['deletion-marked-at']), {
    days: gracePeriodDays,
  });

  const getForwardLabel = () => {
    return attr['forward-identity'][2];
  };

  const getReverseLabel = () => {
    return attr['reverse-identity']?.[2];
  };

  const getEtypes = () => {
    const forwardEtype = attr['forward-identity'][1];
    const reverseEtype = attr['reverse-identity']?.[1];
    return { forwardEtype: forwardEtype, reverseEtype };
  };

  const getRelationshipType = (): RelationshipKinds => {
    const key = `${attr.cardinality}-${attr['unique?']}`;
    return relationshipConstraintsInverse[key];
  };

  const toggleExpanded = () => {
    setIsExpanded(!isExpanded);
  };

  const relationshipInfo = ((): Array<{ label: string; value: ReactNode }> => {
    if (attr['value-type'] === 'blob') {
      return [];
    }

    const relationshipType = getRelationshipType();
    const { forwardEtype: forwardEtype, reverseEtype: reverseEtype } =
      getEtypes();
    const forwardLabel = getForwardLabel();
    const reverseLabel = getReverseLabel();

    const getCardinalityText = (
      relType: RelationshipKinds,
      isForward: boolean,
    ) => {
      if (relType === 'one-one') return 'has one';
      if (relType === 'many-many') return 'has many';
      if (relType === 'one-many') return isForward ? 'has one' : 'has many';
      if (relType === 'many-one') return isForward ? 'has many' : 'has one';
      return 'has';
    };

    return [
      {
        label: 'forward',
        value: (
          <span>
            <strong>{forwardEtype}</strong>{' '}
            {getCardinalityText(relationshipType, true)}{' '}
            <strong>{forwardLabel}</strong>
          </span>
        ),
      },
      {
        label: 'reverse',
        value: (
          <span>
            <strong>{reverseEtype}</strong>{' '}
            {getCardinalityText(relationshipType, false)}{' '}
            <strong>{reverseLabel}</strong>
          </span>
        ),
      },
    ];
  })();

  const tableRows: Array<{ label: string; value: ReactNode }> = [
    { label: 'type', value: attr['value-type'] },
    ...relationshipInfo,
  ];

  return (
    <div>
      <div
        className="flex cursor-pointer items-center justify-between"
        onClick={toggleExpanded}
      >
        <div className="flex items-center gap-3">
          {isExpanded ? (
            <ChevronDownIcon size={14} className="text-muted-foreground" />
          ) : (
            <ChevronRightIcon size={14} className="text-muted-foreground" />
          )}
          <span className="font-mono text-sm font-medium">
            {attr['forward-identity'][2]}
          </span>
          <span className="text-muted-foreground font-mono text-xs">
            expires {formatDistanceToNow(date, { includeSeconds: false })}
          </span>
        </div>
        <Button
          className="px-1"
          size="mini"
          variant="subtle"
          onClick={(e) => {
            e.stopPropagation();
            onRestore(attr.id);
          }}
        >
          <Undo2Icon />
          Restore
        </Button>
      </div>

      {isExpanded && (
        <div className="pb-3 pl-6">
          <table className="text-muted-foreground mt-2 w-full text-left font-mono text-xs">
            <tbody>
              {tableRows.map((row, index) => (
                <tr
                  key={row.label}
                  className={
                    index === tableRows.length - 1 ? 'pl-2' : 'border-b'
                  }
                >
                  <td className="text-foreground py-1 pr-4 pl-2 font-medium">
                    {row.label}
                  </td>
                  <td className="py-1">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
