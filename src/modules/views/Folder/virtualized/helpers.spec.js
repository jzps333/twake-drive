import { onDrop } from './helpers'

jest.mock('cozy-client/dist/models/file', () => ({
  ...jest.requireActual('cozy-client/dist/models/file'),
  move: jest.fn(),
  moveRelateToSharedDrive: jest.fn()
}))

jest.mock('@/lib/logger', () => ({ warn: jest.fn() }))

const {
  move,
  moveRelateToSharedDrive
} = require('cozy-client/dist/models/file')

const driveRoot = {
  _id: 'drive-root',
  type: 'directory',
  name: 'Drive',
  path: '/Drive'
}

const setup = ({ fetchLoadedSharingContext } = {}) => {
  const client = {
    getStackClient: () => ({ uri: 'https://alice.example' }),
    fetchQueryAndGetFromState: jest.fn(async ({ definition }) => ({
      data: definition.selector.path === driveRoot.path ? [driveRoot] : []
    }))
  }
  const sharingContext = {
    sharedPaths: [driveRoot.path],
    getSharedParentPath: path =>
      path.startsWith(`${driveRoot.path}/`) ? driveRoot.path : null,
    getSharingForSelf: id =>
      id === driveRoot._id
        ? { id: 'drive-sharing', attributes: { drive: true, owner: true } }
        : null
  }
  const showAlert = jest.fn()
  const refreshFolderContent = jest.fn()
  const t = jest.fn(key => key)
  const drop = onDrop({
    client,
    showAlert,
    selectAll: jest.fn(),
    fetchLoadedSharingContext:
      fetchLoadedSharingContext ?? (async () => sharingContext),
    refreshFolderContent,
    t
  })
  return {
    client,
    sharingContext,
    showAlert,
    refreshFolderContent,
    t,
    drop
  }
}

describe('onDrop', () => {
  beforeEach(() => {
    move.mockReset().mockResolvedValue({ moved: {}, deleted: null })
    moveRelateToSharedDrive
      .mockReset()
      .mockResolvedValue({ moved: {}, deleted: null })
  })

  it('moves a file dropped on a shared drive the user owns through the drive route', async () => {
    const { client, showAlert, drop } = setup()
    const note = {
      _id: 'note',
      type: 'file',
      name: 'note.txt',
      dir_id: 'io.cozy.files.root-dir',
      path: '/note.txt'
    }

    await drop([note], driveRoot, [])

    expect(move).not.toHaveBeenCalled()
    expect(moveRelateToSharedDrive).toHaveBeenCalledWith(
      client,
      { instance: '', file_id: 'note', dir_id: '', sharing_id: undefined },
      {
        instance: 'https://alice.example',
        sharing_id: 'drive-sharing',
        dir_id: 'drive-root'
      },
      false
    )
    expect(showAlert).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'success' })
    )
  })

  it.each([
    ['its root', driveRoot],
    [
      'a subfolder',
      {
        _id: 'other-subfolder',
        type: 'directory',
        name: 'Other',
        path: '/Drive/Other'
      }
    ]
  ])(
    'never replaces a file of the same name in %s of the drive',
    async (_, target) => {
      const { drop } = setup()
      const note = {
        _id: 'note',
        type: 'file',
        name: 'note.txt',
        dir_id: 'subfolder',
        path: '/Drive/Subfolder/note.txt'
      }

      await drop([note], target, [])

      expect(move).not.toHaveBeenCalled()
      expect(moveRelateToSharedDrive).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ sharing_id: 'drive-sharing' }),
        expect.objectContaining({ dir_id: target._id }),
        false
      )
    }
  )

  describe('with many files', () => {
    const files = Array.from({ length: 12 }, (_, index) => ({
      _id: `file-${index}`,
      type: 'file',
      name: `file-${index}.txt`,
      dir_id: 'io.cozy.files.root-dir',
      path: `/file-${index}.txt`
    }))
    const folder = {
      _id: 'folder',
      type: 'directory',
      name: 'Folder',
      path: '/Folder'
    }

    it('moves them all, at most 5 at once', async () => {
      let inFlight = 0
      let maxInFlight = 0
      move.mockImplementation(async () => {
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise(resolve => setTimeout(resolve))
        inFlight--
      })
      const { showAlert, drop } = setup()

      await drop(files, folder, [])

      expect(move.mock.calls.map(([, file]) => file)).toEqual(files)
      expect(maxInFlight).toBe(5)
      expect(showAlert).toHaveBeenCalledTimes(1)
      expect(showAlert).toHaveBeenCalledWith(
        expect.objectContaining({ severity: 'success' })
      )
    })

    it('waits for the last move before it reports the failed ones', async () => {
      const finishMoves = []
      move.mockImplementation((_, file) =>
        file === files[0] || file === files[7]
          ? Promise.reject(new Error('Move unavailable'))
          : new Promise(resolve => finishMoves.push(resolve))
      )
      const { showAlert, refreshFolderContent, t, drop } = setup()

      const dropped = drop(files, folder, [])
      await new Promise(resolve => setTimeout(resolve))
      while (finishMoves.length > 0) {
        expect(showAlert).not.toHaveBeenCalled()
        expect(refreshFolderContent).not.toHaveBeenCalled()
        finishMoves.shift()()
        await new Promise(resolve => setTimeout(resolve))
      }
      await dropped

      expect(move).toHaveBeenCalledTimes(12)
      expect(showAlert).toHaveBeenCalledTimes(1)
      expect(showAlert).toHaveBeenCalledWith({
        severity: 'error',
        message: 'Move.partialError'
      })
      expect(t).toHaveBeenCalledWith('Move.partialError', {
        successCount: 10,
        failureCount: 2
      })
      expect(refreshFolderContent).toHaveBeenCalledTimes(1)
    })

    it('says that none moved when they all fail', async () => {
      move.mockRejectedValue(new Error('Move unavailable'))
      const { showAlert, refreshFolderContent, drop } = setup()

      await drop(files, folder, [])

      expect(move).toHaveBeenCalledTimes(12)
      expect(showAlert).toHaveBeenCalledTimes(1)
      expect(showAlert).toHaveBeenCalledWith({
        severity: 'error',
        message: 'Move.error'
      })
      expect(refreshFolderContent).not.toHaveBeenCalled()
    })
  })

  describe('while the sharings are loading', () => {
    const note = {
      _id: 'note',
      type: 'file',
      name: 'note.txt',
      dir_id: 'io.cozy.files.root-dir',
      path: '/note.txt'
    }

    it('moves once they are loaded, through the drive route', async () => {
      let finishLoading
      const loading = new Promise(resolve => {
        finishLoading = resolve
      })
      const { sharingContext, drop } = setup({
        fetchLoadedSharingContext: () => loading
      })

      const dropped = drop([note], driveRoot, [])
      await Promise.resolve()
      expect(move).not.toHaveBeenCalled()
      expect(moveRelateToSharedDrive).not.toHaveBeenCalled()

      finishLoading(sharingContext)
      await dropped
      expect(move).not.toHaveBeenCalled()
      expect(moveRelateToSharedDrive).toHaveBeenCalledTimes(1)
    })

    it('moves nothing and says so when they cannot be loaded', async () => {
      const { showAlert, drop } = setup({
        fetchLoadedSharingContext: async () => {
          throw new Error('offline')
        }
      })

      await drop([note], driveRoot, [])

      expect(move).not.toHaveBeenCalled()
      expect(moveRelateToSharedDrive).not.toHaveBeenCalled()
      expect(showAlert).toHaveBeenCalledWith(
        expect.objectContaining({ severity: 'error' })
      )
    })
  })
})
