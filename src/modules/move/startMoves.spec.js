import { startMoves } from './startMoves'

const makeEntries = count => Array.from({ length: count }, (_, index) => index)

describe('startMoves', () => {
  it.each([
    [0, 0],
    [1, 1],
    [5, 5],
    [6, 5],
    [300, 5]
  ])('runs %i moves with %i at most at once', async (count, limit) => {
    const entries = makeEntries(count)
    let inFlight = 0
    let maxInFlight = 0
    const moveEntry = jest.fn(async entry => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      // The later moves of a group end first.
      await new Promise(resolve => setTimeout(resolve, 5 - (entry % 5)))
      inFlight--
      return `moved ${entry}`
    })

    const results = await Promise.all(startMoves(entries, moveEntry))

    expect(maxInFlight).toBe(limit)
    expect(moveEntry.mock.calls.map(([entry]) => entry)).toEqual(entries)
    expect(results).toEqual(entries.map(entry => `moved ${entry}`))
  })

  it('shares the limit and the order between calls', async () => {
    const started = []
    const finishMoves = []
    const moveEntry = entry => {
      started.push(entry)
      return new Promise(resolve => finishMoves.push(resolve))
    }

    const moves = [
      ...startMoves(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'], moveEntry),
      ...startMoves(['b1', 'b2'], moveEntry)
    ]
    expect(started).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'])

    while (finishMoves.length > 0) {
      expect(finishMoves.length).toBeLessThanOrEqual(5)
      finishMoves.shift()()
      await new Promise(resolve => setTimeout(resolve))
    }
    await Promise.all(moves)
    expect(started).toEqual([
      ...['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'],
      ...['b1', 'b2']
    ])
  })

  it.each([
    ['rejects', () => Promise.reject(new Error('Move unavailable'))],
    [
      'throws',
      () => {
        throw new Error('Move unavailable')
      }
    ]
  ])('goes on when a move %s', async (_, fail) => {
    const results = await Promise.allSettled(
      startMoves(makeEntries(20), entry => (entry < 7 ? fail() : entry))
    )

    expect(results.map(({ status }) => status)).toEqual([
      ...Array(7).fill('rejected'),
      ...Array(13).fill('fulfilled')
    ])
  })
})
