import { act, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'

import { createMockClient } from 'cozy-client'

import { NextcloudDeleteConfirm } from './NextcloudDeleteConfirm'
import AppLike from 'test/components/AppLike'

import { startMoves } from '@/modules/move/startMoves'

const file = {
  _id: 'nextcloud-file',
  _type: 'io.cozy.remote.nextcloud.files',
  type: 'file',
  name: 'report.txt',
  parentPath: '/Reports',
  cozyMetadata: { sourceAccount: 'account' }
}

describe('NextcloudDeleteConfirm', () => {
  it.each([
    ['trashes the files', () => Promise.resolve(), null],
    [
      'reports a failure',
      () => Promise.reject(new Error('Nextcloud unavailable')),
      'An error occurred, please try again.'
    ]
  ])(
    'closes at once and %s after the moves already waiting',
    async (_, answer, error) => {
      const destroyAll = jest.fn(answer)
      const client = createMockClient({})
      client.collection = () => ({ destroyAll })
      client.resetQuery = jest.fn()
      const onClose = jest.fn()
      render(
        <AppLike client={client}>
          <NextcloudDeleteConfirm files={[file]} onClose={onClose} />
        </AppLike>
      )
      const finishMoves = []
      const moves = startMoves(
        [1, 2, 3, 4, 5],
        () => new Promise(resolve => finishMoves.push(resolve))
      )

      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      await screen.findByText('The move to Trash is in progress...')
      const closedAtOnce = onClose.mock.calls.length === 1
      const trashedTooEarly = destroyAll.mock.calls.length > 0
      await act(async () => {
        finishMoves.forEach(finish => finish())
        await Promise.all(moves)
      })

      expect(closedAtOnce).toBe(true)
      expect(trashedTooEarly).toBe(false)
      expect(destroyAll).toHaveBeenCalledWith([file])
      if (error) await screen.findByText(error)
      expect(client.resetQuery).toHaveBeenCalledTimes(error ? 0 : 2)
      expect(onClose).toHaveBeenCalledTimes(1)
    }
  )
})
