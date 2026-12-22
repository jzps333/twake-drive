import CozyClient from 'cozy-client'
import { move } from 'cozy-client/dist/models/file'

import {
  cancelMove,
  computeNextcloudMoveDirections,
  hasOneOfEntriesShared,
  isDirectoryItem,
  isMoveBrowserItem,
  isMoveDestinationFolder
} from '@/modules/move/helpers'

jest.mock('cozy-client/dist/models/file', () => ({
  ...jest.requireActual('cozy-client/dist/models/file'),
  move: jest.fn()
}))
jest.mock('cozy-stack-client')
jest.mock('@/lib/logger', () => ({ warn: jest.fn() }))

const getSpy = jest.fn().mockResolvedValue({
  data: { id: 'fakeDoc', _type: 'io.cozy.files' }
})
const refreshSpy = jest.fn()
const restoreSpy = jest.fn()
const collectionSpy = jest.fn(() => ({
  get: getSpy,
  restore: restoreSpy
}))
const mockClient = new CozyClient({
  stackClient: {
    collection: collectionSpy,
    on: jest.fn()
  }
})
const t = x => x
const showAlert = jest.fn()

describe('cancelMove', () => {
  const defaultEntries = [
    {
      _id: 'bill_201901',
      dir_id: 'bills',
      name: 'bill_201901.pdf'
    },
    {
      _id: 'bill_201902',
      dir_id: 'bills',
      name: 'bill_201902.pdf'
    },
    // shared file:
    {
      _id: 'bill_201903',
      dir_id: 'bills',
      name: 'bill_201903.pdf'
    }
  ]
  const setup = async ({
    entries = defaultEntries,
    trashedFiles = []
  } = {}) => {
    return cancelMove({
      client: mockClient,
      entries: entries,
      trashedFiles: trashedFiles,
      showAlert,
      t,
      refreshSharing: refreshSpy
    })
  }

  it('should move items back to their previous location', async () => {
    await setup()

    expect(move).toHaveBeenCalledWith(mockClient, defaultEntries[0], {
      _id: 'bills'
    })
    expect(move).toHaveBeenCalledWith(mockClient, defaultEntries[1], {
      _id: 'bills'
    })
    expect(restoreSpy).not.toHaveBeenCalled()
    expect(refreshSpy).toHaveBeenCalled()
  })

  it('should restore files that have been trashed due to conflicts', async () => {
    await setup({
      entries: [],
      trashedFiles: ['trashed-1', 'trashed-2']
    })

    expect(collectionSpy).toHaveBeenCalledWith('io.cozy.files', {})
    expect(restoreSpy).toHaveBeenCalledWith('trashed-1')
    expect(restoreSpy).toHaveBeenCalledWith('trashed-2')
    expect(refreshSpy).toHaveBeenCalled()
  })
})

describe('cancelMove with many entries', () => {
  beforeEach(() => {
    showAlert.mockReset()
    refreshSpy.mockReset()
    restoreSpy.mockReset()
  })

  afterEach(() => move.mockReset())

  it('moves everything back, at most 5 at once', async () => {
    const entries = Array.from({ length: 12 }, (_, index) => ({
      _id: `file-${index}`,
      dir_id: 'bills'
    }))
    let inFlight = 0
    let maxInFlight = 0
    move.mockReset().mockImplementation(async () => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise(resolve => setTimeout(resolve))
      inFlight--
    })

    await cancelMove({
      client: mockClient,
      entries,
      trashedFiles: [],
      showAlert,
      t
    })

    expect(move).toHaveBeenCalledTimes(12)
    expect(maxInFlight).toBe(5)
  })

  it('reports a failed move once all the others have ended', async () => {
    const entries = Array.from({ length: 12 }, (_, index) => ({
      _id: `file-${index}`,
      dir_id: 'bills'
    }))
    const finishMoves = []
    move
      .mockReset()
      .mockRejectedValueOnce(new Error('Move unavailable'))
      .mockImplementation(
        () => new Promise(resolve => finishMoves.push(resolve))
      )

    const cancelled = cancelMove({
      client: mockClient,
      entries,
      trashedFiles: ['trashed-1'],
      showAlert,
      t,
      refreshSharing: refreshSpy
    })
    await new Promise(resolve => setTimeout(resolve))
    while (finishMoves.length > 0) {
      expect(showAlert).not.toHaveBeenCalled()
      expect(refreshSpy).not.toHaveBeenCalled()
      finishMoves.shift()()
      await new Promise(resolve => setTimeout(resolve))
    }
    await cancelled

    expect(move).toHaveBeenCalledTimes(12)
    expect(restoreSpy).not.toHaveBeenCalled()
    expect(showAlert).toHaveBeenCalledTimes(1)
    expect(showAlert).toHaveBeenCalledWith({
      message: 'Move.cancelled_error',
      severity: 'error'
    })
    expect(refreshSpy).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Move.cancelled', []],
    ['Move.cancelledWithRestoreErrors', ['trashed-0', 'trashed-7']]
  ])(
    'restores at most 5 files at once, then shows %s',
    async (message, failingIds) => {
      let inFlight = 0
      let maxInFlight = 0
      let inFlightAtAlert
      restoreSpy.mockImplementation(async id => {
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise(resolve => setTimeout(resolve))
        inFlight--
        if (failingIds.includes(id)) throw new Error('Restore unavailable')
      })
      showAlert.mockImplementation(() => {
        inFlightAtAlert = inFlight
      })

      await cancelMove({
        client: mockClient,
        entries: [],
        trashedFiles: Array.from({ length: 12 }, (_, i) => `trashed-${i}`),
        showAlert,
        t,
        refreshSharing: refreshSpy
      })

      expect(restoreSpy).toHaveBeenCalledTimes(12)
      expect(maxInFlight).toBe(5)
      expect(inFlightAtAlert).toBe(0)
      expect(showAlert).toHaveBeenCalledTimes(1)
      expect(showAlert).toHaveBeenCalledWith(
        expect.objectContaining({ message })
      )
    }
  )
})

describe('computeNextcloudMoveDirections', () => {
  const nextcloudEntry = { _type: 'io.cozy.remote.nextcloud.files' }
  const cozyEntry = { _type: 'io.cozy.files' }

  it.each([
    [nextcloudEntry, cozyEntry, true, false],
    [cozyEntry, nextcloudEntry, false, true],
    [cozyEntry, cozyEntry, false, false]
  ])(
    'computes the Nextcloud move directions',
    (
      folder,
      sourceEntry,
      isMovingInsideNextcloud,
      isMovingOutsideNextcloud
    ) => {
      expect(computeNextcloudMoveDirections(folder, sourceEntry)).toEqual({
        isMovingInsideNextcloud,
        isMovingOutsideNextcloud
      })
    }
  )
})

describe('hasOneOfEntriesShared', () => {
  it('should return false if entries are not shared', () => {
    const entries = [{ _id: '1' }, { _id: '2' }, { _id: '3' }]
    const byDocId = {}
    expect(hasOneOfEntriesShared(entries, byDocId)).toBe(false)
  })

  it('should return false if all entries are only shared by link', () => {
    const entries = [{ _id: '1' }, { _id: '2' }, { _id: '3' }]
    const byDocId = {
      1: { permissions: ['permission1'], sharings: [] },
      2: { permissions: ['permission2'], sharings: [] }
    }
    expect(hasOneOfEntriesShared(entries, byDocId)).toBe(false)
  })

  it('should return true if at least one entry is shared', () => {
    const entries = [{ _id: '1' }, { _id: '2' }, { _id: '3' }]
    const byDocId = {
      2: { permissions: [], sharings: ['sharingId'] }
    }
    expect(hasOneOfEntriesShared(entries, byDocId)).toBe(true)
  })
})

describe('isDirectoryItem', () => {
  it('returns true for directory items and false for files or null', () => {
    expect(isDirectoryItem({ type: 'directory' })).toBe(true)
    expect(isDirectoryItem({ type: 'file' })).toBe(false)
    expect(isDirectoryItem(null)).toBe(false)
    expect(isDirectoryItem(undefined)).toBe(false)
  })
})

describe('isMoveBrowserItem', () => {
  it('returns true for local directories and files', () => {
    expect(
      isMoveBrowserItem({ _type: 'io.cozy.files', type: 'directory' })
    ).toBe(true)
    expect(isMoveBrowserItem({ _type: 'io.cozy.files', type: 'file' })).toBe(
      true
    )
  })

  it('returns false for non-local, nextcloud, or team-drive items', () => {
    expect(isMoveBrowserItem(null)).toBe(false)
    expect(
      isMoveBrowserItem({
        _type: 'io.cozy.remote.nextcloud.files',
        type: 'file'
      })
    ).toBe(false)
    expect(
      isMoveBrowserItem({
        _type: 'io.cozy.files',
        type: 'file',
        cozyMetadata: { createdByApp: 'nextcloud' }
      })
    ).toBe(false)
    expect(
      isMoveBrowserItem({
        _type: 'io.cozy.files',
        type: 'file',
        orgDrive: true
      })
    ).toBe(false)
    expect(
      isMoveBrowserItem({
        _type: 'io.cozy.files',
        type: 'file',
        driveOwner: true
      })
    ).toBe(false)
  })
})

describe('isMoveDestinationFolder', () => {
  it('returns true only for local directories', () => {
    expect(
      isMoveDestinationFolder({ _type: 'io.cozy.files', type: 'directory' })
    ).toBe(true)
    expect(
      isMoveDestinationFolder({ _type: 'io.cozy.files', type: 'file' })
    ).toBe(false)
  })
})
