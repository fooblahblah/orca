import React from 'react'
import { DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useMergeQueueStore } from '@/store/merge-queue/merge-queue-store'

/** Card display switch for queue positions, stored per device. */
export function MergeQueueCardPositionMenuItem(): React.JSX.Element {
  const t = useTranslate()
  const checked = useMergeQueueStore((state) => state.showCardPosition)
  return (
    <DropdownMenuCheckboxItem
      checked={checked}
      onCheckedChange={(next) => useMergeQueueStore.getState().setShowCardPosition(next === true)}
      onSelect={(event) => event.preventDefault()}
    >
      {t('mergeQueue.cardPosition.menu', 'Merge queue')}
    </DropdownMenuCheckboxItem>
  )
}
