import { renderHook, act } from '@testing-library/react'
import React from 'react'

import { createMockClient } from 'cozy-client'

import { useMoreMenuActions } from './useMoreMenuActions'
import AppLike from 'test/components/AppLike'

const mockNavigate = jest.fn()

jest.mock('cozy-intent', () => ({
  useWebviewIntent: jest.fn()
}))
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate
}))

const file = {
  _id: 'file-1',
  id: 'file-1',
  _type: 'io.cozy.files',
  type: 'file',
  name: 'report.txt',
  mime: 'text/plain',
  dir_id: 'folder-1',
  driveId: 'drive-1'
}

const setup = async ({
  hasWriteAccess,
  viewedFile = file,
  pushModal = jest.fn()
}) => {
  const client = createMockClient({})
  const hasWriteAccessMock = jest.fn().mockReturnValue(hasWriteAccess)
  const sharingContextValue = {
    refresh: jest.fn(),
    hasWriteAccess: hasWriteAccessMock,
    isOwner: jest.fn(),
    allLoaded: true,
    byDocId: {}
  }

  const wrapper = ({ children }) => (
    <AppLike
      client={client}
      sharingContextValue={sharingContextValue}
      modalContextValue={{ pushModal, popModal: jest.fn(), modalStack: [] }}
    >
      {children}
    </AppLike>
  )

  const rendered = renderHook(() => useMoreMenuActions(viewedFile), {
    wrapper
  })
  // Flush the print-availability effect so its state update stays inside act.
  await act(async () => {})
  return { ...rendered, hasWriteAccessMock }
}

const findAction = (actions, name) =>
  actions.find(action => action[name])?.[name]

const namesOf = actions => actions.map(action => Object.keys(action)[0])

describe('useMoreMenuActions', () => {
  afterEach(() => {
    window.location.hash = ''
  })

  it('does not display duplicateTo without write access to the folder', async () => {
    const { result, hasWriteAccessMock } = await setup({
      hasWriteAccess: false
    })

    const duplicateTo = findAction(result.current, 'duplicateTo')
    expect(duplicateTo.displayCondition([file])).toBe(false)
    // Write access must be resolved with the file's driveId so proxied
    // shared drive files are checked against the drive sharing.
    expect(hasWriteAccessMock).toHaveBeenCalledWith(null, 'drive-1')
  })

  it('displays duplicateTo with write access to the folder', async () => {
    const { result } = await setup({ hasWriteAccess: true })

    const duplicateTo = findAction(result.current, 'duplicateTo')
    expect(duplicateTo.displayCondition([file])).toBe(true)
  })

  it.each([
    ['closes the viewer', '#/folder/folder-1/file/file-1', [['..']]],
    ['stays where the user went', '#/folder/folder-2', []]
  ])('%s once the file is in the Bin', async (_, lastHash, navigations) => {
    window.location.hash = '#/folder/folder-1/file/file-1'
    const pushModal = jest.fn()
    const { result } = await setup({ hasWriteAccess: true, pushModal })
    findAction(result.current, 'trash').action([file])
    const { afterConfirmation } = pushModal.mock.calls[0][0].props

    await act(async () => {
      window.location.hash = lastHash
    })
    mockNavigate.mockReset()
    afterConfirmation()

    expect(mockNavigate.mock.calls).toEqual(navigations)
  })

  it('leaves only the Bin for an infected file', async () => {
    const { result } = await setup({
      hasWriteAccess: true,
      viewedFile: { ...file, antivirus_scan: { status: 'infected' } }
    })

    expect(namesOf(result.current)).toEqual(['trash'])
  })

  it('keeps more than the Bin for a clean file', async () => {
    const { result } = await setup({
      hasWriteAccess: true,
      viewedFile: { ...file, antivirus_scan: { status: 'clean' } }
    })

    expect(namesOf(result.current)).toEqual(
      expect.arrayContaining(['download', 'moveTo', 'duplicateTo', 'trash'])
    )
  })
})
