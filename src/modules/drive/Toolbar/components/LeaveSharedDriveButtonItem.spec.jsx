import { act, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'

import { createMockClient } from 'cozy-client'

import LeaveSharedDriveButtonItem from './LeaveSharedDriveButtonItem'
import AppLike from 'test/components/AppLike'

import { startMoves } from '@/modules/move/startMoves'

const drivePage = '#/sharings/with-me/shareddrive/drive-1/folder-1'
const driveFolder = {
  _id: 'folder-1',
  relationships: {
    referenced_by: { data: [{ id: 'drive-1', type: 'io.cozy.sharings' }] }
  }
}

describe('LeaveSharedDriveButtonItem', () => {
  afterEach(() => {
    window.location.hash = ''
  })

  it.each([
    ['goes back to the sharings', drivePage, '#/sharings/with-me'],
    ['stays where the user went', '#/folder/other', '#/folder/other']
  ])(
    'leaves after the moves already waiting and %s',
    async (_, lastPage, finalPage) => {
      window.location.hash = drivePage
      const revokeSelf = jest.fn().mockResolvedValue()
      const client = createMockClient({})
      client.collection = () => ({ revokeSelf })
      render(
        <AppLike client={client}>
          <LeaveSharedDriveButtonItem files={[driveFolder]} />
        </AppLike>
      )
      const finishMoves = []
      const moves = startMoves(
        [1, 2, 3, 4, 5],
        () => new Promise(resolve => finishMoves.push(resolve))
      )

      fireEvent.click(screen.getByRole('menuitem'))
      await act(async () => {
        window.location.hash = lastPage
      })
      const leftTooEarly = revokeSelf.mock.calls.length > 0
      await act(async () => {
        finishMoves.forEach(finish => finish())
        await Promise.all(moves)
      })

      await screen.findByText('You were removed from this sharing.')
      expect(leftTooEarly).toBe(false)
      expect(revokeSelf).toHaveBeenCalledWith({ _id: 'drive-1' })
      expect(window.location.hash).toBe(finalPage)
    }
  )
})
