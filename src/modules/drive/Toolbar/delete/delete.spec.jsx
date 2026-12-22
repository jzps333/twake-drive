import { act, render, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { EnhancedDeleteConfirm } from './delete'
import AppLike from 'test/components/AppLike'
import { setupStoreAndClient } from 'test/setup'

import { startMoves } from '@/modules/move/startMoves'

const mockNavigate = jest.fn()

jest.mock('lib/logger', () => ({
  error: jest.fn()
}))

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate
}))

describe('EnhancedDeleteConfirm', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
    window.location.hash = '#/folder/folder-id'
  })

  afterEach(() => {
    window.location.hash = ''
  })

  const setup = () => {
    const folder = {
      _id: 'folder-id',
      name: 'My folder',
      dir_id: 'parent-folder-id'
    }
    const { client, store } = setupStoreAndClient({})
    const mockSharingContext = {
      hasWriteAccess: () => true,
      getRecipients: () => [],
      getSharingLink: () => null
    }
    const container = render(
      <AppLike
        client={client}
        store={store}
        sharingContextValue={mockSharingContext}
      >
        <EnhancedDeleteConfirm folder={folder} onClose={() => null} />
      </AppLike>
    )
    return { container, folder, client }
  }

  it('should trashFiles on confirmation', async () => {
    const { container } = setup()
    const confirmButton = container.getByText('Remove')
    fireEvent.click(confirmButton)
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/folder/parent-folder-id')
    )
  })

  it('stays where the user went while the trash request was waiting', async () => {
    const { container, client } = setup()
    const destroy = jest.fn().mockResolvedValue({
      data: { _id: 'folder-id', _type: 'io.cozy.files' }
    })
    client.collection = () => ({ destroy, revokeSharingLink: jest.fn() })
    const finishMoves = []
    const moves = startMoves(
      [1, 2, 3, 4, 5],
      () => new Promise(resolve => finishMoves.push(resolve))
    )
    fireEvent.click(container.getByText('Remove'))
    await act(async () => {
      window.location.hash = '#/folder/other-folder'
      finishMoves.forEach(finish => finish())
      await Promise.all(moves)
    })

    await container.findByText('The selection has been moved to the Trash.')
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})
