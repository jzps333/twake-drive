import logger from '@/lib/logger'
import { startMoves } from '@/modules/move/startMoves'
import { executeMove, makeOwnedDriveLookup } from '@/modules/paste'

export const makeRows = ({ queryResults, IsAddingFolder, syncingFakeFile }) => {
  const rows = queryResults.flatMap(el => el.data)
  if (IsAddingFolder) {
    rows.push({
      type: 'tempDirectory'
    })
  }
  if (syncingFakeFile) {
    rows.push(syncingFakeFile)
  }

  return rows
}

export const onDrop =
  ({
    client,
    showAlert,
    selectAll,
    fetchLoadedSharingContext,
    t,
    refreshFolderContent
  }) =>
  async (draggedItems, itemHovered, selectedItems) => {
    if (
      itemHovered.type !== 'directory' ||
      draggedItems.some(({ _id }) => _id === itemHovered._id)
    ) {
      return null
    }

    if (selectedItems.length > 0) {
      selectAll([])
    }

    try {
      const sharingContext = await fetchLoadedSharingContext()
      const findOwnedDrive = makeOwnedDriveLookup(client, sharingContext)
      const results = await Promise.allSettled(
        startMoves(draggedItems, async draggedItem => {
          const force =
            Array.isArray(sharingContext?.sharedPaths) &&
            !sharingContext.sharedPaths.includes(itemHovered.path)
          await executeMove(client, draggedItem, itemHovered, {
            force,
            findOwnedDrive
          })
        })
      )
      const failures = results.filter(({ status }) => status === 'rejected')
      const successCount = draggedItems.length - failures.length
      if (successCount === 0) throw failures[0].reason

      if (failures.length > 0) {
        failures.forEach(({ reason }) =>
          logger.warn(`Error while dragging files:`, reason)
        )
        showAlert({
          severity: 'error',
          message: t('Move.partialError', {
            successCount,
            failureCount: failures.length
          })
        })
      } else {
        showAlert({
          severity: 'success',
          message: t('Move.success', {
            subject: draggedItems[0].name,
            target: itemHovered.name,
            smart_count: draggedItems.length
          })
        })
      }
      if (refreshFolderContent) {
        refreshFolderContent()
      }
    } catch (error) {
      logger.warn(`Error while dragging files:`, error)
      showAlert({
        severity: 'error',
        message: t('Move.error', {
          smart_count: draggedItems.length
        })
      })
    }
  }
