import { act, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'

import MoveValidationModals from './index'

import ClipboardProvider, {
  useClipboardContext
} from '@/contexts/ClipboardProvider'

jest.mock('@/modules/move/MoveInsideSharedFolderModal', () => ({
  MoveInsideSharedFolderModal: ({ entries, onConfirm }) => (
    <button onClick={onConfirm}>Move {entries[0].name}</button>
  )
}))

const PasteButton = ({ name, onConfirm }) => {
  const { showMoveValidationModal } = useClipboardContext()
  return (
    <button
      onClick={() =>
        showMoveValidationModal(
          'moveInside',
          { name },
          { _id: 'shared' },
          onConfirm,
          jest.fn()
        )
      }
    >
      Paste {name}
    </button>
  )
}

describe('MoveValidationModals', () => {
  it('closes on confirmation, and keeps the next one open when the move ends', async () => {
    let finishMove
    const onConfirm = jest.fn(
      () =>
        new Promise(resolve => {
          finishMove = resolve
        })
    )
    render(
      <ClipboardProvider>
        <PasteButton name="first.txt" onConfirm={onConfirm} />
        <PasteButton name="second.txt" onConfirm={jest.fn()} />
        <MoveValidationModals />
      </ClipboardProvider>
    )

    fireEvent.click(screen.getByText('Paste first.txt'))
    fireEvent.click(screen.getByText('Move first.txt'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Move first.txt')).toBe(null)

    fireEvent.click(screen.getByText('Paste second.txt'))
    await act(async () => finishMove())
    expect(screen.getByText('Move second.txt')).toBeInTheDocument()
  })
})
